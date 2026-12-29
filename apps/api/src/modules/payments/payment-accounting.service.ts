import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { PaymentReceiptProof, Prisma } from '../../generated/prisma/client';
import { PaymentAttemptStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { FinanceAccountsService } from '../finance/finance-accounts.service';
import {
  bankReference,
  hasRefundBankReference,
  lockBankReference,
} from '../finance/finance-bank-reference';
import {
  customerAdvancesAccount,
  FinanceJournalService,
  type PostFinanceJournalEvent,
} from '../finance/finance-journal.service';
import type { ConfirmCardToCardReceiptDto } from './dto/confirm-card-to-card-receipt.dto';
import type { RecordPaymentGatewaySettlementDto } from './dto/payment-gateway-settlement.dto';
import { isPaymentGatewayCode } from './payment-gateway.constants';

type Receipt = {
  attemptId: string;
  orderId: string;
  amountToman: number;
  effectiveAt: Date;
  actorId?: string | null;
  evidenceRef?: string;
};

export type CardReceiptEvidence = Omit<ConfirmCardToCardReceiptDto, 'bankReference'> & {
  bankReference?: string;
};

const socialImageIssuer = 'social-intake:image';

const unallocatedReceipts = 'customer:unallocated-receipts';
const feeExpense = 'expense:gateway-fees';
const maxToman = 9_223_372_036_854_775_807n;

export class DuplicatePaymentReceiptException extends ConflictException {
  constructor() {
    super('این مرجع پرداخت قبلاً برای دریافت دیگری ثبت شده است.');
  }
}

@Injectable()
export class PaymentAccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: FinanceAccountsService,
    private readonly journal: FinanceJournalService,
  ) {}

  async bankOptions() {
    return (await this.accounts.list())
      .filter(({ kind }) => kind === 'BANK')
      .map(({ id, label }) => ({ id, label }));
  }

  async unsettledReceipts(provider: string) {
    if (!isPaymentGatewayCode(provider)) throw new BadRequestException('درگاه ناشناخته است.');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      const rows = await tx.paymentReceiptProof.findMany({
        where: { issuer: `gateway:${provider}`, journaled: true, settlementId: null },
        orderBy: [{ effectiveAt: 'asc' }, { attemptId: 'asc' }],
        take: 251,
        select: {
          attemptId: true,
          reference: true,
          effectiveAt: true,
          amountToman: true,
          feeToman: true,
          attempt: {
            select: { payment: { select: { order: { select: { orderNumber: true } } } } },
          },
        },
      });
      return {
        items: rows.slice(0, 250).map(({ attempt, ...row }) => ({
          ...row,
          orderNumber: attempt.payment.order.orderNumber,
        })),
        hasMore: rows.length > 250,
      };
    });
  }

  async confirmGateway(
    tx: Prisma.TransactionClient,
    input: Receipt & {
      provider: string;
      reference: string;
      feeToman?: number;
      unallocated: boolean;
    },
  ) {
    const { attemptId, provider, reference, effectiveAt } = input;
    const issuer = `gateway:${provider}`;
    const existing = await tx.paymentReceiptProof.findUnique({ where: { attemptId } });
    if (existing) {
      if (
        existing.issuer !== issuer ||
        existing.reference !== reference ||
        existing.amountToman !== input.amountToman
      ) {
        throw new ConflictException('شاهد پرداخت با دریافت ثبت‌شده مطابقت ندارد.');
      }
      if (!input.unallocated && existing.unallocated && existing.journaled) {
        const amountToman = BigInt(existing.amountToman);
        await this.journal.post(tx, {
          sourceNamespace: 'payment.receipt-allocation',
          sourceId: attemptId,
          kind: 'RECEIPT_ALLOCATION',
          orderId: input.orderId,
          actorId: input.actorId,
          effectiveAt: new Date(),
          postings: [
            { accountRef: unallocatedReceipts, side: 'DEBIT', amountToman },
            { accountRef: customerAdvancesAccount, side: 'CREDIT', amountToman },
          ],
        });
      }
      return existing;
    }

    // Some deposits predate the receipt-proof table. Keep their provider identity reserved.
    const historical = await tx.paymentAttempt.findFirst({
      where: {
        id: { not: attemptId },
        provider,
        providerReference: reference,
        verifiedAt: { not: null },
        receiptProof: null,
        OR: [
          { status: { in: [PaymentAttemptStatus.VERIFIED, PaymentAttemptStatus.RECONCILED] } },
          {
            status: PaymentAttemptStatus.RECONCILIATION_REQUIRED,
            reconciliation: { duplicateReceipt: false },
          },
        ],
      },
      select: { id: true },
    });
    if (historical) throw new DuplicatePaymentReceiptException();

    const inPeriod = await this.inAccountingPeriod(tx, effectiveAt);
    const account = isPaymentGatewayCode(provider)
      ? await tx.financeAccount.findUnique({
          where: { gatewayCode: provider },
          select: { id: true },
        })
      : null;
    const feeToman = input.feeToman ?? null;
    const data = {
      attemptId,
      issuer,
      reference,
      accountId: account?.id ?? null,
      amountToman: input.amountToman,
      feeToman,
      effectiveAt,
      journaled: inPeriod && account !== null && input.amountToman > 0,
      unallocated: input.unallocated,
    };
    await this.claim(tx, data);
    if (data.journaled && account) {
      await this.postReceipt(tx, input, account.id, input.unallocated);
      await this.postGatewayFee(tx, input, account.id, feeToman);
    }
    return data;
  }

  /** Called by opening confirmation under its exclusive boundary lock. */
  async recordOpeningReceipt(
    tx: Prisma.TransactionClient,
    receipt: Receipt & { provider: string; reference: string | null },
    bank?: Pick<ConfirmCardToCardReceiptDto, 'accountId' | 'bankReference'>,
  ) {
    if (!(await this.inAccountingPeriod(tx, receipt.effectiveAt)) || receipt.amountToman <= 0) {
      throw new ConflictException('وصول انتقالی باید متعلق به دورهٔ جدید باشد.');
    }
    const proof = await tx.paymentReceiptProof.findUnique({
      where: { attemptId: receipt.attemptId },
    });
    if (proof) {
      if (
        proof.amountToman !== receipt.amountToman ||
        +proof.effectiveAt !== +receipt.effectiveAt ||
        proof.unallocated ||
        !proof.accountId ||
        proof.settlementId
      ) {
        throw new ConflictException('شاهد وصول قبلی قابل انتقال به دفتر نیست.');
      }
      if (proof.journaled) return;
      await this.postReceipt(tx, receipt, proof.accountId, false);
      if (proof.issuer.startsWith('gateway:')) {
        await this.postGatewayFee(tx, receipt, proof.accountId, proof.feeToman);
      }
      await tx.paymentReceiptProof.update({
        where: { attemptId: receipt.attemptId, journaled: false },
        data: { journaled: true },
      });
      return;
    }

    if (receipt.provider === 'card_to_card' && bank) {
      await this.confirmBank(tx, receipt, {
        ...bank,
        amountToman: receipt.amountToman,
        receivedAt: receipt.effectiveAt.toISOString(),
      });
    } else if (isPaymentGatewayCode(receipt.provider) && receipt.reference) {
      const saved = await this.confirmGateway(tx, {
        ...receipt,
        reference: receipt.reference,
        unallocated: false,
      });
      if (!saved.journaled)
        throw new ConflictException('حساب واسط درگاه برای وصول انتقالی تعریف نشده است.');
    } else {
      throw new ConflictException('حساب یا مرجع معتبر وصول انتقالی در دسترس نیست.');
    }
  }

  async checkBankReplay(
    attemptId: string,
    input: CardReceiptEvidence,
    tx?: Prisma.TransactionClient,
    imageDigest?: string,
  ): Promise<void> {
    if (!tx) {
      return this.prisma.$transaction(async (connection) => {
        await connection.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        await this.checkBankReplay(attemptId, input, connection, imageDigest);
      });
    }
    const recorded = await tx.paymentReceiptProof.findUnique({ where: { attemptId } });
    const reference = input.bankReference ? bankReference(input.bankReference) : imageDigest;
    if (
      recorded &&
      (recorded.accountId !== input.accountId.toLowerCase() ||
        recorded.reference !== reference ||
        (imageDigest !== undefined &&
          recorded.socialReceiptImageDigest != null &&
          recorded.socialReceiptImageDigest !== imageDigest) ||
        recorded.amountToman !== input.amountToman ||
        +recorded.effectiveAt !== +new Date(input.receivedAt))
    ) {
      throw new ConflictException('این رسید با اطلاعات بانکی دیگری تأیید شده است.');
    }
  }

  async confirmBank(
    tx: Prisma.TransactionClient,
    receipt: Receipt,
    input: ConfirmCardToCardReceiptDto,
  ) {
    return this.recordCardReceipt(tx, receipt, input);
  }

  async confirmSocialIntake(
    tx: Prisma.TransactionClient,
    receipt: Receipt,
    input: CardReceiptEvidence,
    imageDigest: string,
  ) {
    return this.recordCardReceipt(tx, receipt, input, imageDigest);
  }

  private async recordCardReceipt(
    tx: Prisma.TransactionClient,
    receipt: Receipt,
    input: CardReceiptEvidence,
    imageDigest?: string,
  ) {
    if (input.amountToman !== receipt.amountToman) {
      throw new ConflictException('مبلغ گردش تأییدشدهٔ بانک با مبلغ سفارش مطابقت ندارد.');
    }
    const effectiveAt = validPastTimestamp(input.receivedAt);
    const journaled = await this.inAccountingPeriod(tx, effectiveAt);
    const account = await this.requireBank(tx, input.accountId.toLowerCase());
    const bankRef =
      input.bankReference === undefined ? undefined : bankReference(input.bankReference);
    if (bankRef) {
      await lockBankReference(tx, account.id, bankRef);
      const priorSettlement = await tx.paymentGatewaySettlement.findUnique({
        where: { bankAccountId_bankRef: { bankAccountId: account.id, bankRef } },
        select: { id: true },
      });
      if (
        priorSettlement ||
        (await hasManualReference(tx, account.id, bankRef)) ||
        (await hasRefundBankReference(tx, account.id, bankRef))
      )
        throw new DuplicatePaymentReceiptException();
    }
    const reference = bankRef ?? imageDigest;
    if (!reference) throw new BadRequestException('مرجع گردش بانک لازم است.');
    await this.claim(tx, {
      attemptId: receipt.attemptId,
      issuer: bankRef ? `bank:${account.id}` : socialImageIssuer,
      reference,
      socialReceiptImageDigest: imageDigest,
      accountId: account.id,
      amountToman: receipt.amountToman,
      feeToman: null,
      effectiveAt,
      journaled,
      unallocated: false,
    });
    if (journaled) await this.postReceipt(tx, { ...receipt, effectiveAt }, account.id, false);
  }

  recordSettlement(input: RecordPaymentGatewaySettlementDto, actorId: string) {
    const provider = input.provider;
    if (!isPaymentGatewayCode(provider)) throw new BadRequestException('درگاه ناشناخته است.');
    const reference = requiredRef(input.reference);
    const bankRef = bankReference(input.bankReference);
    const evidenceRef = requiredRef(input.evidenceRef);
    const grossToman = wholeAmount(input.grossToman);
    const netToman = wholeAmount(input.netToman);
    const feeToman = wholeAmount(input.feeToman);
    const settledAt = validPastTimestamp(input.settledAt);
    if (grossToman <= 0n || netToman + feeToman !== grossToman) {
      throw new BadRequestException('مبلغ ناخالص باید برابر خالص بانکی به‌علاوهٔ کارمزد باشد.');
    }
    const bankAccountId = input.bankAccountId.toLowerCase();
    const attemptIds = [...new Set(input.attemptIds.map((id) => id.toLowerCase()))].sort();
    if (attemptIds.length !== input.attemptIds.length) {
      throw new BadRequestException('شناسهٔ دریافت تکراری است.');
    }

    return this.prisma.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        // Lock the gateway's registry row so retry and overlapping batches are serialized.
        const [gateway] = await tx.$queryRaw<{ id: string }[]>`
        SELECT "id" FROM "finance_accounts" WHERE "gatewayCode" = ${provider} FOR UPDATE
      `;
        if (!gateway) throw new ConflictException('حساب واسط درگاه تعریف نشده است.');
        const key = { provider_reference: { provider, reference } };
        const existing = await tx.paymentGatewaySettlement.findUnique({
          where: key,
          include: { receipts: { orderBy: { attemptId: 'asc' }, select: { attemptId: true } } },
        });
        if (existing) {
          if (
            existing.bankAccountId !== bankAccountId ||
            existing.bankRef !== bankRef ||
            existing.grossToman !== grossToman ||
            existing.feeToman !== feeToman ||
            existing.netToman !== netToman ||
            +existing.settledAt !== +settledAt ||
            existing.evidenceRef !== evidenceRef ||
            !existing.receipts.every(({ attemptId }, index) => attemptId === attemptIds[index]) ||
            existing.receipts.length !== attemptIds.length
          ) {
            throw new ConflictException('این مرجع تسویه قبلاً با اطلاعات دیگری ثبت شده است.');
          }
          return settlementResponse(existing, attemptIds);
        }

        await this.requireBank(tx, bankAccountId);
        await lockBankReference(tx, bankAccountId, bankRef);
        const customerReceipt = await tx.paymentReceiptProof.findUnique({
          where: { issuer_reference: { issuer: `bank:${bankAccountId}`, reference: bankRef } },
          select: { attemptId: true },
        });
        if (
          customerReceipt ||
          (await hasManualReference(tx, bankAccountId, bankRef)) ||
          (await hasRefundBankReference(tx, bankAccountId, bankRef))
        )
          throw new DuplicatePaymentReceiptException();

        const receipts = await tx.paymentReceiptProof.findMany({
          where: { attemptId: { in: attemptIds } },
        });
        if (
          receipts.length !== attemptIds.length ||
          receipts.some(
            (row) =>
              row.accountId !== gateway.id ||
              row.issuer !== `gateway:${provider}` ||
              !row.journaled ||
              row.settlementId !== null ||
              row.effectiveAt > settledAt,
          )
        ) {
          throw new ConflictException(
            'دریافت‌ها باید در دفتر ثبت شده، متعلق به همین درگاه و تسویه‌نشده باشند.',
          );
        }

        const receiptTotal = receipts.reduce((sum, row) => sum + BigInt(row.amountToman), 0n);
        const priorFeeToman = receipts.reduce((sum, row) => sum + BigInt(row.feeToman ?? 0), 0n);
        if (receiptTotal !== grossToman || priorFeeToman > feeToman) {
          throw new ConflictException('ناخالص یا کارمزد تسویه با دریافت‌های انتخابی آشتی نمی‌شود.');
        }
        const data = {
          provider,
          reference,
          bankRef,
          bankAccountId,
          grossToman,
          netToman,
          feeToman,
          priorFeeToman,
          settledAt,
          evidenceRef,
          actorId,
        };
        const { count } = await tx.paymentGatewaySettlement.createMany({
          data,
          skipDuplicates: true,
        });
        if (count !== 1)
          throw new ConflictException('مرجع گردش بانک قبلاً برای تسویه ثبت شده است.');
        const settlement = await tx.paymentGatewaySettlement.findUniqueOrThrow({ where: key });
        const attached = await tx.paymentReceiptProof.updateMany({
          where: { attemptId: { in: attemptIds }, settlementId: null },
          data: { settlementId: settlement.id },
        });
        if (attached.count !== attemptIds.length)
          throw new ConflictException('دریافت هم‌زمان تسویه شده است.');
        const postings: PostFinanceJournalEvent['postings'][number][] = [];
        const newFee = feeToman - priorFeeToman;
        const clearing = grossToman - priorFeeToman;
        if (netToman > 0n)
          postings.push({
            accountRef: accountRef(bankAccountId),
            side: 'DEBIT',
            amountToman: netToman,
          });
        if (newFee > 0n)
          postings.push({ accountRef: feeExpense, side: 'DEBIT', amountToman: newFee });
        if (clearing > 0n) {
          postings.push({
            accountRef: accountRef(gateway.id),
            side: 'CREDIT',
            amountToman: clearing,
          });
          await this.journal.post(tx, {
            sourceNamespace: 'payment.gateway-settlement',
            sourceId: settlement.id,
            kind: 'GATEWAY_SETTLEMENT',
            effectiveAt: settledAt,
            actorId,
            evidenceRef,
            postings,
          });
        }
        return settlementResponse(settlement, attemptIds);
      },
      { timeout: 15_000 },
    );
  }

  private async inAccountingPeriod(tx: Prisma.TransactionClient, effectiveAt: Date) {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
    return Boolean(
      await tx.financeOpening.findFirst({
        where: { id: 1, startAt: { lte: effectiveAt } },
        select: { id: true },
      }),
    );
  }

  private async requireBank(tx: Prisma.TransactionClient, id: string) {
    const bank = await tx.financeAccount.findFirst({
      where: { id, kind: 'BANK', bankId: id },
      select: { id: true },
    });
    if (!bank) throw new BadRequestException('حساب بانکی معتبر را انتخاب کنید.');
    return bank;
  }

  private async claim(
    tx: Prisma.TransactionClient,
    data: Omit<PaymentReceiptProof, 'settlementId' | 'socialReceiptImageDigest'> & {
      socialReceiptImageDigest?: string;
    },
  ) {
    const { count } = await tx.paymentReceiptProof.createMany({ data, skipDuplicates: true });
    if (count !== 1) throw new DuplicatePaymentReceiptException();
  }

  private async postReceipt(
    tx: Prisma.TransactionClient,
    receipt: Receipt,
    accountId: string,
    unallocated: boolean,
  ) {
    const amountToman = BigInt(receipt.amountToman);
    await this.journal.post(tx, {
      sourceNamespace: 'payment.receipt',
      sourceId: receipt.attemptId,
      kind: unallocated ? 'UNALLOCATED_CUSTOMER_RECEIPT' : 'CUSTOMER_RECEIPT',
      orderId: receipt.orderId,
      paidAt: receipt.effectiveAt,
      effectiveAt: receipt.effectiveAt,
      actorId: receipt.actorId,
      evidenceRef: receipt.evidenceRef,
      postings: [
        { accountRef: accountRef(accountId), side: 'DEBIT', amountToman },
        {
          accountRef: unallocated ? unallocatedReceipts : customerAdvancesAccount,
          side: 'CREDIT',
          amountToman,
        },
      ],
    });
  }

  private async postGatewayFee(
    tx: Prisma.TransactionClient,
    { attemptId, effectiveAt, orderId }: Receipt,
    accountId: string,
    feeToman: number | null,
  ) {
    if (!feeToman || feeToman <= 0) return;
    await this.journal.post(tx, {
      sourceNamespace: 'payment.gateway-fee',
      sourceId: attemptId,
      kind: 'OPERATING_EXPENSE',
      effectiveAt,
      orderId,
      postings: [
        { accountRef: feeExpense, side: 'DEBIT', amountToman: BigInt(feeToman) },
        { accountRef: accountRef(accountId), side: 'CREDIT', amountToman: BigInt(feeToman) },
      ],
    });
  }
}

