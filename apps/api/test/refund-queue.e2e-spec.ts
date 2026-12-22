import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { lockOrderRowForUpdate } from '../src/common/order-row-lock';
import type { OrderChannel } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceCashFlowController } from '../src/modules/finance/finance-cash-flow.controller';
import { FinanceCashFlowService } from '../src/modules/finance/finance-cash-flow.service';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { FinanceManualMovementsService } from '../src/modules/finance/finance-manual-movements.service';
import { enqueueOrderRefund } from '../src/modules/finance/order-refund-queue';
import { PaymentRefundsService } from '../src/modules/finance/payment-refunds.service';
import { RefundQueueController } from '../src/modules/finance/refund-queue.controller';
import { RefundQueueService } from '../src/modules/finance/refund-queue.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/refund-queue';
const cashFlow = '/api/v1/finance/cash-flow';
const period = (day: string) => ({ from: day, to: day });
const jpeg = (value: number) => Buffer.from([255, 216, 255, 224, 0, 1, value, 255, 217]);
const roles = {
  manager: [
    'finance.read',
    'finance.record',
    'finance.documents.write',
    'finance.documents.read',
    'finance.accounts.select',
  ],
  recorder: ['finance.read', 'finance.record', 'finance.documents.write'],
  reader: ['finance.read'],
  operations: ['orders.read'],
} as const;
type Role = keyof typeof roles;

