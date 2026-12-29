import { randomUUID } from 'node:crypto';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceOpeningService } from '../src/modules/finance/finance-opening.service';
import { FinanceOpeningTransitionService } from '../src/modules/finance/finance-opening-transition.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { SaleRecognitionService } from '../src/modules/finance/sale-recognition.service';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('finance opening transition', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;

  afterAll(async () => close?.());

  it('carries old advances, imports only verified period receipts and preserves atomicity on overlap and retry', async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    const actor = await db.user.create({ data: { phone: '+08000000519' } });
    const warehouse = await db.warehouse.create({ data: { name: 'Opening', code: 'CUTOVER' } });
    const journal = new FinanceJournalService();
    const accounts = new FinanceAccountsService(db);
    const payments = new PaymentAccountingService(db, accounts, journal);
    const sales = new SaleRecognitionService(journal);
    const opening = new FinanceOpeningService(
      db,
      accounts,
      journal,
      new FinanceOpeningTransitionService(payments, sales),
    );
    const bank = await accounts.create(
      { kind: 'BANK', bankName: 'Test bank', holderName: 'Cutover', accountNumber: '100519' },
      actor.id,
    );
    const gateway = await db.financeAccount.findUniqueOrThrow({
      where: { gatewayCode: 'zarinpal' },
    });

    // Use fixed historical timestamps to test the Tehran civil-day boundary itself.
    const startDay = '2026-03-21';
    const before = new Date('2026-03-20T20:29:59.999Z');
    const startAt = new Date('2026-03-20T20:30:00.000Z');
    const after = new Date('2026-03-22T09:00:00Z');
    const deliveredAt = new Date('2026-03-23T09:00:00Z');

    async function paidOrder(
      amount: number,
      paidAt: Date,
      provider = 'zarinpal',
      delivered = false,
      socialIntake = false,
    ) {
      const order = await db.order.create({
        data: {
          orderNumber: `TEST-${randomUUID().slice(0, 12)}`,
          userId: actor.id,
          warehouseId: warehouse.id,
          status: delivered ? 'DELIVERED' : 'PROCESSING',
          merchandiseTotalToman: amount,
          grandTotalToman: amount,
          reservationExpiresAt: new Date('2026-04-01T10:00:00Z'),
          createdAt: socialIntake ? after : new Date('2026-03-19T10:00:00Z'),
          ...(socialIntake && {
            channel: 'INSTAGRAM' as const,
            socialRequestId: randomUUID(),
            socialRequestHash: 'c'.repeat(64),
            socialCustomerName: 'Social fixture',
            shippingPricingModeSnapshot: 'COLLECT',
          }),
          paidAt,
          ...(delivered ? { deliveredAt } : {}),
          payment: {
            create: {
              status: 'PAID',
              amountToman: amount,
              paidAt,
              attempts: {
                create: {
                  provider,
                  status: 'VERIFIED',
                  amountToman: amount,
                  idempotencyKey: randomUUID(),
                  providerReference: randomUUID(),
                  verifiedAt: paidAt,
                  ...(provider === 'card_to_card'
                    ? {
                        receiptData: Buffer.from([1]),
                        receiptVerifiedByUserId: actor.id,
                        receiptMimeType: 'image/png',
                        receiptOriginalName: 'receipt.png',
                        receiptSizeBytes: 1,
                        receiptUploadedAt: paidAt,
                        receiptVerifiedAt: paidAt,
                      }
                    : { authority: randomUUID(), paymentUrl: 'https://gateway.invalid' }),
                },
              },
            },
          },
        },
        include: { payment: { include: { attempts: true } } },
      });
      if (delivered) {
        await db.shipment.create({
          data: {
            orderId: order.id,
            provider: 'manual',
            providerServiceCode: 'post',
            providerShipmentId: randomUUID(),
            providerCreationState: 'CREATED',
            status: 'DELIVERED',
            shippingCostToman: 0,
            totalWeightGrams: '1',
            shippedAt: after,
            deliveredAt,
          },
        });
      }
      return { id: order.id, attempt: order.payment!.attempts[0] };
    }

    const legacy = await paidOrder(100_000, before);
    const atStart = await paidOrder(200_000, startAt);
    const atBank = await paidOrder(300_000, after, 'card_to_card');
    const oldBank = await paidOrder(40_000, after, 'card_to_card');
    const shipped = await paidOrder(120_000, after, 'zarinpal', true);
    const social = await paidOrder(31_000, after, 'card_to_card', false, true);
    await db.$transaction((tx) =>
      payments.confirmSocialIntake(
        tx,
        {
          attemptId: social.attempt.id,
          orderId: social.id,
          amountToman: 31_000,
          effectiveAt: after,
          actorId: actor.id,
        },
        { accountId: bank.id, amountToman: 31_000, receivedAt: startAt.toISOString() },
        'd'.repeat(64),
      ),
    );
    await db.paymentReceiptProof.create({
      data: {
        attemptId: shipped.attempt.id,
        accountId: gateway.id,
        issuer: 'gateway:zarinpal',
        reference: shipped.attempt.providerReference!,
        amountToman: 120_000,
        effectiveAt: after,
        feeToman: 1_000,
      },
    });

    const candidates = await opening.transitionCandidates(startDay);
    expect(candidates.advances).toMatchObject([{ orderId: legacy.id, amountToman: '100000' }]);
    expect(candidates.receipts).toHaveLength(5);
    expect(candidates.receipts).toContainEqual(
      expect.objectContaining({
        attemptId: social.attempt.id,
        effectiveAt: startAt,
        needsBankEvidence: false,
      }),
    );

    const draft = {
      startDay,
      accounts: [],
      positions: [],
      transition: {
        evidenceRef: 'test-reconciled-statement',
        bankReceipts: [
          {
            attemptId: atBank.attempt.id,
            accountId: bank.id,
            bankReference: 'BANK-2501',
            receivedAt: after.toISOString(),
          },
          {
            attemptId: oldBank.attempt.id,
            accountId: bank.id,
            bankReference: 'BANK-2401',
            receivedAt: before.toISOString(),
          },
        ],
      },
    };
    await expect(
      opening.preview({ startDay, accounts: [], positions: [] }, actor.id),
    ).rejects.toThrow();
    const first = await opening.preview(draft, actor.id);
    expect(first.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ orderId: legacy.id, amountToman: '100000' }),
        expect.objectContaining({ orderId: oldBank.id, amountToman: '40000' }),
      ]),
    );
    expect(await db.financeJournalEvent.count()).toBe(0);
    expect(await db.financeOpening.count()).toBe(0);

    const duplicateBank = await opening.preview(
      {
        ...draft,
        transition: {
          ...draft.transition,
          bankReceipts: draft.transition.bankReceipts.map((item) => ({
            ...item,
            bankReference: 'BANK-DUPLICATE',
          })),
        },
      },
      actor.id,
    );
    await expect(opening.confirm(duplicateBank.token, actor.id)).rejects.toThrow();
    expect(await db.financeOpening.count()).toBe(0);
    expect(await db.financeJournalEvent.count()).toBe(0);
    expect(await db.paymentReceiptProof.count()).toBe(2);

    const refreshed = await opening.preview(draft, actor.id);
    const lateVerified = await paidOrder(51_000, after);
    await expect(opening.confirm(refreshed.token, actor.id)).rejects.toThrow(/پیش‌نمایش/);
    expect(await db.financeOpening.count()).toBe(0);
    const preview = await opening.preview(draft, actor.id);
    const concurrent = await Promise.allSettled([
      opening.confirm(preview.token, actor.id),
      opening.confirm(preview.token, actor.id),
    ]);
    expect(concurrent.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(concurrent.filter(({ status }) => status === 'rejected')).toHaveLength(1);
    expect(await db.financeOpening.count()).toBe(1);

    const linked = await db.financeJournalEvent.findMany({
      where: { kind: { in: ['CUSTOMER_RECEIPT', 'SALE_RECOGNITION'] } },
      include: { postings: true },
    });
    expect(linked.filter(({ kind }) => kind === 'CUSTOMER_RECEIPT')).toHaveLength(5);
    expect(linked.find(({ sourceId }) => sourceId === social.attempt.id)).toMatchObject({
      kind: 'CUSTOMER_RECEIPT',
      effectiveAt: startAt,
      totalToman: 31_000n,
    });
    expect(linked.find(({ sourceId }) => sourceId === atStart.attempt.id)).toMatchObject({
      kind: 'CUSTOMER_RECEIPT',
      orderId: atStart.id,
      effectiveAt: startAt,
      totalToman: 200_000n,
    });
    expect(linked.find(({ sourceId }) => sourceId === lateVerified.attempt.id)?.totalToman).toBe(
      51_000n,
    );
    expect(linked.find(({ kind }) => kind === 'SALE_RECOGNITION')).toMatchObject({
      orderId: shipped.id,
      effectiveAt: deliveredAt,
      totalToman: 120_000n,
    });
    expect(
      await db.paymentReceiptProof.findUnique({ where: { attemptId: shipped.attempt.id } }),
    ).toMatchObject({ journaled: true, feeToman: 1_000 });
    expect(await db.paymentReceiptProof.count()).toBe(6);
    expect(
      await db.paymentReceiptProof.findUnique({ where: { attemptId: oldBank.attempt.id } }),
    ).toMatchObject({ journaled: false, effectiveAt: before });

    for (const [orderId, amountToman] of [
      [legacy.id, 100_000n],
      [oldBank.id, 40_000n],
    ] as const) {
      expect(
        await db.financeJournalEvent.findFirst({
          where: { orderId, kind: 'OPENING_BALANCE' },
          include: { postings: true },
        }),
      ).toMatchObject({
        effectiveAt: startAt,
        postings: expect.arrayContaining([
          expect.objectContaining({
            accountRef: 'customer:advances',
            side: 'CREDIT',
            amountToman,
          }),
        ]),
      });
    }
    const delivered = await db.$transaction((tx) =>
      sales.recognizeDelivery(tx, legacy.id, { id: randomUUID(), deliveredAt }, actor.id),
    );
    expect(delivered?.kind).toBe('SALE_RECOGNITION');
    await expect(opening.confirm(preview.token, actor.id)).rejects.toThrow();
    expect(await db.paymentReceiptProof.count()).toBe(6);
  });
});
