import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { PaymentAccountingService } from '../payments/payment-accounting.service';
import { isPaymentGatewayCode } from '../payments/payment-gateway.constants';
import type {
  FinanceOpeningTransitionInputDto,
  OpeningBankEvidenceDto,
  OpeningTransitionCandidatesDto,
} from './dto/finance-opening.dto';
import { bankReference } from './finance-bank-reference';
import { SaleRecognitionService } from './sale-recognition.service';

const activeStatuses = ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED'];
const maxAttempts = 500;

type Delivery = {
  orderId: string;
  shipmentId: string;
  deliveredAt: string;
};

type TransitionReceipt = {
  attemptId: string;
  orderId: string;
  orderNumber: string;
  provider: string;
  reference: string | null;
  amountToman: number;
  effectiveAt: string;
  needsBankEvidence: boolean;
  bank?: OpeningBankEvidenceDto;
};

@Injectable()
export class FinanceOpeningTransitionService {
  constructor(
    private readonly payments: PaymentAccountingService,
    private readonly sales: SaleRecognitionService,
  ) {}

  async prepare(
    tx: Prisma.TransactionClient,
    startAt: Date,
    input?: FinanceOpeningTransitionInputDto,
  ) {
    const evidenceRef = input?.evidenceRef.trim();
    if (input && (!evidenceRef || evidenceRef.includes('\0'))) {
      throw new BadRequestException('مرجع مستند آشتی سفارش‌ها و وصول‌های انتقالی را وارد کنید.');
    }
    const bankEvidence = new Map(
      input?.bankReceipts.map((item) => [item.attemptId.toLowerCase(), item]),
    );
    if (input && bankEvidence.size !== input.bankReceipts.length) {
      throw new BadRequestException('شاهد بانکی برای یک تلاش پرداخت تکرار شده است.');
    }

    const boundaryOrders: Prisma.OrderWhereInput = {
      AND: [
        { OR: [{ deliveredAt: null }, { deliveredAt: { gte: startAt } }] },
        { OR: [{ cancelledAt: null }, { cancelledAt: { gte: startAt } }] },
      ],
    };
    const recent: Prisma.PaymentAttemptWhereInput = {
      OR: [
        { receiptProof: null, verifiedAt: { gte: startAt } },
        { receiptProof: { is: { journaled: false, effectiveAt: { gte: startAt } } } },
      ],
    };
    const attempts = await tx.paymentAttempt.findMany({
      where: {
        status: { in: ['VERIFIED', 'RECONCILED', 'RECONCILIATION_REQUIRED'] },
        OR: [
          recent,
          {
            payment: { order: boundaryOrders },
            OR: [
              { receiptProof: null, verifiedAt: { lt: startAt } },
              { receiptProof: { is: { effectiveAt: { lt: startAt } } } },
            ],
          },
        ],
      },
      orderBy: { id: 'asc' },
      take: maxAttempts + 1,
      select: {
        id: true,
        provider: true,
        providerReference: true,
        amountToman: true,
        status: true,
        verifiedAt: true,
        receiptProof: {
          select: {
            effectiveAt: true,
            socialReceiptImageDigest: true,
            accountId: true,
            amountToman: true,
            journaled: true,
            unallocated: true,
            settlementId: true,
          },
        },
        reconciliation: { select: { duplicateReceipt: true } },
        payment: {
          select: {
            refundedAmountToman: true,
            refundAllocatedToman: true,
            order: {
              select: {
                id: true,
                orderNumber: true,
                status: true,
                createdAt: true,
                deliveredAt: true,
                cancelledAt: true,
                shipment: { select: { id: true, deliveredAt: true } },
              },
            },
          },
        },
      },
    });
    if (attempts.length > maxAttempts) {
      throw new ConflictException('تعداد وصول‌های انتقالی از سقف بررسی یک افتتاحیه بیشتر است.');
    }
    const sources = attempts
      .filter(({ status, providerReference }) => status === 'VERIFIED' && providerReference)
      .map(({ id }) => id);
    if (sources.length) {
      const [{ duplicate }] = await tx.$queryRaw<[{ duplicate: boolean }]>`
        SELECT EXISTS (
          SELECT 1 FROM payment_attempts source JOIN payment_attempts other
            ON other.provider = source.provider AND other."providerReference" = source."providerReference"
            AND other.id <> source.id AND other."verifiedAt" IS NOT NULL
          LEFT JOIN payment_reconciliations r ON r."paymentAttemptId" = other.id
          WHERE source.id = ANY(${sources}::uuid[])
            AND other.status IN ('VERIFIED', 'RECONCILED', 'RECONCILIATION_REQUIRED')
            AND NOT COALESCE(r."duplicateReceipt", false)
        ) AS duplicate
      `;
      if (duplicate)
        throw new ConflictException('مرجع تأیید پرداخت تکراری است و به آشتی جداگانه نیاز دارد.');
    }

    const advances = new Map<string, { orderId: string; orderNumber: string; amount: bigint }>();
    const receipts: TransitionReceipt[] = [];
    const historicalBankReceipts: (TransitionReceipt & { bank: OpeningBankEvidenceDto })[] = [];
    const deliveries = new Map<string, Delivery>();
    for (const attempt of attempts) {
      const { order, refundedAmountToman, refundAllocatedToman } = attempt.payment;
      const proof = attempt.receiptProof;
      const knownAt = proof?.effectiveAt ?? attempt.verifiedAt;
      if (!knownAt || attempt.reconciliation?.duplicateReceipt || attempt.amountToman === 0)
        continue;

      const needsBankEvidence = !proof && attempt.provider === 'card_to_card' && knownAt >= startAt;
      const rawBank = bankEvidence.get(attempt.id);
      if (rawBank && !needsBankEvidence) {
        throw new BadRequestException('شاهد بانکی به تلاش کارت‌به‌کارتِ فاقد شاهد تعلق ندارد.');
      }
      bankEvidence.delete(attempt.id);
      const effectiveAt = rawBank ? new Date(rawBank.receivedAt) : knownAt;
      // Social intake captures the business order time and receipt time together.
      const orderAt = proof?.socialReceiptImageDigest ? proof.effectiveAt : order.createdAt;
      if (!Number.isFinite(+effectiveAt) || effectiveAt < orderAt || effectiveAt > knownAt) {
        throw new ConflictException(
          'تاریخ وصول انتقالی با زمان سفارش یا تأیید پرداخت سازگار نیست.',
        );
      }
      const beforeStart = effectiveAt < startAt;
      if (
        beforeStart &&
        (orderAt >= startAt ||
          (order.deliveredAt && order.deliveredAt < startAt) ||
          (order.cancelledAt && order.cancelledAt < startAt))
      )
        continue;

      if (
        attempt.status !== 'VERIFIED' ||
        (proof && (proof.unallocated || proof.amountToman !== attempt.amountToman)) ||
        attempt.amountToman < 0 ||
        (!proof && !rawBank && !attempt.providerReference?.trim()) ||
        refundedAmountToman > 0 ||
        refundAllocatedToman > 0 ||
        (!activeStatuses.includes(order.status) && order.status !== 'DELIVERED')
      ) {
        throw new ConflictException(
          `سفارش ${order.orderNumber} دارای وصولِ نیازمند آشتی جداگانه است.`,
        );
      }

      if (order.status === 'DELIVERED') {
        const shipment = order.shipment;
        if (
          !order.deliveredAt ||
          !shipment?.deliveredAt ||
          +shipment.deliveredAt !== +order.deliveredAt ||
          order.deliveredAt < startAt ||
          effectiveAt > order.deliveredAt
        ) {
          throw new ConflictException(
            `زمان تحویل سفارش ${order.orderNumber} برای ثبت مستند قابل تطبیق نیست.`,
          );
        }
        deliveries.set(order.id, {
          orderId: order.id,
          shipmentId: shipment.id,
          deliveredAt: shipment.deliveredAt.toISOString(),
        });
      }

      const bank = rawBank && {
        attemptId: attempt.id,
        accountId: rawBank.accountId.toLowerCase(),
        bankReference: bankReference(rawBank.bankReference),
        receivedAt: effectiveAt.toISOString(),
      };
      const receipt: TransitionReceipt = {
        attemptId: attempt.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        provider: attempt.provider,
        reference: attempt.providerReference,
        amountToman: attempt.amountToman,
        effectiveAt: effectiveAt.toISOString(),
        needsBankEvidence,
        ...(bank ? { bank } : {}),
      };

      if (beforeStart) {
        const entry = advances.get(order.id) ?? {
          orderId: order.id,
          orderNumber: order.orderNumber,
          amount: 0n,
        };
        entry.amount += BigInt(attempt.amountToman);
        advances.set(order.id, entry);
        if (bank) historicalBankReceipts.push({ ...receipt, bank });
        continue;
      }

      if (input && needsBankEvidence && !rawBank) {
        throw new BadRequestException(`شاهد بانکی وصول سفارش ${order.orderNumber} لازم است.`);
      }
      if (
        (proof && (!proof.accountId || proof.settlementId)) ||
        (!proof &&
          !needsBankEvidence &&
          (!isPaymentGatewayCode(attempt.provider) || !attempt.providerReference?.trim()))
      ) {
        throw new ConflictException(
          `مرجع یا حساب وصول سفارش ${order.orderNumber} قابل تطبیق نیست.`,
        );
      }
      receipts.push(receipt);
    }
    if (bankEvidence.size)
      throw new ConflictException('فهرست وصول‌ها تغییر کرده است. دوباره بررسی کنید.');

    return {
      evidenceRef: evidenceRef ?? null,
      advances: [...advances.values()].map(({ amount, ...row }) => ({
        ...row,
        amountToman: amount.toString(),
      })),
      receipts,
      historicalBankReceipts,
      deliveries: [...deliveries.values()],
      // Keep rows affecting the plan in the preview signature, including a change from open to delivered.
      attempts: attempts.map(({ payment, receiptProof, ...attempt }) => ({
        ...attempt,
        verifiedAt: attempt.verifiedAt?.toISOString() ?? null,
        receiptProof: receiptProof
          ? {
              effectiveAt: receiptProof.effectiveAt.toISOString(),
              accountId: receiptProof.accountId,
              amountToman: receiptProof.amountToman,
              journaled: receiptProof.journaled,
              unallocated: receiptProof.unallocated,
              settlementId: receiptProof.settlementId,
            }
          : null,
        orderStatus: payment.order.status,
      })),
    };
  }

