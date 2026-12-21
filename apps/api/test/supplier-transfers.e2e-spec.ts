import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { SupplierTransfersController } from '../src/modules/finance/supplier-transfers.controller';
import { SupplierTransfersService } from '../src/modules/finance/supplier-transfers.service';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const endpoint = '/api/v1/finance/supplier-transfers';
const pdf = Buffer.from('%PDF-1.7\nsynthetic document\n%%EOF\n');
const permissions = {
  manager: [
    'finance.read',
    'finance.accounts.select',
    'finance.record',
    'finance.correct',
    'finance.documents.read',
    'finance.documents.write',
    'finance.export',
  ],
  recorder: ['finance.read', 'finance.record'],
  reader: ['finance.read'],
  operations: ['orders.read'],
} as const;

describe('aggregate supplier transfers', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  const actorId = randomUUID();
  const supplierIds: string[] = [];
  let cashId: string;
  const api = () => request(app!.getHttpServer());

  function payment(supplierIndex: number, overrides: Record<string, unknown> = {}) {
    return {
      id: randomUUID(),
      supplierId: supplierIds[supplierIndex],
      amountToman: '100000',
      accountId: cashId,
      paidDay: '2026-06-02',
      ...overrides,
    };
  }

  const create = (body: object, role = 'manager') =>
    api().post(endpoint).set('x-test-role', role).send(body);
  const returns = (id: string, body: object) =>
    api().post(`${endpoint}/${id}/returns`).set('x-test-role', 'manager').send(body);
  const correction = (id: string, body: object, role = 'manager') =>
    api().patch(`${endpoint}/${id}`).set('x-test-role', role).send(body);

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    for (let index = 0; index < 7; index++) {
      const supplier = await db.supplier.create({
        data: { code: `SOF030-${index}`, name: `Supplier ${index}` },
      });
      supplierIds.push(supplier.id);
    }
    cashId = (
      await db.financeAccount.create({
        data: { kind: 'CASH', label: 'Local cash', cashKey: 'local cash' },
      })
    ).id;
    await db.financeOpening.create({
      data: {
        id: 1,
        startAt: new Date('2026-05-31T20:30:00.000Z'),
        startDay: '2026-06-01',
        actorId,
        rows: [],
      },
    });
    const module = await Test.createTestingModule({
      controllers: [SupplierTransfersController],
      providers: [
        FinanceDocumentsService,
        FinanceJournalService,
        SupplierTransfersService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof permissions;
      if (permissions[role]) {
        (req as RequestWithAuth).auth = {
          userId: actorId,
          sessionId: randomUUID(),
          phone: '+000000000012',
          roleCodes: ['ADMIN'],
          permissionCodes: [...permissions[role]],
        };
      }
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ transform: true, whitelist: true, forbidNonWhitelisted: true }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it('creates independent daily transfers, replays a request once, and reports exact cash totals', async () => {
    const first = payment(0, { purchaseToman: '95000', purchaseDay: '2026-05-30' });
    const second = payment(0, { amountToman: '120000' });
    await Promise.all([
      create(first).expect(201),
      create(first).expect(201),
      create(second).expect(201),
    ]);
    await create({ ...first, amountToman: '100001' }).expect(409);

    const rows = await db.financeJournalEvent.findMany({
      where: { evidenceRef: { in: [first.id, second.id] } },
      include: { postings: true },
    });
    expect(rows).toHaveLength(2);
    const journal = rows.find((row) => row.evidenceRef === first.id);
    expect(journal).toMatchObject({
      orderId: null,
      kind: 'SUPPLIER_PAYMENT',
      totalToman: 100000n,
      effectiveAt: new Date('2026-06-01T20:30:00.000Z'),
    });
    expect(journal?.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'supplier:purchases-clearing',
          side: 'DEBIT',
          amountToman: 100000n,
        }),
        expect.objectContaining({
          accountRef: `finance-account:${cashId}`,
          side: 'CREDIT',
          amountToman: 100000n,
        }),
      ]),
    );

    const query = { supplierId: first.supplierId, from: '2026-06-02', to: '2026-06-02' };
    const report = await api()
      .get(`${endpoint}/report`)
      .set('x-test-role', 'reader')
      .query(query)
      .expect(200);
    expect(report.body).toEqual([
      {
        day: '2026-06-02',
        supplierId: first.supplierId,
        supplierName: 'Supplier 0',
        paidToman: '220000',
        returnedToman: '0',
        paymentCount: 2,
      },
    ]);
    const list = await api().get(endpoint).set('x-test-role', 'reader').query(query).expect(200);
    expect(list.body).toMatchObject({ total: 2, limit: 25 });
    expect(list.body.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: first.id,
          purchaseDay: '2026-05-30',
          purchaseToman: '95000',
        }),
      ]),
    );
    expect(await db.supplierPayable.count()).toBe(0);
    expect(await db.supplierCredit.count()).toBe(0);
    expect(await db.supplierSettlement.count()).toBe(0);
  });

  it('protects optional accounts and the accounting boundary without attributing fictitious cash', async () => {
    const noAccount = payment(1, { accountId: null });
    await create(noAccount, 'recorder')
      .expect(201)
      .expect(({ body }) => expect(body.posted).toBe(false));
    const historical = payment(1, { paidDay: '2026-05-31' });
    await create(historical)
      .expect(201)
      .expect(({ body }) => expect(body.posted).toBe(false));
    expect(
      await db.financeJournalEvent.count({
        where: { evidenceRef: { in: [noAccount.id, historical.id] } },
      }),
    ).toBe(0);
    await create(payment(1), 'recorder').expect(403);
    await create(payment(1), 'reader').expect(403);
    await create(payment(1, { orderId: randomUUID() })).expect(400);
    await create(payment(1, { paidDay: '2026-02-30' })).expect(400);
    await create(payment(1, { amountToman: '1.5' })).expect(400);

    const change = {
      ...noAccount,
      id: randomUUID(),
      accountId: cashId,
      version: 1,
      reason: 'Verified account',
    };
    await correction(noAccount.id, change)
      .expect(200)
      .expect(({ body }) => expect(body.posted).toBe(true));
    await correction(noAccount.id, {
      ...change,
      id: randomUUID(),
      version: 2,
      paidDay: '2026-05-31',
    }).expect(409);
  });

  it('corrects atomically with reason, a compensating entry, and a durable revision', async () => {
    const first = payment(2, { nature: 'ADVANCE' });
    await create(first).expect(201);
    const amendment = {
      ...first,
      id: randomUUID(),
      amountToman: '110000',
      version: 1,
      reason: 'Receipt verified',
    };
    await correction(first.id, amendment, 'recorder').expect(403);
    await correction(first.id, { ...amendment, reason: ' ' }).expect(400);
    await Promise.all([
      correction(first.id, amendment).expect(200),
      correction(first.id, amendment).expect(200),
    ]);
    await correction(first.id, { ...amendment, id: randomUUID() }).expect(409);
    const row = await api().get(`${endpoint}/${first.id}`).set('x-test-role', 'reader').expect(200);
    expect(row.body).toMatchObject({
      version: 2,
      amountToman: '110000',
      revisions: [
        { version: 2, reason: 'Receipt verified', values: { amountToman: '110000' } },
        { version: 1, reason: null, values: { amountToman: '100000' } },
      ],
    });
    const journals = await db.financeJournalEvent.findMany({
      where: { evidenceRef: first.id },
      include: { postings: true },
    });
    expect(journals).toHaveLength(3);
    expect(journals.find((item) => item.reversalOfId)?.totalToman).toBe(100000n);
    const net = journals
      .flatMap((event) => event.postings)
      .filter((line) => line.accountRef === 'supplier:advances')
      .reduce(
        (sum, line) => sum + (line.side === 'DEBIT' ? line.amountToman : -line.amountToman),
        0n,
      );
    expect(net).toBe(110000n);
  });

  it('serializes refunds, distinguishes return date, and matches the period report and drill-down', async () => {
    const first = payment(3, { nature: 'INVENTORY' });
    await create(first).expect(201);
    const common = {
      accountId: cashId,
      returnedDay: '2026-06-03',
      amountToman: '65000',
      reason: 'Supplier returned funds',
    };
    const attempts = [randomUUID(), randomUUID()];
    const results = await Promise.all(attempts.map((id) => returns(first.id, { ...common, id })));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 409]);
    const winner = attempts[results.findIndex(({ status }) => status === 201)];
    await returns(first.id, { ...common, id: winner }).expect(201);
    await returns(first.id, { ...common, id: winner, reason: 'different' }).expect(409);
    await returns(first.id, {
      ...common,
      id: randomUUID(),
      amountToman: '1',
      returnedDay: '2026-06-01',
    }).expect(400);
    await correction(first.id, {
      ...first,
      id: randomUUID(),
      amountToman: '64999',
      version: 1,
      reason: 'Invalid',
    }).expect(409);
    const rows = await db.financeJournalEvent.findMany({
      where: { evidenceRef: first.id, kind: 'SUPPLIER_REFUND' },
      include: { postings: true },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'supplier:inventory-clearing',
          side: 'CREDIT',
          amountToman: 65000n,
        }),
      ]),
    );
    const query = { from: '2026-06-03', to: '2026-06-03', supplierId: first.supplierId };
    const report = await api()
      .get(`${endpoint}/report`)
      .set('x-test-role', 'reader')
      .query(query)
      .expect(200);
    expect(report.body).toEqual([
      expect.objectContaining({ paidToman: '0', returnedToman: '65000', paymentCount: 0 }),
    ]);
    await api()
      .get(`${endpoint}/report/export`)
      .set('x-test-role', 'reader')
      .query(query)
      .expect(403);
    const exported = await api()
      .get(`${endpoint}/report/export`)
      .set('x-test-role', 'manager')
      .query(query)
      .expect(200);
    expect(exported.body).toEqual(report.body);
    const drill = await api()
      .get(endpoint)
      .set('x-test-role', 'reader')
      .query({ ...query, activity: 'period' })
      .expect(200);
    expect(drill.body.rows).toEqual([
      expect.objectContaining({ id: first.id, paidDay: '2026-06-02' }),
    ]);
  });

  it('keeps optional receipt and invoice collections private, replay safe and independent of the journal', async () => {
    const parent = payment(4, { accountId: null });
    const other = payment(5, { accountId: null });
    await create(parent).expect(201);
    await create(other).expect(201);
    const upload = (category: string, role: string) =>
      api()
        .post(`${endpoint}/${parent.id}/documents/${category}`)
        .set('x-test-role', role)
        .attach('files', pdf, { filename: 'fixture.pdf', contentType: 'application/pdf' });
    await upload('RECEIPT', 'reader').expect(403);
    await upload('RECEIPT', 'manager').expect(201);
    await upload('RECEIPT', 'manager').expect(201);
    await upload('INVOICE', 'manager').expect(201);
    const list = await api()
      .get(`${endpoint}/${parent.id}/documents`)
      .set('x-test-role', 'manager')
      .expect(200);
    expect(list.body).toHaveLength(2);
    expect(list.body.map(({ category }: { category: string }) => category).sort()).toEqual([
      'INVOICE',
      'RECEIPT',
    ]);
    const id = list.body[0].id;
    const download = (parentId: string, role: string) =>
      api().get(`${endpoint}/${parentId}/documents/${id}`).set('x-test-role', role);
    await download(parent.id, 'reader').expect(403);
    await download(other.id, 'manager').expect(404);
    await download(parent.id, 'manager')
      .expect(200)
      .expect('content-type', /octet-stream/);
    await api().get(endpoint).set('x-test-role', 'operations').expect(403);
  });

  it('matches supplier, history search and account filters before paginating', async () => {
    const range = { from: '2026-06-01', to: '2026-06-02', supplierId: supplierIds[6] };
    for (const [count, accountId] of [
      [25, cashId],
      [2, null],
    ] as const) {
      for (let index = 0; index < count; index++) {
        await create(payment(6, { amountToman: '1', accountId, note: `batch ${index}` })).expect(
          201,
        );
      }
    }
    const list = (query: object) =>
      api()
        .get(endpoint)
        .set('x-test-role', 'reader')
        .query({ ...range, ...query });
    const second = await list({ page: 2 }).expect(200);
    expect(second.body).toMatchObject({ total: 27, limit: 25 });
    expect(second.body.rows).toHaveLength(2);
    const filtered = await list({ account: 'unassigned', search: 'batch 1' }).expect(200);
    expect(filtered.body).toMatchObject({ total: 1 });
    expect(filtered.body.rows[0].accountId).toBeNull();
  });
});