describe('refund disbursements through the finance API', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let legacy: PaymentRefundsService;
  let actorId: string;
  let warehouseId: string;
  let accountId: string;
  let orderNumber = 1000;

  const api = () => request(app!.getHttpServer());
  const get = (suffix = '', role: Role = 'reader') =>
    api()
      .get(base + suffix)
      .set('x-test-role', role);
  const manual = (
    orderId: string,
    amountToman: number,
    role: Role = 'manager',
    id = randomUUID(),
  ) =>
    api()
      .post(base)
      .set('x-test-role', role)
      .send({ id, orderId, amountToman, reason: 'Refund agreed with customer' });
  const payout = (
    refundId: string,
    fields: Record<string, string>,
    receipt: Buffer | null,
    role: Role = 'manager',
  ) => {
    let call = api()
      .post(base + '/' + refundId + '/disbursements')
      .set('x-test-role', role);
    for (const [key, value] of Object.entries(fields)) call = call.field(key, value);
    return receipt
      ? call.attach('receipt', receipt, { filename: 'receipt.jpg', contentType: 'image/jpeg' })
      : call;
  };
  const installment = (value: number, fields: Record<string, string> = {}) => ({
    id: randomUUID(),
    amountToman: String(value),
    paidDay: '2026-06-03',
    accountId,
    ...fields,
  });

  async function paidOrder(
    channel: OrderChannel = 'WHATSAPP',
    firstDay = '2026-06-02',
    firstAmount = 100000,
  ) {
    const order = await db.order.create({
      data: {
        orderNumber: 'TEST-SOF034-' + ++orderNumber,
        channel,
        socialRequestId: randomUUID(),
        socialRequestHash: 'a'.repeat(64),
        socialCustomerName: 'Sample customer',
        shippingPricingModeSnapshot: 'COLLECT',
        userId: actorId,
        warehouseId,
        status: 'PROCESSING',
        paidAt: new Date(firstDay + 'T10:00:00Z'),
        merchandiseTotalToman: 100000,
        grandTotalToman: 100000,
        createdAt: new Date(firstDay + 'T09:00:00Z'),
        reservationExpiresAt: new Date('2026-07-01'),
        payment: {
          create: {
            amountToman: 100000,
            status: 'PAID',
            paidAt: new Date(firstDay + 'T10:00:00Z'),
          },
        },
      },
      include: { payment: true },
    });
    await receive(order.payment!.id, firstDay, firstAmount);
    return order;
  }

  async function receive(paymentId: string, day: string, amountToman: number) {
    return db.paymentAttempt.create({
      data: {
        paymentId,
        idempotencyKey: randomUUID(),
        provider: 'irandargah',
        providerReference: randomUUID(),
        authority: randomUUID(),
        paymentUrl: 'https://payments.example.test/fixture',
        amountToman,
        status: 'VERIFIED',
        createdAt: new Date(day + 'T09:00:00Z'),
        verifiedAt: new Date(day + 'T10:00:00Z'),
      },
    });
  }

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+08000001034' } })).id;
    warehouseId = (await db.warehouse.create({ data: { name: 'Refund fixture', code: 'SOF034' } }))
      .id;
    accountId = (
      await db.financeAccount.create({
        data: { kind: 'CASH', label: 'Refund till', cashKey: 'sof034' },
      })
    ).id;
    await db.financeOpening.create({
      data: {
        id: 1,
        startDay: '2026-06-01',
        startAt: new Date('2026-05-31T20:30:00Z'),
        actorId,
        rows: [],
      },
    });
    const module = await Test.createTestingModule({
      controllers: [RefundQueueController, FinanceCashFlowController],
      providers: [
        RefundQueueService,
        FinanceCashFlowService,
        FinanceDocumentsService,
        FinanceJournalService,
        FinanceManualMovementsService,
        PaymentRefundsService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    legacy = module.get(PaymentRefundsService);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as Role;
      if (roles[role])
        (req as RequestWithAuth).auth = {
          userId: actorId,
          phone: '+08000001034',
          sessionId: randomUUID(),
          roleCodes: ['MANAGER'],
          permissionCodes: [...roles[role]],
        };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it('keeps an existing automatic request open after partial payment and reports each real transfer once', async () => {
    const order = await paidOrder();
    const refund = await db.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, order.id);
      return enqueueOrderRefund(tx, {
        orderId: order.id,
        key: 'return-fixture:' + order.id,
        actorUserId: actorId,
        retainedToman: 20000,
        note: 'Approved replacement with a lower price',
      });
    });
    const id = refund!.id;
    const journal = new FinanceJournalService();
    await db.$transaction((tx) =>
      journal.post(tx, {
        sourceNamespace: 'test.refund',
        sourceId: order.id,
        kind: 'RECEIPT_ALLOCATION',
        orderId: order.id,
        effectiveAt: new Date('2026-06-02T10:00:00Z'),
        postings: [
          { accountRef: 'asset:fixture', side: 'DEBIT', amountToman: 100000n },
          { accountRef: 'customer:advances', side: 'CREDIT', amountToman: 100000n },
        ],
      }),
    );
    await get('', 'operations').expect(403);
    const before = await get().query({ orderId: order.id, channel: 'WHATSAPP' }).expect(200);
    expect(before.body.rows).toEqual([expect.objectContaining({ id, remainingToman: 80000 })]);
    await expect(
      legacy.confirm(id, actorId, { externalReference: 'legacy-bypass' }),
    ).rejects.toMatchObject({ status: 409 });
    const first = installment(30000, { reference: 'FIRST-۳۴' });
    await payout(id, first, null).expect(400);
    await payout(id, first, Buffer.from('invalid image')).expect(400);
    await payout(id, first, jpeg(1), 'reader').expect(403);
    await payout(id, first, jpeg(1), 'recorder').expect(403);
    const repeats = await Promise.all([
      payout(id, first, jpeg(1)).expect(201),
      payout(id, first, jpeg(1)).expect(201),
    ]);
    expect(repeats[0].body).toMatchObject({
      status: 'PENDING',
      paidToman: 30000,
      remainingToman: 50000,
    });
    expect(repeats[0].body.disbursements).toEqual([
      expect.objectContaining({
        id: first.id,
        accountLabel: 'Refund till',
        reference: 'FIRST-34',
        posted: true,
        actorId,
      }),
    ]);
    expect(await db.financeDocument.count({ where: { refundDisbursementId: first.id } })).toBe(1);
    await expect(
      legacy.cancel(id, actorId, { reason: 'Partial payout already sent' }),
    ).rejects.toMatchObject({ status: 409 });
    const unrelated = await get('/report')
      .query({ ...period('2026-01-01'), orderId: order.id })
      .expect(200);
    expect(unrelated.body).toMatchObject({ rows: [], pendingCount: 1, pendingToman: '50000' });
    await payout(id, installment(50001), jpeg(2)).expect(409);
    await payout(id, installment(50000), jpeg(1)).expect(409);
    await payout(id, installment(50000, { reference: 'FIRST-34' }), jpeg(2)).expect(409);
    const second = installment(50000, { paidDay: '2026-06-04', reference: 'SECOND-34' });
    const closed = await payout(id, second, jpeg(2)).expect(201);
    expect(closed.body).toMatchObject({ status: 'CONFIRMED', remainingToman: 0, paidToman: 80000 });
    expect((await get().query({ orderId: order.id }).expect(200)).body.total).toBe(0);
    const report = await get('/report')
      .query({ from: '2026-06-03', to: '2026-06-04', channel: 'WHATSAPP', orderId: order.id })
      .expect(200);
    expect(report.body.rows).toEqual([
      { channel: 'WHATSAPP', day: '2026-06-03', amountToman: '30000' },
      { channel: 'WHATSAPP', day: '2026-06-04', amountToman: '50000' },
    ]);
    const history = await get('/history')
      .query({ ...period('2026-06-03'), status: 'CONFIRMED', search: order.orderNumber })
      .expect(200);
    expect(history.body.rows).toEqual([expect.objectContaining({ id })]);
    const flow = await api()
      .get(cashFlow)
      .set('x-test-role', 'reader')
      .query({ ...period('2026-06-03'), account: accountId })
      .expect(200);
    expect(flow.body.rows).toEqual([
      expect.objectContaining({ id: first.id, source: 'REFUND_PAYOUT', amountToman: '30000' }),
    ]);
    const events = await db.financeJournalEvent.findMany({
      where: { orderId: order.id, kind: 'CUSTOMER_REFUND' },
      include: { postings: true },
    });
    expect(events).toHaveLength(2);
    expect(events.find((event) => event.sourceId === first.id)?.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'customer:advances',
          side: 'DEBIT',
          amountToman: 30000n,
        }),
        expect.objectContaining({
          accountRef: 'finance-account:' + accountId,
          side: 'CREDIT',
          amountToman: 30000n,
        }),
      ]),
    );
    const docs = cashFlow + '/documents/refund-payout/' + first.id;
    await api().get(docs).set('x-test-role', 'reader').expect(403);
    const images = await api().get(docs).set('x-test-role', 'manager').expect(200);
    expect(images.body).toHaveLength(1);
    await api()
      .get(docs + '/' + images.body[0].id)
      .set('x-test-role', 'manager')
      .expect(200)
      .expect('Cache-Control', /no-store/)
      .expect('Content-Type', /application\/octet-stream/)
      .expect('Content-Disposition', /attachment;.*\.jpeg/);
  });

  it('serializes manual allocation and competing installments without holes in the remaining balance', async () => {
    const order = await paidOrder('BALE');
    const lookup = await get('/orders', 'manager').query({ search: order.orderNumber }).expect(200);
    expect(lookup.body).toEqual([expect.objectContaining({ id: order.id, channel: 'BALE' })]);
    await manual(order.id, 10000, 'reader').expect(403);
    const requestId = randomUUID();
    const competing = await Promise.all([
      manual(order.id, 80000, 'manager', requestId),
      manual(order.id, 80000),
    ]);
    expect(competing.map((res) => res.status).sort()).toEqual([201, 409]);
    const refund = competing.find((res) => res.status === 201)!.body;
    if (competing[0].status === 201)
      expect((await manual(order.id, 80000, 'manager', requestId).expect(201)).body.id).toBe(
        refund.id,
      );
    const payouts = await Promise.all([
      payout(refund.id, installment(60000), jpeg(3)),
      payout(refund.id, installment(60000), jpeg(4)),
    ]);
    expect(payouts.map((res) => res.status).sort()).toEqual([201, 409]);
    expect((await get('/' + refund.id).expect(200)).body).toMatchObject({
      remainingToman: 20000,
      paidToman: 60000,
    });
    const unrelated = await paidOrder('BALE');
    const open = await manual(unrelated.id, 10000).expect(201);
    await manual(unrelated.id, 10000).expect(409);
    await legacy.cancel(open.body.id, actorId, { reason: 'Duplicate request withdrawn' });
    await manual(unrelated.id, 10000).expect(201);
  });

  it('uses Tehran civil day for the verified cash limit and keeps unassigned or pre-opening transfers out of the journal', async () => {
    const order = await paidOrder('TELEGRAM', '2026-05-28', 25000);
    await receive(order.payment!.id, '2026-06-05', 75000);
    const refund = await manual(order.id, 40000).expect(201);
    await payout(refund.body.id, installment(30000, { paidDay: '2026-05-29' }), jpeg(5)).expect(
      409,
    );
    const historical = installment(20000, { paidDay: '2026-05-29' });
    const beforeOpening = await payout(refund.body.id, historical, jpeg(5)).expect(201);
    expect(beforeOpening.body.disbursements).toEqual([
      expect.objectContaining({ paidDay: '2026-05-29', posted: false }),
    ]);
    const unassigned = { id: randomUUID(), amountToman: '20000', paidDay: '2026-06-05' };
    const result = await payout(refund.body.id, unassigned, jpeg(6), 'recorder').expect(201);
    expect(result.body.disbursements[1]).toMatchObject({ accountLabel: null, posted: false });
    expect(
      await db.financeJournalEvent.count({ where: { orderId: order.id, kind: 'CUSTOMER_REFUND' } }),
    ).toBe(0);
    expect(await db.refundDisbursement.count({ where: { refundId: refund.body.id } })).toBe(2);
  });

  it('clears a documented refund liability without undoing recognized revenue', async () => {
    const order = await paidOrder('INSTAGRAM');
    const journal = new FinanceJournalService();
    const liability = await db.$transaction((tx) =>
      journal.post(tx, {
        sourceNamespace: 'test.return',
        sourceId: order.id,
        kind: 'SALE_RECOGNITION',
        orderId: order.id,
        effectiveAt: new Date('2026-06-02T12:00:00Z'),
        postings: [
          { accountRef: 'revenue:sales', side: 'DEBIT', amountToman: 40000n },
          { accountRef: 'customer:refunds-due', side: 'CREDIT', amountToman: 40000n },
        ],
      }),
    );
    const requested = await manual(order.id, 40000).expect(201);
    const evidence = installment(40000);
    await payout(requested.body.id, evidence, jpeg(7)).expect(201);
    const event = await db.financeJournalEvent.findFirstOrThrow({
      where: { sourceNamespace: 'payment.refund-disbursement', sourceId: evidence.id },
      include: { postings: true },
    });
    expect(event.postings.map(({ accountRef, side }) => [accountRef, side])).toEqual(
      expect.arrayContaining([
        ['customer:refunds-due', 'DEBIT'],
        ['finance-account:' + accountId, 'CREDIT'],
      ]),
    );
    expect(event.postings).toHaveLength(2);
    expect(
      await db.financeJournalEvent.count({
        where: { orderId: order.id, kind: 'SALE_RECOGNITION' },
      }),
    ).toBe(1);
    expect(await db.financeJournalEvent.count({ where: { reversalOfId: liability.id } })).toBe(0);
  });
});