  present(plan: OpeningTransitionPlan): OpeningTransitionCandidatesDto {
    return {
      advances: plan.advances,
      receipts: plan.receipts.map(
        ({ attemptId, orderNumber, amountToman, effectiveAt, provider, needsBankEvidence }) => ({
          attemptId,
          orderNumber,
          amountToman,
          effectiveAt: new Date(effectiveAt),
          provider,
          needsBankEvidence,
        }),
      ),
    };
  }

  async post(tx: Prisma.TransactionClient, plan: OpeningTransitionPlan, actorId: string) {
    for (const { bank, ...receipt } of plan.historicalBankReceipts) {
      await this.payments.confirmBank(
        tx,
        { ...receipt, effectiveAt: new Date(receipt.effectiveAt), actorId },
        {
          accountId: bank.accountId,
          bankReference: bank.bankReference,
          receivedAt: receipt.effectiveAt,
          amountToman: receipt.amountToman,
        },
      );
    }
    for (const { bank, ...receipt } of plan.receipts) {
      await this.payments.recordOpeningReceipt(
        tx,
        {
          ...receipt,
          effectiveAt: new Date(receipt.effectiveAt),
          actorId,
          evidenceRef: plan.evidenceRef!,
        },
        bank,
      );
    }
    for (const delivery of plan.deliveries) {
      const sale = await this.sales.recognizeDelivery(
        tx,
        delivery.orderId,
        {
          id: delivery.shipmentId,
          deliveredAt: new Date(delivery.deliveredAt),
        },
        actorId,
      );
      if (!sale)
        throw new ConflictException('فروش تحویل‌شدهٔ دورهٔ انتقال با وصول سفارش آشتی نشد.');
    }
  }
}

export type OpeningTransitionPlan = Awaited<ReturnType<FinanceOpeningTransitionService['prepare']>>;
