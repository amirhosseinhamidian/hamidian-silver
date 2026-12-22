import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { hasV2OfferCommitment } from '../campaigns/campaign-quota';
import { adjustCampaignCapacityForReturn } from '../campaigns/campaign-return-adjustment';
import { WalletCheckoutService } from '../wallet/wallet-checkout.service';
import type {
  ManualRefundRequestDto,
  RecordRefundDisbursementDto,
  RefundHistoryQueryDto,
  RefundQueueItemDto,
  RefundQueueQueryDto,
  RefundReportQueryDto,
  RefundReportRowDto,
} from './dto/refund-queue.dto';
import { bankReference, lockBankReference } from './finance-bank-reference';
import {
  FinanceDocumentsService,
  validateFinanceDocument,
  type FinanceDocumentUpload,
} from './finance-documents.service';
import {
  customerAdvancesAccount,
  customerRefundsDueAccount,
  FinanceJournalService,
} from './finance-journal.service';
import {
  actualDay,
  checkAccount,
  isoDay,
  ledgerDay,
  range,
  requiredReason,
} from './finance-movement';
import { orderCashReceived, verifiedCashAttempts } from './order-refund-queue';

const limit = 25;
const tehranDay = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' });
const fields = {
  payment: {
    select: {
      order: {
        select: {
          id: true,
          orderNumber: true,
          channel: true,
          socialCustomerName: true,
          user: { select: { firstName: true, lastName: true } },
        },
      },
    },
  },
} satisfies Prisma.PaymentRefundInclude;
const detailFields = {
  ...fields,
  disbursements: {
    include: { account: { select: { label: true, bank: { select: { bankName: true } } } } },
    orderBy: [{ paidDay: 'asc' }, { createdAt: 'asc' }],
  },
} satisfies Prisma.PaymentRefundInclude;
type RefundRow = Prisma.PaymentRefundGetPayload<{ include: typeof fields }> & {
  disbursements?: Prisma.PaymentRefundGetPayload<{ include: typeof detailFields }>['disbursements'];
};

