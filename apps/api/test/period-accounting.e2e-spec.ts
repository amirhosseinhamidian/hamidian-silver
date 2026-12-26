import { jest } from '@jest/globals';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import request, { type Test as HttpTest } from 'supertest';
import { strFromU8, unzipSync } from 'fflate';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import type { OrderChannel } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { CurrentExpensesController } from '../src/modules/finance/current-expenses.controller';
import { CurrentExpensesService } from '../src/modules/finance/current-expenses.service';
import { ExpenseCategoriesService } from '../src/modules/finance/expense-categories.service';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceReportsV2Controller } from '../src/modules/finance/finance-reports-v2.controller';
import { FinanceReportsV2Service } from '../src/modules/finance/finance-reports-v2.service';
import { SupplierTransfersService } from '../src/modules/finance/supplier-transfers.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { PeriodAccountingController } from '../src/modules/finance/period-accounting.controller';
import { PeriodAccountingService } from '../src/modules/finance/period-accounting.service';
import { SaleRecognitionService } from '../src/modules/finance/sale-recognition.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/period-accounting';
const reports = '/api/v1/finance/reports-v2';
const month = '2026-05-22';
const permissions = {
  manager: [
    'finance.read',
    'finance.approve',
    'finance.correct',
    'finance.record',
    'finance.documents.read',
    'finance.export',
    'orders.read',
  ],
  reader: ['finance.read'],
  exporter: ['finance.read', 'finance.export'],
  operations: ['orders.read'],
  approver: ['finance.read', 'finance.approve'],
  recorder: ['finance.read', 'finance.approve', 'finance.record'],
} as const;

function binary(req: HttpTest) {
  return req.buffer(true).parse((response, done) => {
    const parts: Buffer[] = [];
    response.on('data', (chunk: Buffer) => parts.push(chunk));
    response.on('end', () => done(null, Buffer.concat(parts)));
    response.on('error', done);
  });
}

