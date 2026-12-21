import { ValidationPipe, type INestApplication } from '@nestjs/common';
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
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { PlatingExpensesController } from '../src/modules/finance/plating-expenses.controller';
import { PlatingExpensesService } from '../src/modules/finance/plating-expenses.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/plating-expenses';
const permissions = {
  manager: [
    'finance.read',
    'finance.accounts.select',
    'finance.record',
    'finance.correct',
    'finance.void',
    'finance.documents.read',
    'finance.documents.write',
  ],
  recorder: ['finance.read', 'finance.record'],
  reader: ['finance.read'],
  operations: ['orders.read'],
} as const;

describe('aggregate plating expenses', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let accountId: string;
  const actorId = randomUUID();
  const api = () => request(app!.getHttpServer());
  const create = (body: object, role = 'manager') =>
    api().post(base).set('x-test-role', role).send(body);
  const patch = (id: string, body: object, role = 'manager') =>
    api().patch(`${base}/${id}`).set('x-test-role', role).send(body);
  const voidExpense = (id: string, body: object, role = 'manager') =>
    api().post(`${base}/${id}/void`).set('x-test-role', role).send(body);
  function expense(paidDay: string, extra: object = {}) {
    return { id: randomUUID(), paidDay, amountToman: '125000', ...extra };
  }
  function report(from: string, to = from) {
    return api().get(`${base}/report`).set('x-test-role', 'reader').query({ from, to });
  }

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    accountId = (
      await db.financeAccount.create({
        data: { kind: 'CASH', label: 'Fixtures', cashKey: 'plating-fixture' },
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
      controllers: [PlatingExpensesController],
      providers: [
        PlatingExpensesService,
        FinanceJournalService,
        FinanceDocumentsService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof permissions;
      if (permissions[role])
        (req as RequestWithAuth).auth = {
          userId: actorId,
          phone: '+000000000013',
          sessionId: randomUUID(),
          roleCodes: ['ADMIN'],
          permissionCodes: [...permissions[role]],
        };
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

  it('posts once under concurrent retry and reports several payments independently of service date', async () => {
    const first = expense('2026-06-02', {
      serviceDay: '2026-06-01',
      accountId,
      note: 'Supply receipt',
    });
    const another = expense('2026-06-02', { productCount: 0, amountToman: '25000' });
    await Promise.all([create(first).expect(201), create(first).expect(201)]);
    await create(another, 'recorder').expect(201);
    await create({ ...first, amountToman: '125001' }).expect(409);
    const rows = await db.financeJournalEvent.findMany({
      where: { evidenceRef: first.id },
      include: { postings: true },
    });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      kind: 'PLATING_EXPENSE',
      orderId: null,
      effectiveAt: new Date('2026-06-01T20:30:00Z'),
      totalToman: 125000n,
    });
    expect(rows[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'plating:supply-clearing',
          side: 'DEBIT',
          amountToman: 125000n,
        }),
        expect.objectContaining({
          accountRef: `finance-account:${accountId}`,
          side: 'CREDIT',
          amountToman: 125000n,
        }),
      ]),
    );
    await report('2026-06-01').expect(200, []);
    await report('2026-06-02').expect(200, [
      { day: '2026-06-02', amountToman: '150000', productCount: '0', missingCount: 1, entries: 2 },
    ]);
    expect(await db.orderCostEntry.count()).toBe(0);
  });

  it('distinguishes unknown cost and count, enforces the opening boundary, and rejects unrelated inputs', async () => {
    const historical = expense('2026-05-30', { accountId });
    await create(historical)
      .expect(201)
      .expect(({ body }) => expect(body.posted).toBe(false));
    await report('2026-05-30').expect(200, [
      { day: '2026-05-30', amountToman: '125000', productCount: null, missingCount: 1, entries: 1 },
    ]);
    await create(expense('2026-06-05', { amountToman: undefined })).expect(400);
    await create(expense('2026-06-05', { amountToman: '0' })).expect(400);
    await create(expense('2026-02-30')).expect(400);
    await create(expense('2026-06-05', { productCount: -1 })).expect(400);
    await create(expense('2026-06-05', { workshopId: randomUUID() })).expect(400);
    await create(expense('2026-06-05', { accountId }), 'recorder').expect(403);
    await create(expense('2026-06-05'), 'reader').expect(403);
    await api().get(base).set('x-test-role', 'operations').expect(403);
  });

  it('replaces a corrected posting with matching reversals and safely voids under concurrent retry', async () => {
    const initial = expense('2026-06-08', { accountId, purpose: 'OPERATING', productCount: 4 });
    await create(initial).expect(201);
    const changed = {
      ...initial,
      id: randomUUID(),
      amountToman: '150000',
      paidDay: '2026-06-09',
      version: 1,
      reason: 'Updated receipt',
    };
    await patch(initial.id, changed, 'recorder').expect(403);
    await Promise.all([
      patch(initial.id, changed).expect(200),
      patch(initial.id, changed).expect(200),
    ]);
    await patch(initial.id, { ...changed, id: randomUUID() }).expect(409);
    await report('2026-06-08').expect(200, []);
    await report('2026-06-09').expect(200, [
      { day: '2026-06-09', amountToman: '150000', productCount: '4', missingCount: 0, entries: 1 },
    ]);
    const reversal = { id: randomUUID(), version: 2, reason: 'Duplicate source receipt' };
    await voidExpense(initial.id, reversal, 'recorder').expect(403);
    await Promise.all([
      voidExpense(initial.id, reversal).expect(201),
      voidExpense(initial.id, reversal).expect(201),
    ]);
    await voidExpense(initial.id, { ...reversal, reason: 'Changed after posting' }).expect(409);
    await patch(initial.id, { ...changed, id: randomUUID(), version: 3 }).expect(409);
    await report('2026-06-09').expect(200, []);
    const detail = await api()
      .get(`${base}/${initial.id}`)
      .set('x-test-role', 'reader')
      .expect(200);
    expect(detail.body).toMatchObject({
      posted: false,
      version: 3,
      voidedAt: expect.any(String),
      revisions: [
        { action: 'VOID', reason: reversal.reason },
        { action: 'CORRECT', values: { amountToman: '150000' } },
        { action: 'CREATE', values: { amountToman: '125000' } },
      ],
    });
    const journals = await db.financeJournalEvent.findMany({
      where: { evidenceRef: initial.id },
      include: { postings: true },
    });
    expect(journals).toHaveLength(4);
    expect(journals.filter(({ reversalOfId }) => reversalOfId)).toHaveLength(2);
    expect(
      journals
        .flatMap((event) => event.postings)
        .filter((line) => line.accountRef === 'plating:operating-expense')
        .reduce(
          (sum, line) => sum + (line.side === 'DEBIT' ? line.amountToman : -line.amountToman),
          0n,
        ),
    ).toBe(0n);
  });

  it('keeps receipts private without a journal and filters history by payment date, search and account', async () => {
    const first = expense('2026-06-10', { note: 'Local batch test' });
    const other = expense('2026-06-11', { accountId, note: 'Account batch test' });
    await create(first).expect(201);
    await create(other).expect(201);
    const attach = () =>
      api()
        .post(`${base}/${first.id}/documents`)
        .set('x-test-role', 'manager')
        .attach('files', Buffer.from('%PDF-1.4\nfixture\n%%EOF\n'), {
          filename: 'sample.pdf',
          contentType: 'application/pdf',
        });
    const uploaded = await attach().expect(201);
    await attach().expect(201);
    const list = await api()
      .get(`${base}/${first.id}/documents`)
      .set('x-test-role', 'manager')
      .expect(200);
    expect(list.body).toHaveLength(1);
    const file = uploaded.body.documents[0].id;
    await api()
      .get(`${base}/${other.id}/documents/${file}`)
      .set('x-test-role', 'manager')
      .expect(404);
    await api()
      .get(`${base}/${first.id}/documents/${file}`)
      .set('x-test-role', 'reader')
      .expect(403);
    await api()
      .get(`${base}/${first.id}/documents/${file}`)
      .set('x-test-role', 'manager')
      .expect(200)
      .expect('content-type', /octet-stream/);
    const result = await api()
      .get(base)
      .set('x-test-role', 'reader')
      .query({
        from: '2026-06-10',
        to: '2026-06-11',
        search: 'batch test',
        account: 'unassigned',
      })
      .expect(200);
    expect(result.body).toMatchObject({ total: 1, rows: [{ id: first.id }] });
  });
});
