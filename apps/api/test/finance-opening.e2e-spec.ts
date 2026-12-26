import { jest } from '@jest/globals';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type {
  AuthenticatedPrincipal,
  RequestWithAuth,
} from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { FinanceOpeningController } from '../src/modules/finance/finance-opening.controller';
import { FinanceOpeningService } from '../src/modules/finance/finance-opening.service';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { SaleRecognitionService } from '../src/modules/finance/sale-recognition.service';
import { FinanceOpeningTransitionService } from '../src/modules/finance/finance-opening-transition.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('finance opening and cutover', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let journal: FinanceJournalService;
  let cashId: string;
  let zeroId: string;
  let bankId: string;
  let unknownId: string;
  let winnerToken: string;
  const path = '/api/v1/finance/opening';
  const api = () => request(app!.getHttpServer());
  const actorId = randomUUID();
  const authorities = {
    manager: {
      userId: actorId,
      roleCodes: ['MANAGER'],
      permissionCodes: ['finance.read', 'finance.approve', 'finance.correct'],
    },
    other: {
      userId: randomUUID(),
      roleCodes: ['MANAGER'],
      permissionCodes: ['finance.read', 'finance.approve'],
    },
    reader: { userId: randomUUID(), roleCodes: ['ADMIN'], permissionCodes: ['finance.read'] },
    delegated: {
      userId: randomUUID(),
      roleCodes: ['ADMIN'],
      permissionCodes: ['finance.read', 'finance.approve', 'finance.correct'],
    },
  } satisfies Record<
    string,
    Pick<AuthenticatedPrincipal, 'userId' | 'roleCodes' | 'permissionCodes'>
  >;

  const startDay = '2026-12-20';
  const draft = () => ({
    startDay,
    accounts: [
      { accountId: cashId, amountToman: '9007199254740993', evidenceRef: 'cash-count-1' },
      { accountId: zeroId, amountToman: '0', evidenceRef: 'cash-count-2' },
      { accountId: bankId, amountToman: '-500', evidenceRef: 'daily-bank-statement' },
    ],
    positions: [
      {
        kind: 'CUSTOMER_ADVANCE',
        label: 'Order A',
        sourceRef: 'order-A',
        amountToman: '4000',
        evidenceRef: 'order-receipt-A',
      },
      {
        kind: 'OWN_INVENTORY',
        label: 'Inventory A',
        sourceRef: 'stock-A',
        amountToman: '6000',
        evidenceRef: 'stock-count-A',
      },
      {
        kind: 'FUND_ASSET',
        label: 'Fund A',
        sourceRef: 'fund-A',
        evidenceRef: 'valuation-pending',
      },
    ],
  });
  const preview = (body: object = draft()) =>
    api()
      .post(path + '/preview')
      .set('x-test-role', 'manager')
      .send(body);
  const confirm = (token: string, role = 'manager') =>
    api()
      .post(path + '/confirm')
      .set('x-test-role', role)
      .send({ token, confirmed: true });
  const status = (day?: string) =>
    api()
      .get(day ? `${path}?day=${day}` : path)
      .set('x-test-role', 'reader');
  const adjust = (data: object, role = 'delegated') =>
    api()
      .post(path + '/adjustments')
      .set('x-test-role', role)
      .send(data);

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    await db.user.create({ data: { id: actorId, phone: '+000000000022' } });
    const [cash, zero, unknown, bank] = await Promise.all([
      db.financeAccount.create({
        data: { kind: 'CASH', label: 'Cash A', cashKey: 'sof012-cash-a' },
      }),
      db.financeAccount.create({
        data: { kind: 'CASH', label: 'Cash B', cashKey: 'sof012-cash-b' },
      }),
      db.financeAccount.findUniqueOrThrow({ where: { gatewayCode: 'zarinpal' } }),
      new FinanceAccountsService(db).create(
        { kind: 'BANK', bankName: 'Test bank', holderName: 'Holder', accountNumber: '100001' },
        actorId,
      ),
    ]);
    ({ id: cashId } = cash);
    ({ id: zeroId } = zero);
    ({ id: unknownId } = unknown);
    ({ id: bankId } = bank);
    const module = await Test.createTestingModule({
      controllers: [FinanceOpeningController],
      providers: [
        FinanceOpeningService,
        FinanceOpeningTransitionService,
        PaymentAccountingService,
        SaleRecognitionService,
        FinanceAccountsService,
        FinanceJournalService,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    journal = module.get(FinanceJournalService);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role') as keyof typeof authorities;
      const principal = authorities[role];
      if (principal) {
        (req as RequestWithAuth).auth = {
          ...principal,
          sessionId: randomUUID(),
          phone: '+000000000022',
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
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  it('applies read, approval role and correction permissions and reports the unconfigured period', async () => {
    await api().get(path).expect(401);
    await status(startDay).expect(200, { opening: null, period: 'UNCONFIGURED' });
    await api()
      .post(path + '/preview')
      .set('x-test-role', 'reader')
      .send(draft())
      .expect(403);
    await api()
      .post(path + '/preview')
      .set('x-test-role', 'delegated')
      .send(draft())
      .expect(403);
    await confirm(randomUUID(), 'delegated').expect(403);
    const input = {
      requestId: randomUUID(),
      rowId: `account:${cashId}`,
      amountToman: '0',
      reason: 'Opening correction',
      evidenceRef: 'reason-doc',
    };
    await adjust(input, 'reader').expect(403);
    await adjust(input).expect(409);
  });

  it('rejects invalid dates, unknown accounts, repeated sources, invalid values and undocumented amounts', async () => {
    const transition = (role: string, day = startDay) =>
      api().get(`${path}/transition?day=${day}`).set('x-test-role', role);
    await transition('reader').expect(403);
    await transition('delegated').expect(403);
    await transition('manager', '2026-02-29').expect(400);
    await transition('manager').expect(200, { advances: [], receipts: [] });
    await preview({ ...draft(), startDay: '2026-02-29' }).expect(400);
    await preview({ ...draft(), accounts: [{ accountId: randomUUID(), amountToman: '1' }] }).expect(
      400,
    );
    await preview({ ...draft(), accounts: [...draft().accounts, draft().accounts[0]] }).expect(400);
    await preview({ ...draft(), positions: [draft().positions[0], draft().positions[0]] }).expect(
      400,
    );
    await preview({ ...draft(), accounts: [{ accountId: cashId, amountToman: '0' }] }).expect(400);
    await preview({
      ...draft(),
      accounts: [
        { accountId: cashId, amountToman: '9223372036854775808', evidenceRef: 'statement' },
      ],
    }).expect(400);
    await preview({
      ...draft(),
      positions: [{ ...draft().positions[0], amountToman: '-1' }],
    }).expect(400);
    await preview({
      ...draft(),
      accounts: [{ accountId: cashId, amountToman: 10, evidenceRef: 'statement' }],
    }).expect(400);
  });

  it('preserves unknown, exact zero and precise verified amounts without posting at preview', async () => {
    const { body } = await preview().expect(201);
    expect(body.startAt).toBe('2026-12-19T20:30:00.000Z');
    expect(body.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: `account:${cashId}`, amountToman: '9007199254740993' }),
        expect.objectContaining({
          id: `account:${zeroId}`,
          amountToman: '0',
          evidenceRef: 'cash-count-2',
        }),
        expect.objectContaining({ id: `account:${unknownId}`, amountToman: null }),
        expect.objectContaining({ kind: 'SUPPLIER_PAYABLE', amountToman: null }),
        expect.objectContaining({
          kind: 'FUND_ASSET',
          amountToman: null,
          evidenceRef: 'valuation-pending',
        }),
      ]),
    );
    expect(await db.financeOpening.count()).toBe(0);
    expect(await db.financeJournalEvent.count()).toBe(0);
    await api()
      .post(path + '/confirm')
      .set('x-test-role', 'manager')
      .send({ token: body.token, confirmed: false })
      .expect(400);
    await api()
      .post(path + '/confirm')
      .set('x-test-role', 'manager')
      .send({ token: body.token })
      .expect(400);
    await confirm(body.token, 'other').expect(409);
    const newest = await preview().expect(201);
    await confirm(body.token).expect(409);
    await db.financeAccount.update({ where: { id: cashId }, data: { label: 'Cash A renamed' } });
    await confirm(newest.body.token).expect(409);
    winnerToken = (await preview().expect(201)).body.token;
  });

  it('rolls back the boundary and any first posting when a later posting fails', async () => {
    const original = journal.post.bind(journal);
    const spy = jest.spyOn(journal, 'post');
    spy.mockImplementationOnce(original).mockRejectedValueOnce(new Error('test posting failure'));
    try {
      await confirm(winnerToken).expect(500);
      expect(await db.financeOpening.count()).toBe(0);
      expect(await db.financeJournalEvent.count()).toBe(0);
      expect(await db.financeOpeningPreview.count()).toBe(1);
    } finally {
      spy.mockRestore();
    }
  });

  it('commits precisely one simultaneous confirmation and preserves balanced debit and credit sides', async () => {
    const other = await api()
      .post(path + '/preview')
      .set('x-test-role', 'other')
      .send({ ...draft(), startDay: '2026-12-21' })
      .expect(201);
    const [first, second] = await Promise.all([
      confirm(winnerToken),
      confirm(other.body.token, 'other'),
    ]);
    expect([first.status, second.status].sort()).toEqual([201, 409]);
    const winner = first.status === 201 ? first.body : second.body;
    expect(winner.startAt).toBe(
      winner.startDay === startDay ? '2026-12-19T20:30:00.000Z' : '2026-12-20T20:30:00.000Z',
    );
    expect(await db.financeOpening.count()).toBe(1);
    expect(await db.financeOpeningPreview.count()).toBe(0);
    const events = await db.financeJournalEvent.findMany({
      where: { sourceNamespace: 'finance.opening' },
      include: { postings: true },
    });
    expect(events).toHaveLength(4);
    const persisted = await db.$queryRaw<{ epoch: bigint }[]>`
      SELECT DISTINCT EXTRACT(EPOCH FROM "effectiveAt")::bigint AS epoch
      FROM "finance_journal_events" WHERE "sourceNamespace" = 'finance.opening'
    `;
    expect(persisted).toEqual([{ epoch: BigInt(Date.parse(winner.startAt) / 1000) }]);
    for (const event of events) {
      expect(event.postings).toHaveLength(2);
      expect(event.postings.map((line) => line.amountToman)).toEqual([
        event.totalToman,
        event.totalToman,
      ]);
      expect(new Set(event.postings.map((line) => line.side))).toEqual(
        new Set(['DEBIT', 'CREDIT']),
      );
    }
    const bank = events
      .flatMap(({ postings }) => postings)
      .find(({ accountRef }) => accountRef === `finance-account:${bankId}`);
    expect(bank).toMatchObject({ side: 'CREDIT', amountToman: 500n });
    const advance = events
      .flatMap(({ postings }) => postings)
      .find(({ accountRef }) => accountRef.startsWith('opening:customer_advance:'));
    expect(advance).toMatchObject({ side: 'CREDIT', amountToman: 4000n });
    const inventory = events
      .flatMap(({ postings }) => postings)
      .find(({ accountRef }) => accountRef.startsWith('opening:own_inventory:'));
    expect(inventory).toMatchObject({ side: 'DEBIT', amountToman: 6000n });

    await confirm(winnerToken).expect(409);
    await preview().expect(409);
    await api()
      .patch(path)
      .set('x-test-role', 'manager')
      .send({ startDay: '2026-12-22' })
      .expect(404);
    await expect(
      db.financeOpening.update({ where: { id: 1 }, data: { startDay: '2026-12-22' } }),
    ).rejects.toThrow(/append-only/);
    const histor = await status('2026-12-19').expect(200);
    expect(histor.body.period).toBe('HISTORICAL');
    const onDay = await status(winner.startDay).expect(200);
    expect(onDay.body.period).toBe('ACCOUNTING');
    expect(onDay.body.opening.startAt).toBe(winner.startAt);
    const later = await status('2026-12-23').expect(200);
    expect(later.body.period).toBe('ACCOUNTING');
  });

  it('completes an unknown amount as verified zero and preserves the immutable original and retry', async () => {
    const data = {
      requestId: randomUUID(),
      rowId: `account:${unknownId}`,
      amountToman: '0',
      evidenceRef: 'gateway-statement',
      reason: 'Confirmed beginning balance',
    };
    const [first, second] = await Promise.all([adjust(data), adjust(data)]);
    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(first.body).toEqual(second.body);
    expect(first.body).toMatchObject({ previousAmountToman: null, amountToman: '0' });
    await adjust({ ...data, amountToman: '1' }).expect(409);
    await expect(
      db.financeOpeningAdjustment.delete({ where: { id: data.requestId } }),
    ).rejects.toThrow(/append-only/);
    expect(await db.financeJournalEvent.count({ where: { sourceId: data.requestId } })).toBe(0);
    const { body } = await status().expect(200);
    expect(
      body.opening.rows.find(({ id }: { id: string }) => id === data.rowId).amountToman,
    ).toBeNull();
    expect(body.opening.adjustments).toHaveLength(1);
  });

  it('posts the delta against the latest known amount and safely splits a delta beyond one journal event', async () => {
    const data = {
      requestId: randomUUID(),
      rowId: `account:${bankId}`,
      amountToman: '9223372036854775807',
      evidenceRef: 'opening-audit',
      reason: 'Reconciled bank statement',
    };
    const response = await adjust(data).expect(201);
    expect(response.body.previousAmountToman).toBe('-500');
    const posted = await db.financeJournalEvent.findMany({
      where: { sourceNamespace: 'finance.opening-adjustment', sourceId: data.requestId },
      orderBy: { occurrence: 'asc' },
      include: { postings: true },
    });
    expect(posted.map(({ totalToman }) => totalToman)).toEqual([9223372036854775807n, 500n]);
    expect(
      posted.every(({ postings }) =>
        postings.some(
          (line) => line.accountRef === `finance-account:${bankId}` && line.side === 'DEBIT',
        ),
      ),
    ).toBe(true);
    await adjust(data).expect(201, response.body);
    const followup = await adjust({ ...data, requestId: randomUUID(), amountToman: '0' }).expect(
      201,
    );
    expect(followup.body.previousAmountToman).toBe(data.amountToman);
    const correction = await db.financeJournalEvent.findFirstOrThrow({
      where: { sourceId: followup.body.id },
      include: { postings: true },
    });
    expect(
      correction.postings.find((line) => line.accountRef === `finance-account:${bankId}`),
    ).toMatchObject({ side: 'CREDIT', amountToman: 9223372036854775807n });
  });
});