describe('SOF-035 accounting month, reconciliation and close', () => {
  let db: PrismaService;
  let app: INestApplication<App>;
  let closeDb: () => Promise<void>;
  let actorId: string;
  let supplierId: string;
  let warehouseId: string;
  const journal = new FinanceJournalService();
  const api = () => request(app.getHttpServer());
  const get = (selected = month, role = 'reader') =>
    api().get(base).query({ month: selected }).set('x-test-role', role);
  const update = (path: string, body: object, role = 'manager') =>
    api()
      .post(base + '/' + path)
      .set('x-test-role', role)
      .send(body);
  const change = (version: number, fields: object = {}, selected = month) => ({
    id: randomUUID(),
    month: selected,
    version,
    reason: 'Reconciled with fixture records',
    ...fields,
  });
  const entry = (kind: string, amountToman: string, fields: object = {}) => ({
    id: randomUUID(),
    effectiveDay: '2026-05-23',
    supplierId,
    evidence: 'fixture:' + randomUUID(),
    reason: 'Reviewed evidence',
    kind,
    amountToman,
    ...fields,
  });
  const date = (value: string) => new Date(value + 'T00:00:00Z');

  async function recognize(channel: OrderChannel, amount: number, at: string) {
    const deliveredAt = new Date(at);
    const order = await db.order.create({
      data: {
        orderNumber: 'SOF035-' + randomUUID().slice(0, 8),
        userId: actorId,
        warehouseId,
        channel,
        ...(channel !== 'WEBSITE' && {
          socialRequestId: randomUUID(),
          socialRequestHash: 'a'.repeat(64),
          socialCustomerName: 'Social fixture',
          shippingPricingModeSnapshot: 'COLLECT',
        }),
        status: 'DELIVERED',
        paidAt: new Date(+deliveredAt - 60_000),
        deliveredAt,
        merchandiseTotalToman: amount,
        grandTotalToman: amount,
        reservationExpiresAt: new Date(+deliveredAt + 86_400_000),
        createdAt: new Date(+deliveredAt - 120_000),
      },
    });
    await db.$transaction((tx) =>
      journal.post(tx, {
        sourceNamespace: 'order.delivery',
        sourceId: order.id,
        orderId: order.id,
        kind: 'SALE_RECOGNITION',
        effectiveAt: deliveredAt,
        postings: [
          { accountRef: 'customer:advances', side: 'DEBIT', amountToman: BigInt(amount) },
          { accountRef: 'revenue:sales', side: 'CREDIT', amountToman: BigInt(amount) },
        ],
      }),
    );
    return order;
  }

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+08000003500' } })).id;
    supplierId = (await db.supplier.create({ data: { name: 'Supplier fixture', code: 'SOF035' } }))
      .id;
    warehouseId = (
      await db.warehouse.create({ data: { name: 'Warehouse fixture', code: 'SOF035' } })
    ).id;
    const openingDay = '2026-03-21';
    const [{ startAt }] = await db.$queryRaw<
      { startAt: Date }[]
    >`SELECT (${openingDay}::date::timestamp AT TIME ZONE 'Asia/Tehran') AS "startAt"`;
    await db.financeOpening.create({
      data: {
        id: 1,
        startDay: openingDay,
        startAt,
        actorId,
        rows: [],
      },
    });
    const module = await Test.createTestingModule({
      controllers: [
        PeriodAccountingController,
        CurrentExpensesController,
        FinanceReportsV2Controller,
      ],
      providers: [
        PeriodAccountingService,
        FinanceJournalService,
        CurrentExpensesService,
        ExpenseCategoriesService,
        FinanceDocumentsService,
        FinanceReportsV2Service,
        SupplierTransfersService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof permissions;
      if (permissions[role])
        (req as RequestWithAuth).auth = {
          userId: actorId,
          phone: '+08000003500',
          sessionId: randomUUID(),
          roleCodes: ['MANAGER'],
          permissionCodes: [...permissions[role]],
        };
      next();
    });
    configureApiRouting(app);
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, forbidNonWhitelisted: true, whitelist: true }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.listen(0, '127.0.0.1');
  });

  afterAll(async () => {
    await app?.close();
    await closeDb?.();
  });

  it('uses the Tehran month boundary, excludes prepayment and reconciles purchase adjustments and channel costs', async () => {
    await recognize('WEBSITE', 10000000, '2026-05-21T20:30:00Z');
    await recognize('WHATSAPP', 5000000, '2026-06-21T20:29:59Z');
    await recognize('TELEGRAM', 7000000, '2026-06-21T20:30:00Z');
    const category = await db.expenseCategory.create({
      data: { id: randomUUID(), name: 'Packing fixture', nameKey: 'packing-fixture' },
    });
    await db.currentExpense.create({
      data: {
        id: randomUUID(),
        categoryId: category.id,
        amountToman: 90001n,
        paidDay: date('2026-06-24'),
        expenseDay: date('2026-05-25'),
        description: 'Packing',
      },
    });
    await db.currentExpense.create({
      data: {
        id: randomUUID(),
        categoryId: category.id,
        amountToman: 5000000n,
        kind: 'FIXED_ASSET',
        paidDay: date('2026-05-25'),
        description: 'New asset',
      },
    });
    await db.supplierTransfer.createMany({
      data: [
        {
          id: randomUUID(),
          supplierId,
          amountToman: 8000000n,
          paidDay: date('2026-05-22'),
          purchaseDay: date('2026-05-22'),
          purchaseToman: 8000000n,
        },
        {
          id: randomUUID(),
          supplierId,
          amountToman: 9000000n,
          paidDay: date('2026-05-23'),
          nature: 'ADVANCE',
        },
      ],
    });
    const pending = await db.order.create({
      data: {
        warehouseId,
        userId: actorId,
        orderNumber: 'SOF035-advance',
        status: 'PENDING_PAYMENT',
        merchandiseTotalToman: 500000,
        grandTotalToman: 500000,
        reservationExpiresAt: date('2026-06-24'),
        createdAt: date('2026-05-23'),
        payment: { create: { amountToman: 500000 } },
      },
      include: { payment: true },
    });
    await db.paymentAttempt.create({
      data: {
        paymentId: pending.payment!.id,
        idempotencyKey: randomUUID(),
        provider: 'irandargah',
        providerReference: randomUUID(),
        authority: randomUUID(),
        paymentUrl: 'https://payments.example.test/fixture',
        verifiedAt: date('2026-05-24'),
        createdAt: date('2026-05-24'),
        status: 'VERIFIED',
        amountToman: 200000,
      },
    });
    const incomplete = await get().expect(200);
    expect(incomplete.body).toMatchObject({
      month,
      endDay: '2026-06-21',
      report: {
        salesToman: '15000000',
        customerReceiptsToman: '200000',
        openOrderCount: 1,
        total: {
          knownCostToman: '8000000',
          grossProfit: { quality: 'INCOMPLETE', amountToman: null },
        },
      },
    });
    for (const [kind, amount] of [
      ['ADVANCE_USED', '600000'],
      ['OTHER_PERIOD', '2000000'],
      ['REMAINING_STOCK', '900000'],
      ['PURCHASE_RETURN', '300000'],
    ])
      await update('entries', entry(kind, amount)).expect(201);
    await update(
      'allocate',
      change(0, {
        source: 'CATEGORY:' + category.id,
        method: 'DRIVER',
        evidence: 'packages by channel',
        weights: { WEBSITE: 2, WHATSAPP: 1 },
      }),
      'reader',
    ).expect(403);
    await update(
      'allocate',
      change(0, {
        source: 'CATEGORY:' + category.id,
        method: 'DRIVER',
        evidence: 'packages by channel',
        weights: { WEBSITE: 2, WHATSAPP: 1 },
      }),
    ).expect(201);
    await update('entries', entry('DEPRECIATION', '1000000', { supplierId: undefined })).expect(
      201,
    );
    await update('entries', entry('TAX_ESTIMATE', '300000', { supplierId: undefined })).expect(201);
    await update('review', change(1, { costReviewed: true, taxReviewed: false })).expect(201);
    const result = await get().expect(200);
    expect(result.body.report.total).toMatchObject({
      knownCostToman: '5400000',
      operatingExpenseToman: '1090001',
      grossProfit: { amountToman: '9600000', quality: 'KNOWN' },
      beforeTax: { amountToman: '8509999', quality: 'KNOWN' },
      afterTax: { amountToman: '8209999', quality: 'ESTIMATED' },
    });
    expect(result.body.report.channels).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'WEBSITE', operatingExpenseToman: '60001' }),
        expect.objectContaining({ channel: 'WHATSAPP', operatingExpenseToman: '30000' }),
        expect.objectContaining({
          channel: 'UNALLOCATED',
          knownCostToman: '5400000',
          operatingExpenseToman: '1000000',
        }),
      ]),
    );
    expect(
      result.body.report.channels.reduce(
        (sum: bigint, row: { afterTax: { amountToman: string } }) =>
          sum + BigInt(row.afterTax.amountToman),
        0n,
      ),
    ).toBe(8209999n);
    expect(
      await db.financeJournalEvent.count({ where: { sourceNamespace: 'finance.period-entry' } }),
    ).toBe(1);
    await api()
      .get(base + '/history')
      .query({ month })
      .set('x-test-role', 'reader')
      .expect(403);
  });

  it('requires explicit review of incomplete evidence and preserves a snapshot on close and reopening', async () => {
    await update('close', change(2, { acknowledgeIncomplete: false })).expect(409);
    const close = change(2, { acknowledgeIncomplete: true });
    const competing = await Promise.all([
      update('close', close),
      update('close', change(2, { acknowledgeIncomplete: true })),
    ]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    if (competing[0].status === 201) await update('close', close).expect(201);
    const completed = await get().expect(200);
    expect(completed.body).toMatchObject({ version: 3, closedAt: expect.any(String) });
    await update('entries', entry('PURCHASE_COST', '50000')).expect(409);
    await update(
      'entries',
      entry('INCOME_TAX', '1000', {
        supplierId: undefined,
        originalPeriodDay: month,
        effectiveDay: '2026-06-23',
      }),
      'recorder',
    ).expect(403);
    const category = await db.expenseCategory.findUniqueOrThrow({
      where: { nameKey: 'packing-fixture' },
    });
    const blockedSource = await api()
      .post('/api/v1/finance/current-expenses')
      .set('x-test-role', 'manager')
      .send({
        id: randomUUID(),
        categoryId: category.id,
        description: 'Closed month',
        amountToman: '1000',
        paidDay: '2026-05-25',
      })
      .expect(409);
    expect(blockedSource.body.error.code).toBe('FINANCE_PERIOD_CLOSED');
    await expect(
      db.supplierTransfer.create({
        data: {
          id: randomUUID(),
          supplierId,
          amountToman: 100n,
          paidDay: date('2026-05-29'),
        },
      }),
    ).rejects.toThrow('The accounting period is closed.');
    await expect(
      db.$transaction((tx) =>
        journal.post(tx, {
          sourceNamespace: 'test.late',
          sourceId: randomUUID(),
          kind: 'COST_OF_SALES',
          effectiveAt: new Date('2026-06-21T20:29:59Z'),
          postings: [
            { accountRef: 'cogs:fixture', side: 'DEBIT', amountToman: 10n },
            { accountRef: 'asset:fixture', side: 'CREDIT', amountToman: 10n },
          ],
        }),
      ),
    ).rejects.toThrow('The accounting period is closed.');
    await update(
      'entries',
      entry('INCOME_TAX', '200000', {
        supplierId: undefined,
        originalPeriodDay: month,
        effectiveDay: '2026-06-23',
      }),
    ).expect(201);
    expect((await get().expect(200)).body.report).toEqual(completed.body.report);
    expect((await get('2026-06-23').expect(200)).body.report.total.confirmedIncomeTaxToman).toBe(
      '200000',
    );
    await update('reopen', change(3), 'approver').expect(403);
    await update('reopen', change(3)).expect(201);
    const opened = await get().expect(200);
    expect(opened.body).toMatchObject({ version: 4, closedAt: null, costReviewed: false });
    await update('entries', entry('PURCHASE_COST', '50000')).expect(201);
    expect((await get().expect(200)).body.report.total.knownCostToman).toBe('5450000');
    const history = await api()
      .get(base + '/history')
      .query({ month })
      .set('x-test-role', 'manager')
      .expect(200);
    expect(history.body.revisions.map(({ action }: { action: string }) => action)).toEqual([
      'REOPEN',
      'CLOSE',
      'REVIEW',
      'ALLOCATE',
    ]);
  });

  it('shows a confirmed loss and a separate recognized tax result after review', async () => {
    const selected = '2026-07-24';
    await update('entries', entry('PURCHASE_COST', '50000', { effectiveDay: selected })).expect(
      201,
    );
    await update(
      'entries',
      entry('INCOME_TAX', '10000', { effectiveDay: selected, supplierId: undefined }),
    ).expect(201);
    await update('review', change(0, { costReviewed: true, taxReviewed: true }, selected)).expect(
      201,
    );
    const result = await get(selected).expect(200);
    expect(result.body.report.total).toMatchObject({
      beforeTax: { amountToman: '-50000', quality: 'KNOWN' },
      afterTax: { amountToman: '-60000', quality: 'KNOWN' },
    });
    const posted = entry('PURCHASE_COST', '2000', { effectiveDay: selected });
    await update('entries', posted).expect(201);
    await update('entries', posted).expect(201);
    expect((await get(selected).expect(200)).body.report.total.beforeTax).toMatchObject({
      amountToman: null,
      quality: 'INCOMPLETE',
    });
  });

  it('books a witnessed cash return once and keeps it out of disbursements', async () => {
    const order = await recognize('BALE', 100000, '2026-08-25T10:00:00Z');
    const receivedAt = new Date('2026-08-26T08:00:00Z');
    const row = await db.orderReturn.create({
      data: { orderId: order.id, receivedAt, receivedByUserId: actorId, status: 'RECEIVED' },
    });
    const sales = new SaleRecognitionService(journal);
    const input = { orderId: order.id, returnId: row.id, receivedAt, amountToman: 80000, actorId };
    const before = await get('2026-08-26').expect(200);
    expect(before.body.report.checks).toContainEqual({ code: 'RETURN_ADJUSTMENT', count: 1 });
    for (let replay = 0; replay < 2; replay++) {
      await db.$transaction((tx) => sales.recognizeCashReturn(tx, input));
    }
    const after = await get('2026-08-26').expect(200);
    expect(after.body.report).toMatchObject({ salesToman: '20000', customerRefundsToman: '0' });
    expect(after.body.report.checks).toContainEqual({ code: 'RETURN_ADJUSTMENT', count: 0 });
    expect(
      await db.financeJournalEvent.count({
        where: { sourceNamespace: 'order.return', sourceId: row.id },
      }),
    ).toBe(1);
  });

  it('includes a competing committed cash record in the frozen report', async () => {
    const selected = '2026-09-25';
    const ready = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const writer = db.$transaction(
      async (tx) => {
        await tx.supplierTransfer.create({
          data: {
            id: randomUUID(),
            supplierId,
            paidDay: date(selected),
            amountToman: 777n,
            nature: 'ADVANCE',
          },
        });
        ready.resolve();
        await release.promise;
      },
      { timeout: 15000 },
    );
    await Promise.race([ready.promise, writer]);
    const closing = update('close', change(0, { acknowledgeIncomplete: true }, selected)).then(
      (response) => response,
    );
    try {
      let waiting = false;
      for (let attempt = 0; attempt < 100 && !waiting; attempt++) {
        const [lock] = await db.$queryRaw<{ waiting: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory'
            AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
            AND classid = 1163087686 AND objid = 35 AND NOT granted) AS waiting
        `;
        waiting = lock.waiting;
        if (!waiting) await new Promise((done) => setTimeout(done, 10));
      }
      expect(waiting).toBe(true);
    } finally {
      release.resolve();
      await writer;
    }
    expect((await closing).status).toBe(201);
    expect((await get(selected).expect(200)).body.report.cashOutToman).toBe('777');
  });

  it('uses verified item-cost weights and leaves heterogeneous unsupported weight unallocated', async () => {
    const selected = '2026-10-25';
    const instagram = await recognize('INSTAGRAM', 100000, '2026-10-25T12:00:00Z');
    const bale = await recognize('BALE', 100000, '2026-10-25T12:00:00Z');
    await db.orderItem.createMany({
      data: [instagram, bale].map((order, index) => ({
        orderId: order.id,
        source: 'MANUAL',
        productNameSnapshot: 'Order item fixture',
        skuSnapshot: 'SOF035-' + index,
        quantity: 1,
        unitWeightGrams: 4,
        unitSalePriceToman: 100000,
        lineTotalToman: 100000,
        supplierIdSnapshot: supplierId,
        supplierNameSnapshot: 'Supplier fixture',
        unitSupplierPriceToman: index === 0 ? 20000 : null,
      })),
    });
    await update('entries', entry('PURCHASE_COST', '50000', { effectiveDay: selected })).expect(
      201,
    );
    const unallocated = (await get(selected).expect(200)).body.report.allocations;
    expect(unallocated).toContainEqual(
      expect.objectContaining({
        source: 'SUPPLIER:' + supplierId,
        channel: 'UNALLOCATED',
        amountToman: '50000',
      }),
    );
    await db.orderItem.updateMany({
      where: { orderId: bale.id },
      data: { unitSupplierPriceToman: 30000 },
    });
    const allocated = (await get(selected).expect(200)).body.report.allocations;
    expect(allocated).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'INSTAGRAM', basis: 'ITEM_COST', amountToman: '20000' }),
        expect.objectContaining({ channel: 'BALE', basis: 'ITEM_COST', amountToman: '30000' }),
      ]),
    );
  });

  it('filters dashboard cards, activity, sales and covered profit consistently for the selected Tehran range', async () => {
    const dashboard = (from: string, to: string, role = 'reader') =>
      api()
        .get(base + '/dashboard')
        .query({ from, to })
        .set('x-test-role', role);
    await dashboard('2026-05-22', '2026-06-21', 'unknown').expect(401);
    await dashboard('2026-05-22', '2026-06-21', 'operations').expect(403);
    const empty = await dashboard('2026-04-04', '2026-04-07').expect(200);
    expect(empty.body).toMatchObject({ hasData: false, activity: [], interval: 'DAY' });
    expect(
      empty.body.trend.every((point: { salesToman: string | null }) => point.salesToman === null),
    ).toBe(true);
    const exact = await dashboard('2026-05-22', '2026-06-21').expect(200);
    expect(exact.body).toMatchObject({
      hasData: true,
      interval: 'MONTH',
      report: { salesToman: '15000000', customerReceiptsToman: '200000' },
      trend: [{ from: '2026-05-22', to: '2026-06-21', salesToman: '15000000' }],
    });
    expect(
      exact.body.activity.every(
        (row: { day: string }) => row.day >= '2026-05-22' && row.day <= '2026-06-21',
      ),
    ).toBe(true);
    expect(exact.body.activity).not.toEqual([]);
    const nextDay = await dashboard('2026-06-22', '2026-06-23').expect(200);
    expect(nextDay.body).toMatchObject({
      interval: 'DAY',
      report: { salesToman: '7000000' },
      trend: [
        { from: '2026-06-22', salesToman: '7000000', beforeTax: { amountToman: null } },
        { from: '2026-06-23', salesToman: null },
      ],
      beforeTax: { amountToman: null, quality: 'INCOMPLETE' },
    });
    await update(
      'review',
      change(1, { costReviewed: true, taxReviewed: true }, '2026-07-24'),
    ).expect(201);
    const loss = await dashboard('2026-07-23', '2026-08-22').expect(200);
    expect(loss.body.beforeTax).toEqual({ amountToman: '-52000', quality: 'KNOWN' });
    const long = await dashboard('2026-05-22', '2026-09-24').expect(200);
    expect(long.body.interval).toBe('MONTH');
    expect(long.body.trend).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ from: '2026-05-22', salesToman: '15000000' }),
        expect.objectContaining({
          from: '2026-07-23',
          beforeTax: { amountToman: '-52000', quality: 'KNOWN' },
        }),
      ]),
    );
    expect(
      long.body.trend.reduce(
        (total: bigint, point: { salesToman: string | null }) =>
          total + BigInt(point.salesToman ?? '0'),
        0n,
      ),
    ).toBe(BigInt(long.body.report.salesToman));
    const medium = await dashboard('2026-05-25', '2026-07-05').expect(200);
    expect(medium.body).toMatchObject({
      interval: 'WEEK',
      trend: expect.arrayContaining([
        {
          from: '2026-05-25',
          to: '2026-05-29',
          salesToman: null,
          beforeTax: { amountToman: null, quality: 'INCOMPLETE' },
        },
      ]),
    });
    await dashboard('2026-05-22', '2099-01-01').expect(400);
  });

  it('returns consistent performance, cash, ledger and file exports under separate permissions', async () => {
    const range = { from: '2026-05-22', to: '2026-06-21' };
    const getReport = (path: string, query = {}, role = 'manager') =>
      api()
        .get(reports + '/' + path)
        .set('x-test-role', role)
        .query({ ...range, ...query });
    const website = await getReport('performance', { channel: 'WEBSITE' }, 'reader').expect(200);
    expect(website.body.total).toMatchObject({ netRevenueToman: '10000000', channel: 'WEBSITE' });
    expect(website.body.channels).toHaveLength(1);
    expect(website.body.channels[0].recognizedOrders).toBe(1);
    const whatsApp = await getReport('performance', { channel: 'WHATSAPP' }).expect(200);
    expect(whatsApp.body.total.netRevenueToman).toBe('5000000');
    const flow = await getReport('cash').expect(200);
    expect(flow.body).toMatchObject({ incomingToman: '200000', outgoingToman: '22000000' });
    expect((await getReport('cash', { channel: 'WEBSITE' }).expect(200)).body.outgoingToman).toBe(
      '0',
    );
    await getReport('ledger', {}, 'reader').expect(403);
    const ledger = await getReport('ledger').expect(200);
    const key = ledger.body.rows.find(
      (row: { kind: string }) => row.kind === 'SALE_RECOGNITION',
    ).id;
    const detail = await api()
      .get(reports + '/ledger/' + key)
      .set('x-test-role', 'manager')
      .expect(200);
    expect(detail.body.postings).toHaveLength(2);
    await getReport('export', { report: 'profit', format: 'xlsx' }, 'reader').expect(403);
    await getReport('package', {}, 'exporter').expect(403);
    await getReport('documents', {}, 'reader').expect(403);
    const xlsx = await binary(getReport('export', { report: 'cash', format: 'xlsx' }, 'exporter'))
      .expect(200)
      .expect('Cache-Control', /no-store/)
      .expect('Content-Disposition', /\.xlsx/);
    const excel = unzipSync(xlsx.body);
    const sheet = Object.values(excel)
      .map((value) => strFromU8(value))
      .join('');
    expect(sheet).toContain('22000000');
    expect(sheet).toContain('200000');
    expect(sheet).toContain('مبلغ گردش');
    const pdf = await binary(
      getReport('export', { report: 'profit', format: 'pdf', channel: 'WEBSITE' }),
    )
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
    expect(pdf.body.toString().includes('/FontFile2')).toBe(true);
  });

  it('uses the same monthly profit and quality for the dashboard, report, Excel and PDF', async () => {
    const first = '2026-03-21';
    const second = '2026-04-21';
    const range = { from: first, to: '2026-05-21' };
    const query = (path: string, dates = range, filters = {}) =>
      api()
        .get(path)
        .set('x-test-role', 'manager')
        .query({ ...dates, ...filters });
    const profit = (amountToman: string | null, quality: string) => ({ amountToman, quality });
    const checkRange = async (dates: typeof range, amount: string | null, quality: string) => {
      const { body: dashboard } = await query(base + '/dashboard', dates).expect(200);
      const { body: performance } = await query(reports + '/performance', dates).expect(200);
      expect(dashboard.beforeTax).toEqual(profit(amount, quality));
      expect(performance.quality).toBe(quality);
      expect(performance.total).toEqual(dashboard.report.total);
      return { dashboard, performance };
    };
    const checkExports = async (dates: typeof range, amount: string | null, quality: string) => {
      const xlsx = await binary(
        query(reports + '/export', dates, { report: 'profit', format: 'xlsx' }),
      )
        .expect(200)
        .expect('Content-Disposition', /\.xlsx/);
      const excel = unzipSync(xlsx.body);
      const strings = Array.from(
        strFromU8(excel['xl/sharedStrings.xml']).matchAll(/<t(?: [^>]*)?>([^<]*)<\/t>/g),
        ([, value]) => value,
      );
      const row = strFromU8(excel['xl/worksheets/sheet2.xml']).match(/<row r="7">.*?<\/row>/)?.[0];
      const value = (column: string) =>
        row?.match(new RegExp(`<c r="${column}7"[^>]*><v>([^<]*)</v></c>`))?.[1];
      expect(strings[Number(value('A'))]).toBe('سود پیش از مالیات');
      expect(value('B')).toBe(amount ?? undefined);
      expect(strings[Number(value('C'))]).toBe(quality);

      const text = jest.spyOn(
        PDFDocument.prototype as { text: (label: string, x: number, y: number) => unknown },
        'text',
      );
      try {
        const pdf = await binary(
          query(reports + '/export', dates, { report: 'profit', format: 'pdf' }),
        )
          .expect(200)
          .expect('Content-Type', /application\/pdf/);
        expect(pdf.body.subarray(0, 5).toString()).toBe('%PDF-');
        const title = text.mock.calls.find(([label]) => label === 'سود پیش از مالیات');
        expect(title).toBeDefined();
        const cells = text.mock.calls.filter(([, , y]) => y === title?.[2]).map(([cell]) => cell);
        expect(cells).toEqual(expect.arrayContaining([amount ?? '—', quality]));
      } finally {
        text.mockRestore();
      }
    };

    await recognize('WEBSITE', 11000, '2026-03-21T10:00:00Z');
    await recognize('WEBSITE', 15000, '2026-04-21T10:00:00Z');
    await recognize('WHATSAPP', 4000, '2026-04-21T10:00:00Z');
    for (const [selected, value] of [
      [first, '3000'],
      [second, '4000'],
    ]) {
      await update('entries', entry('PURCHASE_COST', value, { effectiveDay: selected })).expect(
        201,
      );
    }
    await update(
      'entries',
      entry('INCOME_TAX', '500', { effectiveDay: first, supplierId: undefined }),
    ).expect(201);
    const category = await db.expenseCategory.create({
      data: { id: randomUUID(), name: 'QA-23 operating cost', nameKey: 'qa-23-operating-cost' },
    });
    await db.currentExpense.create({
      data: {
        id: randomUUID(),
        categoryId: category.id,
        description: 'QA-23 cost',
        amountToman: 700n,
        paidDay: date(first),
      },
    });
    await update(
      'allocate',
      change(
        0,
        {
          source: 'SUPPLIER:' + supplierId,
          method: 'DIRECT',
          weights: { WEBSITE: 1 },
          evidence: 'Direct fixture',
        },
        first,
      ),
    ).expect(201);
    await update(
      'allocate',
      change(
        0,
        {
          source: 'SUPPLIER:' + supplierId,
          method: 'NET_SALES',
          weights: {},
          evidence: 'Sales fixture',
        },
        second,
      ),
    ).expect(201);
    const approve = (version: number, selected: string) =>
      update('review', change(version, { costReviewed: true, taxReviewed: true }, selected)).expect(
        201,
      );
    await approve(1, first);
    await update('close', change(2, { acknowledgeIncomplete: true }, first)).expect(201);

    const unreviewed = await checkRange(range, null, 'INCOMPLETE');
    expect(unreviewed.dashboard.trend.map((row: { beforeTax: unknown }) => row.beforeTax)).toEqual([
      profit('7300', 'KNOWN'),
      profit(null, 'INCOMPLETE'),
    ]);
    await approve(1, second);
    const { dashboard, performance } = await checkRange(range, '22300', 'KNOWN');
    const period = await query(base + '/report').expect(200);
    expect(period.body).toEqual(dashboard.report);
    expect(dashboard.trend.map((row: { beforeTax: unknown }) => row.beforeTax)).toEqual([
      profit('7300', 'KNOWN'),
      profit('15000', 'KNOWN'),
    ]);
    expect(performance.total).toMatchObject({
      grossProfit: profit('23000', 'KNOWN'),
      afterTax: profit('21800', 'KNOWN'),
      netRevenueToman: '30000',
      knownCostToman: '7000',
      operatingExpenseToman: '700',
    });
    expect(performance.allocations).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ channel: 'WEBSITE', basis: 'DIRECT', amountToman: '3000' }),
        expect.objectContaining({ channel: 'WEBSITE', basis: 'NET_SALES', amountToman: '3158' }),
        expect.objectContaining({ channel: 'WHATSAPP', basis: 'NET_SALES', amountToman: '842' }),
        expect.objectContaining({
          channel: 'UNALLOCATED',
          basis: 'UNALLOCATED',
          amountToman: '700',
        }),
      ]),
    );
    const website = await query(reports + '/performance', range, { channel: 'WEBSITE' }).expect(
      200,
    );
    expect(website.body.total.beforeTax).toEqual(profit('19842', 'ESTIMATED'));
    expect(website.body.allocations).toHaveLength(2);
    await checkExports(range, '22300', 'ثبت‌شده');

    const partial = { ...range, to: '2026-05-20' };
    await checkRange(partial, null, 'INCOMPLETE');
    await checkExports(partial, null, 'ناقص');

    await update('entries', entry('COST_ESTIMATE', '2100', { effectiveDay: second })).expect(201);
    await checkRange(range, null, 'INCOMPLETE');
    await approve(2, second);
    const estimated = await checkRange(range, '20200', 'ESTIMATED');
    expect(estimated.performance.total.afterTax).toEqual(profit('19700', 'ESTIMATED'));
    await checkExports(range, '20200', 'تخمینی');

    const year = await checkRange({ from: '2025-11-22', to: '2026-11-21' }, null, 'INCOMPLETE');
    expect(year.dashboard.interval).toBe('MONTH');
    expect(year.dashboard.trend).toHaveLength(12);
  });

  it('lists missing documents and packages only selected files and an index', async () => {
    const range = { from: '2026-11-10', to: '2026-11-11' };
    const result = () =>
      api()
        .get(reports + '/documents')
        .set('x-test-role', 'manager');
    const category = await db.expenseCategory.findUniqueOrThrow({
      where: { nameKey: 'packing-fixture' },
    });
    const expenses = Array.from({ length: 27 }, () => randomUUID());
    await db.currentExpense.createMany({
      data: expenses.map((id) => ({
        id,
        categoryId: category.id,
        description: 'Fixture receipt',
        amountToman: 1000n,
        paidDay: date(range.from),
      })),
    });
    const valid = Buffer.from([255, 216, 255, 224, 0, 1, 34, 255, 217]);
    await new FinanceDocumentsService(db).attachToCurrentExpense(expenses[0], actorId, [
      { buffer: valid, size: valid.length, mimetype: 'image/jpeg' },
    ]);
    const first = await result()
      .query({ ...range, page: 1 })
      .expect(200);
    expect(first.body).toMatchObject({ eligible: 27, present: 1, total: 27, limit: 25 });
    expect(first.body.rows).toHaveLength(25);
    const second = await result()
      .query({ ...range, page: 2, documentStatus: 'missing' })
      .expect(200);
    expect(second.body).toMatchObject({ eligible: 27, present: 1, total: 26 });
    expect(second.body.rows).toHaveLength(1);
    expect(second.body.rows[0].files).toEqual([]);
    const has = await result()
      .query({ ...range, documentStatus: 'present' })
      .expect(200);
    expect(has.body.rows[0]).toMatchObject({
      source: 'EXPENSE',
      id: expenses[0],
      files: [
        expect.objectContaining({ owner: 'expense', ownerId: expenses[0], mimeType: 'image/jpeg' }),
      ],
    });
    const zip = await api()
      .get(reports + '/package')
      .set('x-test-role', 'manager')
      .query(range)
      .buffer(true)
      .parse((response, done) => {
        const parts: Buffer[] = [];
        response.on('data', (chunk: Buffer) => parts.push(chunk));
        response.on('end', () => done(null, Buffer.concat(parts)));
        response.on('error', done);
      })
      .expect(200)
      .expect('Content-Type', /application\/zip/);
    const unpacked = unzipSync(zip.body);
    const index = JSON.parse(strFromU8(unpacked['manifest.json']));
    expect(index.files).toEqual([expect.objectContaining({ subject: expenses[0] })]);
    expect(index.owners.filter((record: { present: boolean }) => !record.present)).toHaveLength(26);
    expect(Buffer.from(unpacked[index.files[0].path])).toEqual(valid);
    expect(Object.keys(unpacked)).toHaveLength(2);
    const missing = await api()
      .get(reports + '/package')
      .set('x-test-role', 'manager')
      .query({ ...range, documentStatus: 'missing' })
      .buffer(true)
      .parse((response, done) => {
        const parts: Buffer[] = [];
        response.on('data', (chunk: Buffer) => parts.push(chunk));
        response.on('end', () => done(null, Buffer.concat(parts)));
        response.on('error', done);
      })
      .expect(200);
    const missingArchive = unzipSync(missing.body);
    expect(Object.keys(missingArchive)).toEqual(['manifest.json']);
    expect(JSON.parse(strFromU8(missingArchive['manifest.json']))).toMatchObject({
      documentStatus: 'missing',
      files: [],
      owners: expect.arrayContaining([expect.objectContaining({ present: false })]),
    });
    const channel = await result()
      .query({ ...range, channel: 'BALE' })
      .expect(200);
    expect(channel.body).toMatchObject({ total: 0, eligible: 0, present: 0 });
  });
});
