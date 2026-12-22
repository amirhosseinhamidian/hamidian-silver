import { ConfigModule } from '@nestjs/config';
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
import { Prisma } from '../src/generated/prisma/client';
import { todayAccountingDay } from '../src/modules/finance/finance-movement';
import { accountingMonth } from '../src/modules/finance/period-accounting-calendar';
import { PeriodAccountingService } from '../src/modules/finance/period-accounting.service';
import { FinanceModule } from '../src/modules/finance/finance.module';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const path = '/api/v1/finance/funds';
const actorId = randomUUID();

describe('SOF-043 fund allocations and overview', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let closeDb: () => Promise<void>;
  const api = () => request(app.getHttpServer());
  const preview = (month: string) =>
    api()
      .get(path + '/allocations')
      .query({ month })
      .set('x-test-role', 'reader');

  const createFund = (
    name: string,
    allocationMode: 'PERCENT' | 'FIXED' | 'MANUAL',
    allocationValue?: string,
  ) =>
    db.financeFund.create({
      data: {
        id: randomUUID(),
        createdById: actorId,
        name,
        allocationMode,
        allocationValue,
        createdAt: new Date('2025-01-01T00:00:00Z'),
      },
    });
  const approve = (data: object) =>
    api()
      .post(path + '/allocations/approve')
      .set('x-test-role', 'manager')
      .send(data);
  const resetRule = (fundId: string, data: object) =>
    api()
      .post(path + '/' + fundId + '/allocation-rule')
      .set('x-test-role', 'manager')
      .send(data);
  async function snapshot(
    month: string,
    quality: 'KNOWN' | 'ESTIMATED' | 'INCOMPLETE',
    amountToman: string | null,
  ) {
    const { start, end } = accountingMonth(month);
    const { report } = await app.get(PeriodAccountingService).month(month);
    report.total.afterTax = { quality, amountToman };
    await db.financePeriod.create({
      data: {
        startDay: start,
        endDay: end,
        closedAt: new Date(),
        snapshot: report as unknown as Prisma.InputJsonValue,
      },
    });
  }

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ MEDIA_STORAGE_ROOT: '/private/tmp/hamidian-sof043-test-media' })],
        }),
        FinanceModule,
      ],
    })
      .overrideProvider(PrismaService)
      .useValue(db)
      .compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role');
      if (role)
        (req as RequestWithAuth).auth = {
          userId: actorId,
          sessionId: randomUUID(),
          phone: '+08000004101',
          roleCodes: role === 'manager' ? ['MANAGER'] : [],
          permissionCodes:
            role === 'manager'
              ? [
                  'finance.read',
                  'finance.approve',
                  'finance.accounts.select',
                  'finance.record',
                  'finance.correct',
                  'finance.documents.read',
                  'finance.documents.write',
                ]
              : role === 'approver'
                ? ['finance.read', 'finance.approve']
                : ['finance.read'],
        };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
  });

  afterAll(async () => {
    await app?.close();
    await closeDb?.();
  });

  it('previews a missing month without creating an allocation or a journal entry', async () => {
    const before = await db.financeJournalEvent.count();
    const { body } = await preview('2025-03-25').expect(200);
    expect(body).toMatchObject({ month: '2025-03-21', blockers: ['INCOMPLETE'] });
    expect(await db.financeJournalEvent.count()).toBe(before);
  });

  it('does not let a non-manager with finance.approve approve an allocation', async () => {
    await api()
      .post(path + '/allocations/approve')
      .set('x-test-role', 'approver')
      .send({
        id: randomUUID(),
        month: '2025-03-25',
        revision: 'a'.repeat(64),
        liquidityToman: '1000',
        evidence: 'Reviewed bank cash',
      })
      .expect(403);
  });
  it('blocks current and loss months, and distinguishes tax estimates from incomplete data', async () => {
    const today = todayAccountingDay();
    expect((await preview(today).expect(200)).body.blockers).toContain('MONTH_OPEN');
    await snapshot('2025-05-15', 'KNOWN', '-1000');
    expect((await preview('2025-05-15').expect(200)).body).toMatchObject({
      profit: { quality: 'KNOWN', amountToman: '-1000' },
      blockers: ['NO_PROFIT'],
    });
    await snapshot('2025-06-15', 'INCOMPLETE', '1000');
    expect((await preview('2025-06-15').expect(200)).body.blockers).toContain('INCOMPLETE');
  });

  it('caps the combined percentage and uses immutable monthly rules and a single balanced approval', async () => {
    const reserve = await createFund('Reserve', 'PERCENT', '20.5');
    const gallery = await createFund('Gallery', 'FIXED', '500');
    const excessive = await createFund('Excessive', 'PERCENT', '90');
    const rounded = await createFund('Below one toman', 'PERCENT', '0.01');
    const month = '2025-08-15';
    await snapshot(month, 'ESTIMATED', '9999');
    const blocked = (await preview(month).expect(200)).body;
    expect(blocked).toMatchObject({
      totalPercent: '110.51',
      blockers: expect.arrayContaining(['PERCENT_LIMIT', 'PROFIT_LIMIT']),
    });
    await api()
      .post(path + '/' + excessive.id + '/archive')
      .set('x-test-role', 'manager')
      .send({ reason: 'Retired' })
      .expect(201);
    await resetRule(gallery.id, {
      allocationMode: 'PERCENT',
      allocationValue: '30',
      reason: 'New rule',
    }).expect(201);
    const draft = (await preview(month).expect(200)).body;
    expect(draft).toMatchObject({
      totalPercent: '20.51',
      totalToman: '2549',
      profit: { quality: 'ESTIMATED', amountToman: '9999' },
      blockers: ['LIQUIDITY_UNKNOWN', 'LEDGER_UNAVAILABLE'],
    });
    expect(draft.lines).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ fundId: reserve.id, amountToman: '2049' }),
        expect.objectContaining({
          fundId: gallery.id,
          amountToman: '500',
          allocationMode: 'FIXED',
        }),
      ]),
    );
    const [{ startAt }] = await db.$queryRaw<
      { startAt: Date }[]
    >`SELECT (date '2025-07-01'::timestamp AT TIME ZONE 'Asia/Tehran') AS "startAt"`;
    await db.financeOpening.create({
      data: { id: 1, startDay: '2025-07-01', startAt, rows: [], actorId },
    });
    const input = {
      id: randomUUID(),
      month,
      revision: draft.revision,
      liquidityToman: '2548',
      evidence: 'Reviewed statement',
    };
    await approve(input).expect(409);
    await approve({ ...input, revision: '0'.repeat(64), liquidityToman: '2549' }).expect(409);
    const acceptedInput = { ...input, liquidityToman: '2549' };
    const before = await db.financeFundPosition.count();
    const competing = await Promise.all([
      approve(acceptedInput),
      approve({ ...acceptedInput, id: randomUUID() }),
    ]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    const winner = competing.find(({ status }) => status === 201)!.body;
    expect(winner.lines).toEqual(
      expect.arrayContaining([expect.objectContaining({ fundId: rounded.id, amountToman: '0' })]),
    );
    const replay = await approve({ ...acceptedInput, id: winner.id }).expect(201);
    expect(replay.body).toEqual(winner);
    await approve({ ...acceptedInput, id: winner.id, evidence: 'Different proof' }).expect(409);
    expect(await db.financeFundPosition.count()).toBe(before);
    expect(await db.financeFundAllocationApproval.count()).toBe(1);
    const journal = await db.financeJournalEvent.findUniqueOrThrow({
      where: { id: winner.journalId },
      include: { postings: true },
    });
    expect(journal.postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'allocation:unassigned-profit',
          amountToman: 2549n,
          side: 'CREDIT',
        }),
        expect.objectContaining({
          accountRef: 'allocation:fund:' + reserve.id,
          amountToman: 2049n,
          side: 'DEBIT',
        }),
        expect.objectContaining({
          accountRef: 'allocation:fund:' + gallery.id,
          amountToman: 500n,
          side: 'DEBIT',
        }),
      ]),
    );
    expect((await preview(month).expect(200)).body.approval).toEqual(winner);
    const today = todayAccountingDay();
    const history = await api()
      .get(path + '/history')
      .query({ from: today, to: today, kind: 'ALLOCATION', fundId: reserve.id })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(history.body).toMatchObject({
      total: 1,
      rows: [{ kind: 'ALLOCATION', fundId: reserve.id, amountToman: '2049' }],
    });
  });

  it('reconstructs transfers by day using only contemporaneous quotes and filters actual movements', async () => {
    const origin = await createFund('Quote proof', 'MANUAL');
    const destination = await createFund('Destination', 'MANUAL');
    const quote = (amountToman: bigint, observedAt: string, recordedAt = observedAt) => ({
      symbol: 'USD' as const,
      source: 'NERKHARA' as const,
      amountToman,
      observedAt: new Date(observedAt),
      recordedAt: new Date(recordedAt),
    });
    await db.marketRateSnapshot.createMany({
      data: [
        quote(100_000n, '2025-09-10T10:00:00Z'),
        quote(110_000n, '2025-09-11T10:00:00Z'),
        quote(999_000n, '2025-09-11T11:00:00Z', '2025-09-13T00:00:00Z'),
        quote(200_000n, new Date().toISOString()),
      ],
    });
    await api()
      .post(path + '/' + origin.id + '/movements')
      .set('x-test-role', 'manager')
      .send({
        id: randomUUID(),
        day: '2025-09-10',
        kind: 'DEPOSIT',
        asset: 'USD',
        quantity: '12',
        purchaseToman: '960000',
      })
      .expect(201);
    await api()
      .post(path + '/' + origin.id + '/movements')
      .set('x-test-role', 'manager')
      .send({
        id: randomUUID(),
        day: '2025-09-11',
        kind: 'TRANSFER',
        asset: 'USD',
        quantity: '2',
        targetFundId: destination.id,
      })
      .expect(201);
    const query = { from: '2025-09-10', to: '2025-09-12', fundId: origin.id };
    const { body } = await api()
      .get(path + '/overview')
      .query(query)
      .set('x-test-role', 'reader')
      .expect(200);
    expect(body).toMatchObject({
      current: { valueToman: '2000000', positions: [{ asset: 'USD', quantity: '10' }] },
      trend: [
        {
          day: '2025-09-10',
          valueToman: '1200000',
          positions: [{ quantity: '12', rate: { amountToman: '100000' } }],
        },
        {
          day: '2025-09-11',
          valueToman: '1100000',
          positions: [{ quantity: '10', rate: { amountToman: '110000' } }],
        },
        {
          day: '2025-09-12',
          valueToman: null,
          positions: [{ quantity: '10', rateStatus: 'STALE' }],
        },
      ],
    });
    const aggregate = await api()
      .get(path + '/overview')
      .query({ from: query.from, to: query.to })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(aggregate.body.trend[1]).toMatchObject({
      valueToman: '1320000',
      positions: [{ quantity: '12' }],
    });
    const filtered = await api()
      .get(path + '/history')
      .query({ ...query, fundId: destination.id, kind: 'TRANSFER' })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(filtered.body).toMatchObject({
      total: 1,
      rows: [{ day: '2025-09-11', movement: { targetFundId: destination.id, quantity: '2' } }],
    });
  });
});
