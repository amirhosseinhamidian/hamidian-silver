import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { FinanceOpeningService } from '../src/modules/finance/finance-opening.service';
import { SaleRecognitionService } from '../src/modules/finance/sale-recognition.service';
import { FinanceOpeningTransitionService } from '../src/modules/finance/finance-opening-transition.service';
import { OrderCostsService } from '../src/modules/finance/order-costs.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { NotificationOutboxService } from '../src/modules/notifications/notification-outbox.service';
import { OrderExpirationService } from '../src/modules/orders/order-expiration.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { CardToCardAccountsService } from '../src/modules/payments/card-to-card-accounts.service';
import { PaymentAccountingController } from '../src/modules/payments/payment-accounting.controller';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { PaymentGatewayInquiryWorker } from '../src/modules/payments/payment-gateway-inquiry.worker';
import type { VerifyGatewayPaymentResult } from '../src/modules/payments/payment-gateway.port';
import { PaymentReconciliationService } from '../src/modules/payments/payment-reconciliation.service';
import { PaymentsController } from '../src/modules/payments/payments.controller';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('site payment accounting', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let actorId: string;
  let warehouseId: string;
  let bankId: string;
  let gatewayId: string;
  let index = 0;
  let payments: PaymentsService;
  let orders: OrdersService;
  let journal: FinanceJournalService;
  const amount = 50_000;
  const provider = 'irandargah';
  const base = '/api/v1/payments';
  const api = () => request(app!.getHttpServer());
  const proof = new Map<string, VerifyGatewayPaymentResult>();
  const config = new ConfigService({
    OTP_PEPPER: 'local-payment-test',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 0,
  });

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    ({ id: actorId } = await db.user.create({ data: { phone: '+08000001000' } }));
    ({ id: warehouseId } = await db.warehouse.create({
      data: { name: 'Test stock', code: 'SOF013', isDefault: true },
    }));
    ({ id: bankId } = await db.cardToCardAccount.create({
      data: {
        cardNumber: '1000000000000001',
        ibanNumber: '000000000000000000000000',
        holderName: 'Fixture',
        bankName: 'Fixture bank',
        isCheckoutCard: true,
        isActive: true,
      },
    }));
    ({ id: gatewayId } = await db.financeAccount.findUniqueOrThrow({
      where: { gatewayCode: provider },
    }));
    const accounts = new FinanceAccountsService(db);
    journal = new FinanceJournalService();
    const accounting = new PaymentAccountingService(db, accounts, journal);
    const verify = async ({ authority, amountRial }: { authority: string; amountRial: string }) => {
      expect(amountRial).toBe(String(amount * 10));
      return proof.get(authority) ?? { success: true, referenceId: `provider:${authority}` };
    };
    payments = new PaymentsService(
      db,
      config,
      {
        providerCode: provider,
        initiate: async ({ attemptId }) => ({
          authority: attemptId,
          paymentUrl: 'https://payments.example.test/stub',
        }),
        verify,
        readVerification: verify,
      },
      new NotificationOutboxService(),
      new OrderFinanceService(db),
      new OrderCostsService(db),
      undefined,
      undefined,
      accounting,
    );
    orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      undefined,
      undefined,
      new PromotionsService(db, config),
    );
    const module = await Test.createTestingModule({
      controllers: [PaymentsController, PaymentAccountingController],
      providers: [
        { provide: PaymentsService, useValue: payments },
        { provide: PaymentAccountingService, useValue: accounting },
        { provide: CardToCardAccountsService, useValue: new CardToCardAccountsService(db) },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role');
      if (role) {
        (req as RequestWithAuth).auth = {
          userId: actorId,
          sessionId: randomUUID(),
          phone: '+08000001000',
          roleCodes: ['ADMIN'],
          permissionCodes:
            role === 'finance'
              ? ['finance.read', 'finance.record']
              : role === 'orders'
                ? ['orders.status.write']
                : ['finance.read'],
        };
      }
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.listen(0, '127.0.0.1');

    const opening = new FinanceOpeningService(
      db,
      accounts,
      journal,
      new FinanceOpeningTransitionService(accounting, new SaleRecognitionService(journal)),
    );
    const preview = await opening.preview(
      { startDay: '2025-01-01', accounts: [], positions: [] },
      actorId,
    );
    await opening.confirm(preview.token, actorId);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  async function place() {
    const sequence = ++index;
    const user = await db.user.create({
      data: { phone: `+08000001${String(sequence).padStart(3, '0')}` },
    });
    const product = await db.product.create({
      data: {
        name: 'کالای آزمایشی',
        slug: `sof013-item-${sequence}`,
        status: 'ACTIVE',
        salePriceToman: amount,
        variants: { create: { sku: `sof013-item-${sequence}` } },
      },
      include: { variants: true },
    });
    const variantId = product.variants[0].id;
    const inventory = await db.inventory.create({
      data: { warehouseId, variantId, onHand: 3 },
    });
    const body = {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: {
        recipientName: 'کاربر آزمایشی',
        phone: '09120000000',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
    };
    const quote = await orders.quotePrice(user.id, body);
    const order = await orders.createOrder(user.id, { ...body, quoteToken: quote.quoteToken });
    return { user, order, inventory };
  }

  async function gatewayOrder() {
    const fixture = await place();
    const payment = await payments.initiateOrderPayment(fixture.user.id, fixture.order.id, {
      idempotencyKey: randomUUID(),
    });
    return { ...fixture, attemptId: payment.attemptId };
  }

  async function cardOrder() {
    const fixture = await place();
    const bytes = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xd9]);
    const payment = await payments.submitCardToCardReceipt(
      fixture.user.id,
      fixture.order.id,
      randomUUID(),
      {
        buffer: bytes,
        size: bytes.length,
        originalname: 'sample.jpg',
        mimetype: 'image/jpeg',
      },
    );
    return { ...fixture, attemptId: payment.attemptId };
  }

  function events(orderId: string) {
    return db.financeJournalEvent.findMany({
      where: { orderId },
      orderBy: { kind: 'asc' },
      include: { postings: true },
    });
  }

  function postSettlement(body: object, role = 'finance') {
    return api()
      .post(base + '/gateway-settlements')
      .set('x-test-role', role)
      .send(body);
  }

  it('applies one receipt and fee through out-of-order callback, failed commit and existing inquiry retry', async () => {
    const fixture = await gatewayOrder();
    proof.set(fixture.attemptId, { success: false, code: 'IRANDARGAH_UNCONFIRMED' });
    await expect(
      payments.verifyCallback(fixture.attemptId, fixture.attemptId),
    ).rejects.toMatchObject({ status: 503 });
    expect(await events(fixture.order.id)).toHaveLength(0);
    proof.set(fixture.attemptId, {
      success: true,
      referenceId: 'atomic-success',
      actualFeeToman: 700,
    });
    const post = journal.post.bind(journal);
    const spy = jest.spyOn(journal, 'post');
    spy
      .mockImplementationOnce(post)
      .mockRejectedValueOnce(new Error('fixture fee posting failure'));
    try {
      await expect(payments.verifyCallback(fixture.attemptId, fixture.attemptId)).rejects.toThrow(
        'fixture fee posting failure',
      );
      expect(await events(fixture.order.id)).toHaveLength(0);
      expect(
        await db.paymentReceiptProof.findUnique({ where: { attemptId: fixture.attemptId } }),
      ).toBeNull();
      expect(await db.order.findUniqueOrThrow({ where: { id: fixture.order.id } })).toMatchObject({
        status: 'PENDING_PAYMENT',
      });
    } finally {
      spy.mockRestore();
    }

    const worker = new PaymentGatewayInquiryWorker(db, payments);
    await Promise.all([
      worker.processDue(new Date(Date.now() + 6 * 60_000)),
      payments.verifyCallback(fixture.attemptId, fixture.attemptId),
    ]);
    await expect(
      payments.verifyCallback(fixture.attemptId, fixture.attemptId),
    ).resolves.toMatchObject({
      alreadyVerified: true,
      orderId: fixture.order.id,
      referenceId: 'atomic-success',
    });
    const ledger = await events(fixture.order.id);
    expect(ledger.map(({ kind }) => kind)).toEqual(['CUSTOMER_RECEIPT', 'OPERATING_EXPENSE']);
    expect(ledger[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: `finance-account:${gatewayId}`,
          side: 'DEBIT',
          amountToman: 50_000n,
        }),
        expect.objectContaining({
          accountRef: 'customer:advances',
          side: 'CREDIT',
          amountToman: 50_000n,
        }),
      ]),
    );
    expect(await db.orderCostEntry.count({ where: { orderId: fixture.order.id } })).toBe(1);
    expect(
      await db.inventoryMovement.count({ where: { referenceId: fixture.order.id, type: 'SALE' } }),
    ).toBe(1);
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: fixture.order.id, type: 'PAYMENT_VERIFIED' },
      }),
    ).toBe(1);
  });

  it('reserves an economic gateway receipt across different attempts and orders', async () => {
    const [first, second] = [await gatewayOrder(), await gatewayOrder()];
    const shared = { success: true, referenceId: 'same-gateway-transaction' } as const;
    proof.set(first.attemptId, shared);
    proof.set(second.attemptId, shared);
    const results = await Promise.all(
      [first, second].map(({ attemptId }) => payments.verifyCallback(attemptId, attemptId)),
    );
    const losing = results.findIndex((result) => 'reconciliationRequired' in result);
    expect(losing).toBeGreaterThanOrEqual(0);
    const loser = [first, second][losing];
    const winner = [first, second][1 - losing];
    expect(await events(loser.order.id)).toHaveLength(0);
    expect(await events(winner.order.id)).toHaveLength(1);
    const reconciliation = await db.paymentReconciliation.findUniqueOrThrow({
      where: { paymentAttemptId: loser.attemptId },
    });
    expect(reconciliation).toMatchObject({ status: 'OPEN', duplicateReceipt: true });
    expect(await db.order.findUniqueOrThrow({ where: { id: loser.order.id } })).toMatchObject({
      status: 'PENDING_PAYMENT',
    });
    expect(
      await db.payment.findUniqueOrThrow({ where: { orderId: loser.order.id } }),
    ).toMatchObject({ status: 'PENDING' });
    await expect(
      new PaymentReconciliationService(db).resolveExternalRefund(
        reconciliation.id,
        actorId,
        'duplicate-test',
        'test',
      ),
    ).rejects.toThrow();
  });

  it('records an expired verified payment as unallocated then reuses that cash on recovery', async () => {
    const fixture = await gatewayOrder();
    proof.set(fixture.attemptId, {
      success: true,
      referenceId: 'late-evidence',
      actualFeeToman: 250,
    });
    await db.paymentAttempt.update({
      where: { id: fixture.attemptId },
      data: { nextGatewayInquiryAt: null },
    });
    const expires = new Date(Date.now() + 60 * 60_000);
    await expect(
      new OrderExpirationService(db).expireOrder(fixture.order.id, expires),
    ).resolves.toBe(true);
    await expect(
      payments.verifyCallback(fixture.attemptId, fixture.attemptId),
    ).resolves.toMatchObject({ reconciliationRequired: true });
    const reconciliation = await db.paymentReconciliation.findUniqueOrThrow({
      where: { paymentAttemptId: fixture.attemptId },
    });
    expect((await events(fixture.order.id)).map(({ kind }) => kind)).toEqual([
      'UNALLOCATED_CUSTOMER_RECEIPT',
      'OPERATING_EXPENSE',
    ]);
    const target = {
      expectedAttemptId: fixture.attemptId,
      expectedOrderNumber: fixture.order.orderNumber,
      expectedAmountToman: amount,
    };
    await expect(
      payments.recoverReconciledOrder(reconciliation.id, actorId, { ...target, dryRun: true }),
    ).resolves.toMatchObject({ dryRun: true });
    expect(await events(fixture.order.id)).toHaveLength(2);
    const recover = () =>
      payments.recoverReconciledOrder(reconciliation.id, actorId, {
        ...target,
        dryRun: false,
        noExternalRefundConfirmed: true,
        resolutionNote: 'Test verification and stock',
      });
    const [first, second] = await Promise.all([recover(), recover()]);
    expect(
      [first, second].map((result) => 'alreadyVerified' in result && result.alreadyVerified).sort(),
    ).toEqual([false, true]);
    const ledger = await events(fixture.order.id);
    expect(ledger.map(({ kind }) => kind)).toEqual([
      'UNALLOCATED_CUSTOMER_RECEIPT',
      'RECEIPT_ALLOCATION',
      'OPERATING_EXPENSE',
    ]);
    expect(ledger[1].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'customer:unallocated-receipts',
          side: 'DEBIT',
          amountToman: 50_000n,
        }),
        expect.objectContaining({
          accountRef: 'customer:advances',
          side: 'CREDIT',
          amountToman: 50_000n,
        }),
      ]),
    );
    expect(await db.orderCostEntry.count({ where: { orderId: fixture.order.id } })).toBe(1);
  });

  it('requires a matched bank transaction and blocks repeat use across receipts', async () => {
    const first = await cardOrder();
    const second = await cardOrder();
    const confirm = (attemptId: string, data: object, role = 'orders') =>
      api()
        .post(`${base}/attempts/${attemptId}/receipt/confirm`)
        .set('x-test-role', role)
        .send(data);
    const data = {
      accountId: bankId,
      bankReference: 'بانک',
      receivedAt: new Date(Date.now() - 3_000).toISOString(),
      amountToman: amount,
    };
    await api()
      .get(base + '/receipt-bank-options')
      .set('x-test-role', 'reader')
      .expect(403);
    const options = await api()
      .get(base + '/receipt-bank-options')
      .set('x-test-role', 'orders')
      .expect(200);
    expect(options.body).toContainEqual({ id: bankId, label: 'Fixture bank • 0001' });
    expect(JSON.stringify(options.body)).not.toContain('1000000000000001');
    await confirm(first.attemptId, {}).expect(400);
    await confirm(first.attemptId, { ...data, bankReference: 'AB۰۱۲۳' }, 'finance').expect(403);
    await confirm(first.attemptId, { ...data, bankReference: 'AB۰۱۲۳', amountToman: 49999 }).expect(
      409,
    );
    expect(await events(first.order.id)).toHaveLength(0);
    // Canonical Persian and ASCII representations identify the same bank movement.
    const [a, b] = await Promise.all([
      confirm(first.attemptId, { ...data, bankReference: 'ab۰۱۲۳' }),
      confirm(second.attemptId, { ...data, bankReference: 'AB0123' }),
    ]);
    expect([a.status, b.status].sort()).toEqual([201, 409]);
    const winner = a.status === 201 ? first : second;
    const loser = a.status === 201 ? second : first;
    await confirm(winner.attemptId, { ...data, bankReference: 'AB0123' }).expect(201);
    await confirm(winner.attemptId, { ...data, bankReference: 'AB0124' }).expect(409);
    expect(await events(loser.order.id)).toHaveLength(0);
    expect((await events(winner.order.id))[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: `finance-account:${bankId}`,
          side: 'DEBIT',
          amountToman: 50_000n,
        }),
      ]),
    );
  });

  it('keeps earlier receipt evidence for deduplication and leaves the period ledger empty', async () => {
    const fixture = await cardOrder();
    await api()
      .post(`${base}/attempts/${fixture.attemptId}/receipt/confirm`)
      .set('x-test-role', 'orders')
      .send({
        accountId: bankId,
        bankReference: 'HISTORICAL-123',
        receivedAt: '2024-12-31T10:00:00+03:30',
        amountToman: amount,
      })
      .expect(201);
    expect(
      await db.paymentReceiptProof.findUniqueOrThrow({ where: { attemptId: fixture.attemptId } }),
    ).toMatchObject({ journaled: false });
    expect(await events(fixture.order.id)).toHaveLength(0);
  });

  it('settles verified receipts separately and expenses only the fee still unrecorded', async () => {
    const [known, unknown] = [await gatewayOrder(), await gatewayOrder()];
    proof.set(known.attemptId, { success: true, referenceId: 'fee-known', actualFeeToman: 1_000 });
    await payments.verifyCallback(known.attemptId, known.attemptId);
    await payments.verifyCallback(unknown.attemptId, unknown.attemptId);
    expect(await db.orderCostEntry.count({ where: { orderId: unknown.order.id } })).toBe(0);
    const pending = await api()
      .get(base + '/gateway-settlements/receipts?provider=irandargah')
      .set('x-test-role', 'finance')
      .expect(200);
    expect(pending.body.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ attemptId: known.attemptId, feeToman: 1_000 }),
        expect.objectContaining({ attemptId: unknown.attemptId, feeToman: null }),
      ]),
    );

    const data = {
      provider,
      reference: 'batch-1',
      bankAccountId: bankId,
      bankReference: 'PAYOUT-101',
      attemptIds: [known.attemptId, unknown.attemptId],
      evidenceRef: 'statement-fixture',
      settledAt: new Date().toISOString(),
      grossToman: '100000',
      netToman: '98000',
      feeToman: '2000',
    };
    await postSettlement(data, 'reader').expect(403);
    await postSettlement({ ...data, grossToman: '99000' }).expect(400);
    await postSettlement({ ...data, feeToman: '500', netToman: '99500' }).expect(409);
    await postSettlement({ ...data, bankReference: 'AB0123' }).expect(409);
    expect(await db.paymentGatewaySettlement.count()).toBe(0);
    const [first, repeat] = await Promise.all([
      postSettlement(data),
      postSettlement({ ...data, attemptIds: [...data.attemptIds].reverse() }),
    ]);
    expect(first.status).toBe(201);
    expect(repeat.status).toBe(201);
    expect(first.body).toEqual(repeat.body);
    expect(first.body).toMatchObject({
      grossToman: '100000',
      netToman: '98000',
      feeToman: '2000',
      priorFeeToman: '1000',
    });
    await postSettlement({ ...data, reference: 'batch-2', bankReference: 'PAYOUT-102' }).expect(
      409,
    );
    await postSettlement({ ...data, evidenceRef: 'changed-statement' }).expect(409);
    const transaction = await db.financeJournalEvent.findFirstOrThrow({
      where: { sourceId: first.body.id, kind: 'GATEWAY_SETTLEMENT' },
      include: { postings: true },
    });
    expect(transaction.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: `finance-account:${bankId}`,
          side: 'DEBIT',
          amountToman: 98_000n,
        }),
        expect.objectContaining({
          accountRef: 'expense:gateway-fees',
          side: 'DEBIT',
          amountToman: 1_000n,
        }),
        expect.objectContaining({
          accountRef: `finance-account:${gatewayId}`,
          side: 'CREDIT',
          amountToman: 99_000n,
        }),
      ]),
    );
    expect(await db.financeJournalEvent.count({ where: { kind: 'SALE_RECOGNITION' } })).toBe(0);
    const nextCard = await cardOrder();
    await api()
      .post(`${base}/attempts/${nextCard.attemptId}/receipt/confirm`)
      .set('x-test-role', 'orders')
      .send({
        accountId: bankId,
        bankReference: 'PAYOUT-101',
        receivedAt: new Date().toISOString(),
        amountToman: amount,
      })
      .expect(409);
  });
});
