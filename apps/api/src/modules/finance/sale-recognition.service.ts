import { Injectable, Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import {
  customerAdvancesAccount,
  customerRefundsDueAccount,
  FinanceJournalService,
  type PostFinanceJournalEvent,
} from './finance-journal.service';
import { orderCashReceived } from './order-refund-queue';

@Injectable()
export class SaleRecognitionService {
  private readonly logger = new Logger(SaleRecognitionService.name);

  constructor(private readonly journal: FinanceJournalService) {}

  async recognizeCashReturn(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      returnId: string;
      receivedAt: Date;
      amountToman: number;
      actorId: string;
    },
  ) {
    if (input.amountToman <= 0) return;
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
    const opening = await tx.financeOpening.findFirst({
      where: { id: 1, startAt: { lte: input.receivedAt } },
      select: { id: true },
    });
    if (!opening) return;
    const sale = await tx.financeJournalEvent.findFirst({
      where: {
        orderId: input.orderId,
        kind: 'SALE_RECOGNITION',
        effectiveAt: { lte: input.receivedAt },
        reversalOfId: null,
        reversal: null,
      },
      select: { id: true },
    });
    if (!sale) return;
    const amount = BigInt(input.amountToman);
    const previous = await tx.financeJournalEvent.findFirst({
      where: { sourceNamespace: 'order.return', sourceId: input.returnId, kind: 'SALE_ADJUSTMENT' },
      select: { id: true },
    });
    if (previous) return;
    const balances = await tx.financeJournalPosting.groupBy({
      by: ['side'],
      where: {
        accountRef: 'revenue:sales',
        event: {
          orderId: input.orderId,
          kind: { in: ['SALE_RECOGNITION', 'SALE_ADJUSTMENT'] },
          effectiveAt: { lte: input.receivedAt },
        },
      },
      _sum: { amountToman: true },
    });
    const balance = balances.reduce(
      (sum, row) => sum + (row.side === 'CREDIT' ? 1n : -1n) * (row._sum.amountToman ?? 0n),
      0n,
    );
    if (balance < amount)
      return this.referForReview(input.orderId, 'RETURN_EXCEEDS_RECOGNIZED_REVENUE');
    return this.journal.post(tx, {
      sourceNamespace: 'order.return',
      sourceId: input.returnId,
      kind: 'SALE_ADJUSTMENT',
      orderId: input.orderId,
      effectiveAt: input.receivedAt,
      actorId: input.actorId,
      evidenceRef: `order-return:${input.returnId}`,
      postings: [
        { accountRef: 'revenue:sales', side: 'DEBIT', amountToman: amount },
        { accountRef: customerRefundsDueAccount, side: 'CREDIT', amountToman: amount },
      ],
    });
  }

  async recognizeDedicatedRestock(
    tx: Prisma.TransactionClient,
    input: {
      orderId: string;
      returnItemId: string;
      amountToman: bigint;
      receivedAt: Date;
      actorId: string;
    },
  ) {
    if (input.amountToman <= 0n) return;
    const recognized = await tx.financeJournalEvent.findFirst({
      where: {
        orderId: input.orderId,
        sourceNamespace: 'order.dedicated-cost',
        kind: 'COST_OF_SALES',
        reversalOfId: null,
        reversal: null,
      },
      select: { id: true },
    });
    if (!recognized) return;
    return this.journal.post(tx, {
      sourceNamespace: 'order.dedicated-restock',
      sourceId: input.returnItemId,
      orderId: input.orderId,
      kind: 'COST_OF_SALES',
      effectiveAt: input.receivedAt,
      actorId: input.actorId,
      postings: [
        { accountRef: 'asset:dedicated-inventory', side: 'DEBIT', amountToman: input.amountToman },
        { accountRef: 'cost:dedicated-inventory', side: 'CREDIT', amountToman: input.amountToman },
      ],
    });
  }

  async recognizeDelivery(
    tx: Prisma.TransactionClient,
    orderId: string,
    shipment: { id: string; deliveredAt: Date | null },
    actorId: string | null,
  ) {
    const effectiveAt = shipment.deliveredAt;
    if (!effectiveAt) return this.referForReview(orderId, 'DELIVERY_TIMESTAMP_MISSING');

    // Use the same boundary lock as receipt posting and opening confirmation.
    await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
    const opening = await tx.financeOpening.findFirst({
      where: { id: 1, startAt: { lte: effectiveAt } },
      select: { id: true },
    });
    if (!opening) return;

    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        userId: true,
        paidAt: true,
        merchandiseTotalToman: true,
        platingTotalToman: true,
        discountTotalToman: true,
        shippingTotalToman: true,
        taxTotalToman: true,
        walletAppliedToman: true,
        grandTotalToman: true,
        payment: { select: { id: true, refundedAmountToman: true } },
        items: { where: { stockSource: 'DEDICATED', removedAt: null }, select: { id: true } },
      },
    });

    const sales = BigInt(
      order.merchandiseTotalToman + order.platingTotalToman - order.discountTotalToman,
    );
    const shipping = BigInt(order.shippingTotalToman);
    const tax = BigInt(order.taxTotalToman);
    const wallet = BigInt(order.walletAppliedToman);
    const cash = BigInt(order.grandTotalToman);
    if (
      sales < 0n ||
      shipping < 0n ||
      tax < 0n ||
      wallet < 0n ||
      cash < 0n ||
      sales + shipping + tax !== wallet + cash
    ) {
      return this.referForReview(orderId, 'ORDER_TOTALS_DO_NOT_RECONCILE');
    }
    if (cash + wallet === 0n) return;
    if (!order.paidAt || order.paidAt > effectiveAt) {
      return this.referForReview(orderId, 'SETTLEMENT_NOT_ESTABLISHED_AT_DELIVERY');
    }

    if (cash > 0n) {
      const advances = await tx.financeJournalPosting.groupBy({
        by: ['side'],
        where: {
          accountRef: customerAdvancesAccount,
          event: { orderId, effectiveAt: { lte: effectiveAt } },
        },
        _sum: { amountToman: true },
      });
      const balance = advances.reduce(
        (total, { side, _sum }) =>
          total + (side === 'CREDIT' ? 1n : -1n) * (_sum.amountToman ?? 0n),
        0n,
      );
      const payment = order.payment;
      if (
        !payment ||
        balance < cash ||
        (payment.refundedAmountToman > 0 &&
          BigInt((await orderCashReceived(tx, payment.id)) - payment.refundedAmountToman) < cash)
      ) {
        return this.referForReview(orderId, 'ORDER_ADVANCE_NOT_RECONCILED');
      }
    }

    if (wallet > 0n) {
      const capture = await tx.walletReservation.findFirst({
        where: {
          orderId,
          userId: order.userId,
          status: 'CAPTURED',
          resolvedAt: { lte: effectiveAt },
        },
        select: { id: true, amountToman: true },
      });
      if (!capture) return this.referForReview(orderId, 'WALLET_CAPTURE_NOT_RECONCILED');
      const restored = await tx.walletLedgerEntry.aggregate({
        where: {
          reservationId: capture.id,
          fromBucket: 'CAPTURED',
          operation: { recordedAt: { lte: effectiveAt } },
        },
        _sum: { amountToman: true },
      });
      const restoredToman = restored._sum.amountToman ?? 0;
      if (BigInt(capture.amountToman - restoredToman) !== wallet) {
        return this.referForReview(
          orderId,
          restoredToman ? 'WALLET_CAPTURE_ALREADY_RESTORED' : 'WALLET_CAPTURE_NOT_RECONCILED',
        );
      }
    }

    const postings: PostFinanceJournalEvent['postings'] = [
      { accountRef: customerAdvancesAccount, side: 'DEBIT', amountToman: cash },
      { accountRef: 'customer:wallet-clearing', side: 'DEBIT', amountToman: wallet },
      { accountRef: 'revenue:sales', side: 'CREDIT', amountToman: sales },
      { accountRef: 'revenue:shipping', side: 'CREDIT', amountToman: shipping },
      { accountRef: 'tax:payable', side: 'CREDIT', amountToman: tax },
    ];

    const recognized = await this.journal.post(tx, {
      sourceNamespace: 'order.delivery',
      sourceId: orderId,
      kind: 'SALE_RECOGNITION',
      orderId,
      effectiveAt,
      paidAt: order.paidAt,
      actorId,
      evidenceRef: `shipment:${shipment.id}`,
      postings: postings.filter(({ amountToman }) => amountToman > 0n),
    });
    if (order.items?.length) {
      const items = await tx.orderDedicatedStockAllocation.findMany({
        where: { state: 'SOLD', orderItemId: { in: order.items.map(({ id }) => id) } },
        select: {
          costToman: true,
          revision: true,
          orderItem: { select: { dedicatedStockRevision: true } },
        },
      });
      const amount = items.reduce(
        (total, row) =>
          row.revision === row.orderItem.dedicatedStockRevision
            ? total + (row.costToman ?? 0n)
            : total,
        0n,
      );
      if (amount > 0n) {
        await this.journal.post(tx, {
          sourceNamespace: 'order.dedicated-cost',
          sourceId: orderId,
          orderId,
          kind: 'COST_OF_SALES',
          effectiveAt,
          actorId,
          evidenceRef: `shipment:${shipment.id}`,
          postings: [
            { accountRef: 'cost:dedicated-inventory', side: 'DEBIT', amountToman: amount },
            { accountRef: 'asset:dedicated-inventory', side: 'CREDIT', amountToman: amount },
          ],
        });
      }
    }
    return recognized;
  }

  private referForReview(orderId: string, reason: string) {
    this.logger.warn(`Sale recognition deferred for order ${orderId} (${reason})`);
  }
}
