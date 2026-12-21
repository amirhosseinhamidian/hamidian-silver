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
import { CurrentExpensesController } from '../src/modules/finance/current-expenses.controller';
import { CurrentExpensesService } from '../src/modules/finance/current-expenses.service';
import { ExpenseCategoriesService } from '../src/modules/finance/expense-categories.service';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/current-expenses';
const office = 'e7400000-0000-4000-8000-000000000002';
const internet = 'e7400000-0000-4000-8000-000000000003';
const permissions = {
  manager: [
    'finance.read',
    'finance.write',
    'finance.accounts.select',
    'finance.record',
    'finance.correct',
    'finance.documents.read',
    'finance.documents.write',
  ],
  recorder: ['finance.read', 'finance.record'],
  reader: ['finance.read'],
} as const;

describe('current expense administration and accounting', () => {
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
  const get = (suffix = '', role = 'reader') =>
    api()
      .get(base + suffix)
      .set('x-test-role', role);
  const expense = (paidDay: string, extra: object = {}) => ({
    id: randomUUID(),
    categoryId: office,
    paidDay,
    amountToman: '125000',
    description: 'Office fixture',
    ...extra,
  });

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    accountId = (
      await db.financeAccount.create({
        data: { kind: 'CASH', cashKey: 'current-fixture', label: 'Finance fixture' },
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
      controllers: [CurrentExpensesController],
      providers: [
        CurrentExpensesService,
        ExpenseCategoriesService,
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
          phone: '+000000000014',
          sessionId: randomUUID(),
          roleCodes: ['ADMIN'],
          permissionCodes: [...permissions[role]],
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

  it('protects category management, rejects equivalents, and retains payments made with an inactive category', async () => {
    const category = { id: randomUUID(), name: 'تجهیزات كاری' };
    const add = (body: object, role = 'manager') =>
      api()
        .post(base + '/categories')
        .set('x-test-role', role)
        .send(body);
    await add(category, 'recorder').expect(403);
    await add(category).expect(201);
    await add(category).expect(201);
    await add({ id: randomUUID(), name: 'تجهیزات  کاری' }).expect(409);
    const row = expense('2026-06-02', { categoryId: category.id, accountId });
    await create(row).expect(201);
    const update = (body: object) =>
      api().patch(`${base}/categories/${category.id}`).set('x-test-role', 'manager').send(body);
    await update({ version: 1, name: category.name, isActive: 'false' }).expect(400);
    await update({ version: 1, name: 'تجهیزات', isActive: false })
      .expect(200)
      .expect(({ body }) => expect(body.isActive).toBe(false));
    await create(expense('2026-06-02', { categoryId: category.id })).expect(400);
    const { id: _original, ...values } = row;
    await patch(row.id, {
      ...values,
      id: randomUUID(),
      version: 1,
      reason: 'Existing category',
      description: 'Corrected',
    }).expect(200);
    await get(`/${row.id}`)
      .expect(200)
      .expect(({ body }) => expect(body.categoryName).toBe('تجهیزات'));
    await get('/report')
      .query({ from: row.paidDay, to: row.paidDay, categoryId: category.id })
      .expect(200, [
        {
          day: row.paidDay,
          categoryId: category.id,
          categoryName: 'تجهیزات',
          amountToman: '125000',
          count: 1,
        },
      ]);
  });

  it('records a listed-account payment once and keeps independent external payments unassigned', async () => {
    const first = expense('2026-06-04', { accountId, expenseDay: '2026-06-03' });
    const second = expense('2026-06-04', {
      categoryId: internet,
      externalSource: 'Outside account',
      amountToman: '45000',
    });
    await Promise.all([create(first).expect(201), create(first).expect(201)]);
    await create({ ...first, description: 'Other values' }).expect(409);
    await create(second, 'recorder')
      .expect(201)
      .expect(({ body }) => expect(body).toMatchObject({ accountId: null, posted: false }));
    await create(expense('2026-06-04', { accountId, externalSource: 'Both' })).expect(400);
    await create(expense('2026-06-04', { accountId }), 'recorder').expect(403);
    await create(expense('2026-06-04', { description: ' ' })).expect(400);
    await create(expense('2026-06-04', { personal: true })).expect(400);
    await create(expense('2026-02-30')).expect(400);
    const events = await db.financeJournalEvent.findMany({
      where: { evidenceRef: { in: [first.id, second.id] } },
      include: { postings: true },
    });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: 'OPERATING_EXPENSE',
      orderId: null,
      effectiveAt: new Date('2026-06-03T20:30:00Z'),
    });
    expect(events[0].postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: `expense:category:${office}`,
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
    const history = await get()
      .query({
        from: '2026-06-04',
        to: '2026-06-04',
        account: 'unassigned',
        categoryId: internet,
        search: 'fixture',
      })
      .expect(200);
    expect(history.body).toMatchObject({ total: 1, rows: [{ id: second.id }] });
  });

  it('keeps reminder changes informational and permits independent date correction after a real payment', async () => {
    const first = expense('2026-06-07', { accountId, reminderDay: '2026-07-07' });
    await create({ ...first, reminderDay: first.paidDay }).expect(400);
    await create(first).expect(201);
    const report = await get('/reminders').expect(200);
    expect(report.body.rows).toEqual([
      expect.objectContaining({ id: first.id, reminderDay: '2026-07-07' }),
    ]);
    const updated = {
      ...first,
      id: randomUUID(),
      version: 1,
      reason: 'Next due date',
      reminderDay: '2026-08-07',
      expenseDay: '2026-06-06',
    };
    await patch(first.id, updated, 'recorder').expect(403);
    await patch(first.id, updated).expect(200);
    await patch(first.id, updated).expect(200);
    expect(await db.currentExpense.count({ where: { reminderDay: { not: null } } })).toBe(1);
    expect(await db.financeJournalEvent.count({ where: { evidenceRef: first.id } })).toBe(1);
    const reminders = await get('/reminders').expect(200);
    expect(reminders.body.rows[0].reminderDay).toBe('2026-08-07');
    const cleared = {
      ...updated,
      id: randomUUID(),
      version: 2,
      reason: 'Reminder completed',
      reminderDay: null,
    };
    await patch(first.id, cleared).expect(200);
    await get('/reminders').expect(200, { rows: [], total: 0, limit: 25 });
  });

  it('compensates and replaces financial edits with one effect and lists fixed-asset purchases separately', async () => {
    const first = expense('2026-06-10', { accountId });
    await create(first).expect(201);
    const amended = {
      ...first,
      id: randomUUID(),
      categoryId: internet,
      amountToman: '150000',
      version: 1,
      reason: 'Receipt corrected',
    };
    await Promise.all([patch(first.id, amended).expect(200), patch(first.id, amended).expect(200)]);
    await patch(first.id, { ...amended, id: randomUUID() }).expect(409);
    const events = await db.financeJournalEvent.findMany({ where: { evidenceRef: first.id } });
    expect(events).toHaveLength(3);
    expect(events.filter((item) => item.reversalOfId)).toHaveLength(1);
    const asset = expense('2026-06-10', {
      kind: 'FIXED_ASSET',
      accountId,
      amountToman: '12000000',
    });
    await create(asset).expect(201);
    await create(expense('2026-06-10', { kind: 'FIXED_ASSET', reminderDay: '2026-07-10' })).expect(
      400,
    );
    const posting = await db.financeJournalEvent.findFirstOrThrow({
      where: { evidenceRef: asset.id },
      include: { postings: true },
    });
    expect(posting.kind).toBe('FIXED_ASSET_PURCHASE');
    expect(posting.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'asset:fixed-assets',
          side: 'DEBIT',
          amountToman: 12000000n,
        }),
      ]),
    );
    const range = { from: '2026-06-10', to: '2026-06-10' };
    const assets = await get()
      .query({ ...range, kind: 'FIXED_ASSET' })
      .expect(200);
    expect(assets.body.rows).toEqual([expect.objectContaining({ id: asset.id })]);
    await get('/report')
      .query(range)
      .expect(200)
      .expect(({ body }) =>
        expect(body).toEqual([
          expect.objectContaining({ amountToman: '150000', categoryId: internet }),
        ]),
      );
  });

  it('keeps journals outside the opening date and stores scoped optional receipts independently', async () => {
    const historical = expense('2026-05-25', { accountId });
    const other = expense('2026-05-26');
    await create(historical)
      .expect(201)
      .expect(({ body }) => expect(body.posted).toBe(false));
    await create(other).expect(201);
    const attach = () =>
      api()
        .post(`${base}/${historical.id}/documents`)
        .set('x-test-role', 'manager')
        .attach('files', Buffer.from('%PDF-1.4\nfixture\n%%EOF\n'), {
          filename: 'fixture.pdf',
          contentType: 'application/pdf',
        });
    const first = await attach().expect(201);
    await attach().expect(201);
    const file = first.body.documents[0].id;
    const listed = await get(`/${historical.id}/documents`, 'manager').expect(200);
    expect(listed.body).toHaveLength(1);
    await get(`/${other.id}/documents/${file}`, 'manager').expect(404);
    await get(`/${historical.id}/documents/${file}`).expect(403);
    await get(`/${historical.id}/documents/${file}`, 'manager')
      .expect(200)
      .expect('content-type', /octet-stream/);
  });
});