@Injectable()
export class RefundQueueService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
    private readonly documents: FinanceDocumentsService,
    @Optional() private readonly wallet?: WalletCheckoutService,
  ) {}

  queue(query: RefundQueueQueryDto) {
    return this.page(query.page, { status: 'PENDING', payment: orderCondition(query) }, 'asc');
  }

  async history(query: RefundHistoryQueryDto) {
    const date = await historyDates(this.prisma, query);
    const { from, to } = range(query);
    const search = query.search?.trim();
    const order: Prisma.OrderWhereInput = {
      ...orderCondition(query).order,
      ...(search && {
        OR: [
          { orderNumber: { contains: search, mode: 'insensitive' } },
          { socialCustomerName: { contains: search, mode: 'insensitive' } },
          { user: { firstName: { contains: search, mode: 'insensitive' } } },
          { user: { lastName: { contains: search, mode: 'insensitive' } } },
        ],
      }),
    };
    return this.page(
      query.page,
      {
        status: query.status,
        payment: { order },
        OR: [
          { createdAt: date },
          { status: 'CONFIRMED', disbursedToman: 0, confirmedAt: date },
          { disbursements: { some: { paidDay: { gte: from, lte: to } } } },
        ],
      },
      'desc',
    );
  }

  async report(query: RefundReportQueryDto) {
    const { from, to } = range(query);
    const dates = await historyDates(this.prisma, query);
    const channel = query.channel
      ? Prisma.sql`AND o.channel = ${query.channel}::"OrderChannel"`
      : Prisma.empty;
    const order = query.orderId ? Prisma.sql`AND o.id = ${query.orderId}::uuid` : Prisma.empty;
    const [rows, pending, requestCount] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw<RefundReportRowDto[]>`
        WITH actual AS (
          SELECT d."paidDay" AS day, o.channel, d."amountToman" AS amount
          FROM refund_disbursements d JOIN payment_refunds r ON r.id = d."refundId"
          JOIN payments p ON p.id = r."paymentId" JOIN orders o ON o.id = p."orderId"
          WHERE d."paidDay" BETWEEN ${from}::date AND ${to}::date ${channel} ${order}
          UNION ALL
          SELECT (r."confirmedAt" AT TIME ZONE 'Asia/Tehran')::date, o.channel, r."amountToman"
          FROM payment_refunds r JOIN payments p ON p.id = r."paymentId" JOIN orders o ON o.id = p."orderId"
          WHERE r.status = 'CONFIRMED' AND r."disbursedToman" = 0
            AND r."confirmedAt" >= (${from}::date::timestamp AT TIME ZONE 'Asia/Tehran')
            AND r."confirmedAt" < ((${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') ${channel} ${order}
        )
        SELECT to_char(day, 'YYYY-MM-DD') AS day, channel::text, SUM(amount)::text AS "amountToman"
        FROM actual GROUP BY day, channel ORDER BY day, channel
      `,
        this.prisma.$queryRaw<{ total: string; count: number; oldest: Date | null }[]>`
        SELECT COALESCE(SUM(r."amountToman" - r."disbursedToman"), 0)::text AS total,
          COUNT(*)::integer AS count, MIN(r."createdAt") AS oldest
        FROM payment_refunds r JOIN payments p ON p.id = r."paymentId" JOIN orders o ON o.id = p."orderId"
        WHERE r.status = 'PENDING' ${channel} ${order}
      `,
        this.prisma.paymentRefund.count({
          where: { createdAt: dates, payment: orderCondition(query) },
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      rows,
      pendingToman: pending[0].total,
      pendingCount: pending[0].count,
      oldestPendingAt: pending[0].oldest?.toISOString() ?? null,
      requestCount,
    };
  }

  orders(search: string) {
    const term = search.trim().replace(/[۰-۹٠-٩]/gu, (char) => String(char.charCodeAt(0) & 15));
    if (!term) return [];
    return this.prisma.order.findMany({
      where: {
        OR: [
          { orderNumber: { contains: term, mode: 'insensitive' } },
          ...(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(term) ? [{ id: term }] : []),
        ],
        payment: {
          attempts: { some: verifiedCashAttempts },
          status: { in: ['PAID', 'PARTIALLY_REFUNDED', 'PENDING'] },
        },
      },
      take: 20,
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      select: { id: true, orderNumber: true, channel: true },
    });
  }

  async detail(id: string) {
    const row = await this.prisma.paymentRefund.findUnique({
      where: { id },
      include: detailFields,
    });
    if (!row) throw new NotFoundException('Refund request was not found.');
    return present(row);
  }

  async request(dto: ManualRefundRequestDto, actorId: string) {
    const reason = requiredReason(dto.reason);
    const key = `manual-refund:${dto.id.toLowerCase()}`;
    const row = await this.prisma
      .$transaction(async (tx) => {
        await lockOrderRowForUpdate(tx, dto.orderId);
        const payment = await tx.payment.findUnique({
          where: { orderId: dto.orderId },
          include: { order: { select: { status: true, grandTotalToman: true } } },
        });
        if (!payment) throw new NotFoundException('Order payment was not found.');
        const previous = await tx.paymentRefund.findUnique({
          where: { idempotencyKey: key },
          include: detailFields,
        });
        if (previous) {
          if (
            previous.paymentId !== payment.id ||
            previous.amountToman !== dto.amountToman ||
            previous.requestNote !== reason
          )
            throw new ConflictException('This request ID was already used.');
          return previous;
        }
        const duplicate = await tx.paymentRefund.findFirst({
          where: {
            paymentId: payment.id,
            status: 'PENDING',
            amountToman: dto.amountToman,
            requestNote: reason,
          },
          select: { id: true },
        });
        if (duplicate) throw new ConflictException('A matching refund request is already open.');
        const received = await orderCashReceived(tx, payment.id);
        if (dto.amountToman > received - payment.refundAllocatedToman) {
          throw new ConflictException(
            'Refund exceeds verified cash available after recorded requests.',
          );
        }
        if (
          !['PAID', 'PARTIALLY_REFUNDED'].includes(payment.status) &&
          !(payment.status === 'PENDING' && payment.order.status === 'CANCELLED')
        ) {
          throw new ConflictException('Order payment is not eligible for refund.');
        }
        const receipt = await tx.paymentAttempt.findFirst({
          where: { paymentId: payment.id, ...verifiedCashAttempts },
          orderBy: [{ verifiedAt: 'desc' }, { id: 'asc' }],
          select: { provider: true, providerReference: true },
        });
        if (!receipt?.providerReference)
          throw new ConflictException('Verified receipt is required.');
        const claimed = await tx.payment.updateMany({
          where: {
            id: payment.id,
            status: payment.status,
            refundAllocatedToman: payment.refundAllocatedToman,
            refundedAmountToman: payment.refundedAmountToman,
          },
          data: {
            refundAllocatedToman: { increment: dto.amountToman },
            verifiedReceivedToman: received,
          },
        });
        if (claimed.count !== 1)
          throw new ConflictException('Refund allocation changed. Reload and retry.');
        return tx.paymentRefund.create({
          data: {
            paymentId: payment.id,
            amountToman: dto.amountToman,
            idempotencyKey: key,
            requestNote: reason,
            requestedByUserId: actorId,
            providerSnapshot: receipt.provider,
            originalProviderReferenceSnapshot: receipt.providerReference,
          },
          include: detailFields,
        });
      })
      .catch(refundCollision);
    return audit(present(row), 'درخواست بازپرداخت ثبت شد.');
  }

  async record(
    refundId: string,
    dto: RecordRefundDisbursementDto,
    file: FinanceDocumentUpload,
    actor: AuthenticatedPrincipal,
  ) {
    if (!file) throw new BadRequestException('A receipt image is required.');
    const verified = validateFinanceDocument(file);
    if (!verified.mimeType.startsWith('image/'))
      throw new BadRequestException('A receipt image is required.');
    const paidDay = actualDay(dto.paidDay);
    const accountId = dto.accountId?.toLowerCase() ?? null;
    const reference = dto.reference?.trim() ? bankReference(dto.reference) : null;
    const note = dto.note?.trim() ? requiredReason(dto.note) : null;
    const id = dto.id.toLowerCase();
    const result = await this.prisma
      .$transaction(async (tx) => {
        const target = await tx.paymentRefund.findUnique({
          where: { id: refundId },
          select: { payment: { select: { orderId: true } } },
        });
        if (!target) throw new NotFoundException('Refund request was not found.');
        await lockOrderRowForUpdate(tx, target.payment.orderId);
        const existing = await tx.refundDisbursement.findUnique({ where: { id } });
        if (existing) {
          if (
            existing.refundId !== refundId ||
            existing.amountToman !== dto.amountToman ||
            isoDay(existing.paidDay) !== dto.paidDay ||
            existing.accountId !== accountId ||
            existing.reference !== reference ||
            existing.receiptHash !== verified.contentHash ||
            existing.note !== note
          ) {
            throw new ConflictException('This payout ID was already used with different data.');
          }
          return tx.paymentRefund.findUniqueOrThrow({
            where: { id: refundId },
            include: detailFields,
          });
        }

        const refund = await tx.paymentRefund.findUniqueOrThrow({
          where: { id: refundId },
          include: {
            payment: {
              include: {
                order: {
                  select: {
                    id: true,
                    userId: true,
                    status: true,
                    grandTotalToman: true,
                    walletAppliedToman: true,
                  },
                },
              },
            },
          },
        });
        const { payment } = refund;
        const { order } = payment;
        if (
          refund.status !== 'PENDING' ||
          dto.amountToman > refund.amountToman - refund.disbursedToman
        ) {
          throw new ConflictException('Amount exceeds the balance of this refund request.');
        }
        if (
          !['PAID', 'PARTIALLY_REFUNDED'].includes(payment.status) &&
          !(payment.status === 'PENDING' && order.status === 'CANCELLED')
        ) {
          throw new ConflictException('Order payment is not refundable.');
        }
        const receiptTotal = await orderCashReceived(tx, payment.id);
        const nextTotal = payment.refundedAmountToman + dto.amountToman;
        if (nextTotal > receiptTotal || nextTotal > payment.refundAllocatedToman) {
          throw new ConflictException('Amount exceeds verified cash or allocated refunds.');
        }
        await assertCashAvailableByDay(tx, payment.id, dto.paidDay, dto.amountToman);
        await checkAccount(tx, accountId, actor);
        if (reference && accountId) await assertReferenceAvailable(tx, accountId, reference);
        const journalId = accountId
          ? await this.post(tx, order.id, id, accountId, dto.amountToman, dto.paidDay, actor.userId)
          : null;
        await tx.refundDisbursement.create({
          data: {
            id,
            refundId,
            accountId,
            paidDay,
            amountToman: dto.amountToman,
            reference,
            referenceKey: reference ? `${accountId ?? 'unknown'}:${reference}` : null,
            receiptHash: verified.contentHash,
            note,
            actorId: actor.userId,
            journalId,
          },
        });
        await this.documents.attachRefundReceipt(tx, id, actor.userId, file);
        const complete = refund.disbursedToman + dto.amountToman === refund.amountToman;
        const claimed = await tx.paymentRefund.updateMany({
          where: { id: refundId, status: 'PENDING', disbursedToman: refund.disbursedToman },
          data: {
            disbursedToman: { increment: dto.amountToman },
            ...(complete && {
              status: 'CONFIRMED',
              externalReference: `sof-payout:${id}`,
              confirmedAt: new Date(),
              confirmedByUserId: actor.userId,
            }),
          },
        });
        if (claimed.count !== 1)
          throw new ConflictException('Refund request changed. Reload and retry.');
        const nextStatus =
          nextTotal === receiptTotal
            ? 'REFUNDED'
            : payment.status === 'PENDING'
              ? 'PENDING'
              : order.status !== 'CANCELLED' && receiptTotal - nextTotal >= order.grandTotalToman
                ? 'PAID'
                : 'PARTIALLY_REFUNDED';
        const paymentChanged = await tx.payment.updateMany({
          where: {
            id: payment.id,
            status: payment.status,
            refundedAmountToman: payment.refundedAmountToman,
            refundAllocatedToman: payment.refundAllocatedToman,
          },
          data: { refundedAmountToman: { increment: dto.amountToman }, status: nextStatus },
        });
        if (paymentChanged.count !== 1)
          throw new ConflictException('Order payment changed. Reload and retry.');
        if (complete && refund.orderReturnId && (await hasV2OfferCommitment(tx, order.id))) {
          await adjustCampaignCapacityForReturn(tx, order.id, refund.orderReturnId, refund.id);
        }
        if (this.wallet) {
          const correction = { actorUserId: actor.userId, reason: 'ثبت بازپرداخت واقعی' };
          if (
            nextStatus === 'REFUNDED' &&
            ['PAID', 'PROCESSING', 'CANCELLED'].includes(order.status)
          ) {
            await this.wallet.restore(
              tx,
              order,
              order.walletAppliedToman,
              `checkout:full-refund:${refund.id}`,
              correction,
            );
          }
          await this.wallet.adjustPurchaseReward(
            tx,
            order,
            `checkout:reward-payout:${id}`,
            nextStatus === 'REFUNDED',
            correction,
          );
        }
        return tx.paymentRefund.findUniqueOrThrow({
          where: { id: refundId },
          include: detailFields,
        });
      })
      .catch(refundCollision);
    return audit(present(result), 'پرداخت واقعی بازگشت وجه ثبت شد.');
  }

  private async post(
    tx: Prisma.TransactionClient,
    orderId: string,
    id: string,
    accountId: string,
    value: number,
    paidDay: string,
    actorId: string,
  ) {
    const effectiveAt = await ledgerDay(tx, paidDay);
    if (!effectiveAt) return null;
    const [{ end }] = await tx.$queryRaw<{ end: Date }[]>`
      SELECT ((${paidDay}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') AS "end"
    `;
    const amountToman = BigInt(value);
    const balances = await tx.financeJournalPosting.groupBy({
      by: ['accountRef', 'side'],
      where: {
        accountRef: { in: [customerAdvancesAccount, customerRefundsDueAccount] },
        event: { orderId, effectiveAt: { lt: end } },
      },
      _sum: { amountToman: true },
    });
    const available = (account: string, requested: bigint) => {
      const balance = balances
        .filter((row) => row.accountRef === account)
        .reduce(
          (total, row) => total + (row.side === 'CREDIT' ? 1n : -1n) * (row._sum.amountToman ?? 0n),
          0n,
        );
      return balance <= 0n ? 0n : balance > requested ? requested : balance;
    };
    const due = available(customerRefundsDueAccount, amountToman);
    const advance = available(customerAdvancesAccount, amountToman - due);
    if (due + advance < amountToman) return null;
    const event = await this.journal.post(tx, {
      sourceNamespace: 'payment.refund-disbursement',
      sourceId: id,
      kind: 'CUSTOMER_REFUND',
      orderId,
      actorId,
      effectiveAt,
      paidAt: effectiveAt,
      evidenceRef: id,
      postings: [
        ...(advance
          ? [
              {
                accountRef: customerAdvancesAccount,
                side: 'DEBIT' as const,
                amountToman: advance,
              },
            ]
          : []),
        ...(due
          ? [
              {
                accountRef: customerRefundsDueAccount,
                side: 'DEBIT' as const,
                amountToman: due,
              },
            ]
          : []),
        { accountRef: `finance-account:${accountId}`, side: 'CREDIT', amountToman },
      ],
    });
    return event.id;
  }

  private async page(page: number, where: Prisma.PaymentRefundWhereInput, order: 'asc' | 'desc') {
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.paymentRefund.count({ where }),
        this.prisma.paymentRefund.findMany({
          where,
          take: limit,
          skip: (page - 1) * limit,
          orderBy: [{ createdAt: order }, { id: 'asc' }],
          include: fields,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { total, rows: rows.map(present), limit };
  }
}

async function assertCashAvailableByDay(
  tx: Prisma.TransactionClient,
  paymentId: string,
  paidDay: string,
  amountToman: number,
) {
  const receipts = await tx.paymentAttempt.findMany({
    where: { paymentId, ...verifiedCashAttempts, verifiedAt: { not: null } },
    select: { verifiedAt: true, amountToman: true },
  });
  const installments = await tx.refundDisbursement.findMany({
    where: { refund: { paymentId } },
    select: { paidDay: true, amountToman: true },
  });
  const legacy = await tx.paymentRefund.findMany({
    where: { paymentId, status: 'CONFIRMED', disbursedToman: 0, confirmedAt: { not: null } },
    select: { confirmedAt: true, amountToman: true },
  });
  const movements = new Map<string, number>([[paidDay, -amountToman]]);
  const add = (date: string, amount: number) =>
    movements.set(date, (movements.get(date) ?? 0) + amount);
  for (const receipt of receipts) add(tehranDay.format(receipt.verifiedAt!), receipt.amountToman);
  for (const payout of installments) add(isoDay(payout.paidDay), -payout.amountToman);
  for (const refund of legacy) add(tehranDay.format(refund.confirmedAt!), -refund.amountToman);
  let balance = 0;
  for (const date of [...movements.keys()].sort()) {
    balance += movements.get(date) ?? 0;
    if (date >= paidDay && balance < 0) {
      throw new ConflictException('Refund exceeds available verified cash on that date.');
    }
  }
}

async function historyDates(prisma: PrismaService, query: RefundReportQueryDto) {
  const { from, to } = range(query);
  const [dates] = await prisma.$queryRaw<{ gte: Date; lt: Date }[]>`
    SELECT (${from}::date::timestamp AT TIME ZONE 'Asia/Tehran') AS gte,
           ((${to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') AS lt
  `;
  return dates;
}

function orderCondition(query: RefundQueueQueryDto) {
  return { order: { id: query.orderId, channel: query.channel } };
}

function present(row: RefundRow): RefundQueueItemDto {
  const { order } = row.payment;
  const paidToman = row.status === 'CONFIRMED' ? row.amountToman : row.disbursedToman;
  return {
    id: row.id,
    orderId: order.id,
    orderNumber: order.orderNumber,
    channel: order.channel,
    customer:
      order.socialCustomerName ||
      [order.user.firstName, order.user.lastName].filter(Boolean).join(' ') ||
      'ثبت نشده',
    status: row.status,
    amountToman: row.amountToman,
    paidToman,
    remainingToman: row.status === 'PENDING' ? row.amountToman - paidToman : 0,
    reason: row.requestNote,
    createdAt: row.createdAt.toISOString(),
    confirmedAt: row.confirmedAt?.toISOString() ?? null,
    disbursements: (row.disbursements ?? []).map((item) => ({
      id: item.id,
      amountToman: item.amountToman,
      paidDay: isoDay(item.paidDay),
      accountLabel: item.account?.label ?? item.account?.bank?.bankName ?? null,
      reference: item.reference,
      note: item.note,
      actorId: item.actorId,
      createdAt: item.createdAt.toISOString(),
      posted: !!item.journalId,
    })),
  };
}

async function assertReferenceAvailable(
  tx: Prisma.TransactionClient,
  accountId: string,
  reference: string,
) {
  await lockBankReference(tx, accountId, reference);
  if (
    (await tx.financeManualReference.findUnique({
      where: { accountId_reference: { accountId, reference } },
    })) ||
    (await tx.paymentReceiptProof.findUnique({
      where: { issuer_reference: { issuer: `bank:${accountId}`, reference } },
    })) ||
    (await tx.paymentGatewaySettlement.findUnique({
      where: { bankAccountId_bankRef: { bankAccountId: accountId, bankRef: reference } },
    }))
  ) {
    throw new ConflictException('This bank reference is already in use.');
  }
}

function refundCollision(error: unknown): never {
  if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
    throw new ConflictException('This refund request, receipt or reference is already recorded.');
  }
  throw error;
}

function audit(row: RefundQueueItemDto, title: string) {
  return attachHumanAuditEvent(row, {
    title,
    operationType: 'CREATE',
    entityName: row.orderNumber,
    changes: [],
  });
}