function requiredRef(value: string) {
  const clean = value.trim();
  if (!clean || clean.includes('\0')) throw new BadRequestException('مرجع مستند معتبر نیست.');
  return clean;
}

function validPastTimestamp(value: string) {
  const date = new Date(value);
  if (!Number.isFinite(+date) || +date > Date.now()) {
    throw new BadRequestException('زمان وصول یا تسویه باید معتبر و در گذشته باشد.');
  }
  return date;
}

function wholeAmount(value: string) {
  const amount = BigInt(value);
  if (amount < 0n || amount > maxToman) throw new BadRequestException('مبلغ تسویه معتبر نیست.');
  return amount;
}

function accountRef(id: string) {
  return `finance-account:${id}`;
}

function settlementResponse(
  record: {
    id: string;
    provider: string;
    reference: string;
    bankAccountId: string;
    grossToman: bigint;
    netToman: bigint;
    feeToman: bigint;
    priorFeeToman: bigint;
    settledAt: Date;
  },
  attemptIds: string[],
) {
  return {
    id: record.id,
    provider: record.provider,
    reference: record.reference,
    bankAccountId: record.bankAccountId,
    grossToman: record.grossToman.toString(),
    netToman: record.netToman.toString(),
    feeToman: record.feeToman.toString(),
    priorFeeToman: record.priorFeeToman.toString(),
    settledAt: record.settledAt,
    attemptIds,
  };
}

async function hasManualReference(
  tx: Prisma.TransactionClient,
  accountId: string,
  reference: string,
) {
  return tx.financeManualReference.findUnique({
    where: { accountId_reference: { accountId, reference } },
    select: { movementId: true },
  });
}
