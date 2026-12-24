import { Logger } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { FinanceJournalService } from './finance-journal.service';
import { SaleRecognitionService } from './sale-recognition.service';

const orderId = '10000000-0000-4000-8000-000000000001';
const delivery = {
  id: '10000000-0000-4000-8000-000000000002',
  deliveredAt: new Date('2026-12-21T10:00:00Z'),
};
const sale = {
  userId: '10000000-0000-4000-8000-000000000003',
  paidAt: new Date('2026-12-21T09:00:00Z'),
  merchandiseTotalToman: 100_000,
  platingTotalToman: 0,
  discountTotalToman: 10_000,
  shippingTotalToman: 15_000,
  taxTotalToman: 2_000,
  walletAppliedToman: 5_000,
  grandTotalToman: 102_000,
  payment: { id: 'payment-id', refundedAmountToman: 0 },
};

function fixture() {
  const tx = {
    $executeRaw: jest.fn(),
    financeOpening: { findFirst: jest.fn().mockResolvedValue({ id: 1 }) },
    order: { findUniqueOrThrow: jest.fn().mockResolvedValue(sale) },
    financeJournalPosting: {
      groupBy: jest.fn().mockResolvedValue([
        { side: 'CREDIT', _sum: { amountToman: 115_000n } },
        { side: 'DEBIT', _sum: { amountToman: 5_000n } },
      ]),
    },
    walletReservation: {
      findFirst: jest.fn().mockResolvedValue({ id: 'wallet', amountToman: 5000 }),
    },
    walletLedgerEntry: { aggregate: jest.fn().mockResolvedValue({ _sum: { amountToman: null } }) },
  };
  const journal = { post: jest.fn() };
  const service = new SaleRecognitionService(journal as unknown as FinanceJournalService);
  return {
    tx,
    journal,
    recognize: (shipment = delivery) =>
      service.recognizeDelivery(tx as unknown as Prisma.TransactionClient, orderId, shipment, null),
  };
}

describe('sale recognition at delivery', () => {
  afterEach(() => jest.restoreAllMocks());

  it('uses net discounts, separate shipping and tax, captured wallet and only the applied advance', async () => {
    const { recognize, journal, tx } = fixture();
    await recognize();
    expect(journal.post).toHaveBeenCalledWith(tx, {
      sourceNamespace: 'order.delivery',
      sourceId: orderId,
      orderId,
      kind: 'SALE_RECOGNITION',
      effectiveAt: delivery.deliveredAt,
      paidAt: sale.paidAt,
      actorId: null,
      evidenceRef: `shipment:${delivery.id}`,
      postings: [
        { accountRef: 'customer:advances', side: 'DEBIT', amountToman: 102_000n },
        { accountRef: 'customer:wallet-clearing', side: 'DEBIT', amountToman: 5_000n },
        { accountRef: 'revenue:sales', side: 'CREDIT', amountToman: 90_000n },
        { accountRef: 'revenue:shipping', side: 'CREDIT', amountToman: 15_000n },
        { accountRef: 'tax:payable', side: 'CREDIT', amountToman: 2_000n },
      ],
    });
  });

  it('leaves deliveries before the accounting boundary outside the journal', async () => {
    const { recognize, journal, tx } = fixture();
    tx.financeOpening.findFirst.mockResolvedValue(null);
    await recognize();
    expect(tx.financeOpening.findFirst).toHaveBeenCalledWith({
      where: { id: 1, startAt: { lte: delivery.deliveredAt } },
      select: { id: true },
    });
    expect(tx.order.findUniqueOrThrow).not.toHaveBeenCalled();
    expect(journal.post).not.toHaveBeenCalled();
  });

  it('defers an unmatched historical advance without recording a fictitious receivable', async () => {
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { recognize, journal, tx } = fixture();
    tx.financeJournalPosting.groupBy.mockResolvedValue([]);
    await recognize();
    expect(journal.post).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(expect.stringContaining('ORDER_ADVANCE_NOT_RECONCILED'));
  });

  it('defers a delivery timestamp earlier than the established settlement', async () => {
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { recognize, journal, tx } = fixture();
    await recognize({ ...delivery, deliveredAt: new Date('2026-12-21T08:00:00Z') });
    expect(tx.financeJournalPosting.groupBy).not.toHaveBeenCalled();
    expect(journal.post).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('SETTLEMENT_NOT_ESTABLISHED_AT_DELIVERY'),
    );
  });

  it('recognizes the retained credit from a partially reversed pre-delivery capture', async () => {
    const { recognize, tx, journal } = fixture();
    tx.walletReservation.findFirst.mockResolvedValue({ id: 'wallet', amountToman: 8_000 });
    tx.walletLedgerEntry.aggregate.mockResolvedValue({ _sum: { amountToman: 3_000 } });
    await recognize();
    expect(journal.post).toHaveBeenCalledWith(
      tx,
      expect.objectContaining({
        postings: expect.arrayContaining([
          { accountRef: 'customer:wallet-clearing', side: 'DEBIT', amountToman: 5_000n },
        ]),
      }),
    );
  });

  it('defers an order whose captured club credit was already restored', async () => {
    const warning = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { recognize, journal, tx } = fixture();
    tx.walletLedgerEntry.aggregate.mockResolvedValue({ _sum: { amountToman: 10_000 } });
    await recognize();
    expect(journal.post).not.toHaveBeenCalled();
    expect(warning).toHaveBeenCalledWith(
      expect.stringContaining('WALLET_CAPTURE_ALREADY_RESTORED'),
    );
  });
});
