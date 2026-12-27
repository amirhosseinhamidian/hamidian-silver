import { jest } from '@jest/globals';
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
import { FinanceModule } from '../src/modules/finance/finance.module';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const path = '/api/v1/finance/funds';
const actorId = randomUUID();

describe('SOF-041 finance funds', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let closeDb: () => Promise<void>;
  const api = () => request(app.getHttpServer());
  const create = (data: object = {}, role = 'manager') =>
    api()
      .post(path)
      .set('x-test-role', role)
      .send({ id: randomUUID(), name: 'Emergency reserve', allocationMode: 'MANUAL', ...data });
  const read = (id: string) =>
    api()
      .get(path + '/' + id)
      .set('x-test-role', 'reader');
  const archive = (id: string, reason = 'Closed after settlement') =>
    api()
      .post(path + '/' + id + '/archive')
      .set('x-test-role', 'manager')
      .send({ reason });

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    const module = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [() => ({ MEDIA_STORAGE_ROOT: '/private/tmp/hamidian-sof041-test-media' })],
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

  it('creates distinct unfunded reserves without inventing a goal or posting to accounting', async () => {
    const before = await db.financeJournalEvent.count();
    const first = await create({ location: 'Vault' }).expect(201);
    const second = await create({ name: 'Gallery' }).expect(201);
    expect(second.body.id).not.toBe(first.body.id);
    expect(first.body).toMatchObject({
      name: 'Emergency reserve',
      location: 'Vault',
      goal: null,
      progressPercent: null,
      valueToman: '0',
      valueUsd: '0',
      costBasisToman: '0',
      positions: [],
      archivedAt: null,
    });
    const list = await api().get(path).set('x-test-role', 'reader').expect(200);
    expect(list.body.rows.map(({ id }: { id: string }) => id)).toEqual(
      expect.arrayContaining([first.body.id, second.body.id]),
    );
    expect(await db.financeJournalEvent.count()).toBe(before);
  });

  it('validates goal precision, allocation rules, and access to linked accounts', async () => {
    const bank = await db.financeAccount.create({
      data: { kind: 'CASH', cashKey: 'sof041-main', label: 'Cash fixture' },
    });
    await api().get(path).expect(401);
    await create({}, 'reader').expect(403);
    await create({ accountId: bank.id }, 'approver').expect(403);
    await create({ goalAsset: 'COIN_HALF', goalQuantity: '1.01' }).expect(400);
    await create({ goalAsset: 'USD', goalQuantity: '1.001' }).expect(400);
    await create({ goalDate: '2027-03-21' }).expect(400);
    await create({ goalAsset: 'USD', goalQuantity: '1', goalDate: '2027-02-30' }).expect(400);
    await create({ allocationMode: 'PERCENT', allocationValue: '100.01' }).expect(400);
    await create({ allocationMode: 'FIXED', allocationValue: '1.5' }).expect(400);
    await create({ allocationValue: '10' }).expect(400);
    const id = randomUUID();
    const input = {
      id,
      accountId: bank.id,
      goalAsset: 'SILVER_925',
      goalQuantity: '0.003251',
      goalDate: '2027-03-21',
      allocationMode: 'PERCENT',
      allocationValue: '12.50',
    };
    const created = await create(input).expect(201);
    expect(created.body).toMatchObject({
      id,
      accountId: bank.id,
      accountLabel: 'Cash fixture',
      goal: { asset: 'SILVER_925', quantity: '0.003251', date: '2027-03-21' },
      progressPercent: '0',
      allocationMode: 'PERCENT',
      allocationValue: '12.5',
    });
    await create(input).expect(201);
    await create({ ...input, name: 'Conflicting retry' }).expect(409);
    expect((await read(id).expect(200)).body.positions).toEqual([]);
  });

  it('serializes archive and position writes on the same fund', async () => {
    const id = (await create({ name: 'Concurrent reserve' }).expect(201)).body.id;
    const outcomes = await Promise.allSettled([
      archive(id),
      db.$executeRaw`
        INSERT INTO finance_fund_positions ("fundId", asset, quantity, "costBasisToman")
        VALUES (${id}::uuid, 'TOMAN', 500, 500)
      `,
    ]);
    const [archival, funding] = outcomes;
    expect(archival.status).toBe('fulfilled');
    if (archival.status !== 'fulfilled') return;
    const current = (await read(id).expect(200)).body;
    if (funding.status === 'fulfilled') {
      expect(archival.value.status).toBe(409);
      expect(current).toMatchObject({ valueToman: '500', archivedAt: null });
    } else {
      expect(archival.value.status).toBe(201);
      expect(current).toMatchObject({ valueToman: '0', archivedAt: expect.any(String) });
    }
  });

  it('shows native dollars with an unavailable toman valuation when the FX quote is stale', async () => {
    const id = (await create({ goalAsset: 'USD', goalQuantity: '5' }).expect(201)).body.id;
    await db.marketRateSnapshot.create({
      data: {
        symbol: 'USD',
        source: 'NERKHARA',
        amountToman: 90000n,
        observedAt: new Date(Date.now() - 3600000),
      },
    });
    await db.$executeRaw`
      INSERT INTO finance_fund_positions ("fundId", asset, quantity, "costBasisToman")
      VALUES (${id}::uuid, 'USD', 2.01, 180000)
    `;
    expect((await read(id).expect(200)).body).toMatchObject({
      valueToman: null,
      valueUsd: '2.01',
      progressPercent: '40.2',
      costBasisToman: '180000',
    });
  });

  it('uses exact position value, preserves unknown cost and refuses to archive assets still held', async () => {
    const fund = (await create({ goalAsset: 'SILVER_925', goalQuantity: '3.000001' }).expect(201))
      .body;
    const amountDate = new Date(Date.now() - 1000);
    await db.marketRateSnapshot.createMany({
      data: [
        { symbol: 'USD', source: 'NERKHARA', amountToman: 100000n, observedAt: amountDate },
        { symbol: 'SILVER_925', source: 'GTA_SILVER', amountToman: 30000n, observedAt: amountDate },
        {
          symbol: 'GOLD_18',
          source: 'NERKHARA',
          amountToman: 9000000n,
          observedAt: new Date(Date.now() - 3600000),
        },
      ],
    });
    const position = (asset: string, quantity: string, cost: number | null) => db.$executeRaw`
      INSERT INTO finance_fund_positions ("fundId", asset, quantity, "costBasisToman")
      VALUES (${fund.id}::uuid, ${asset}::"FundAsset", ${quantity}::numeric, ${cost}::bigint)
    `;
    await position('TOMAN', '101', 101);
    await position('USD', '2.01', 188000);
    await position('SILVER_925', '1.500001', null);
    const priced = (await read(fund.id).expect(200)).body;
    expect(priced).toMatchObject({
      valueToman: '246101',
      valueUsd: '2.46',
      costBasisToman: null,
      progressPercent: '50',
      positions: expect.arrayContaining([
        expect.objectContaining({
          asset: 'USD',
          quantity: '2.01',
          costBasisToman: '188000',
          marketValueToman: '201000',
        }),
      ]),
    });
    await position('GOLD_18', '0.001', 7000);
    const partial = (await read(fund.id).expect(200)).body;
    expect(partial).toMatchObject({ valueToman: null, valueUsd: null, progressPercent: '50' });
    expect(partial.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          asset: 'GOLD_18',
          marketValueToman: null,
          rateStatus: 'STALE',
          costBasisToman: '7000',
        }),
      ]),
    );
    await archive(fund.id).expect(409);

    await db.$executeRaw`UPDATE finance_fund_positions SET quantity = 0, "costBasisToman" = 0 WHERE "fundId" = ${fund.id}::uuid`;
    const archived = (await archive(fund.id).expect(201)).body;
    expect(archived).toMatchObject({
      id: fund.id,
      archivedAt: expect.any(String),
      archiveReason: 'Closed after settlement',
      allocationActive: false,
    });
    expect(archived.positions).toHaveLength(4);
    expect((await archive(fund.id).expect(201)).body.archivedAt).toBe(archived.archivedAt);
    await archive(fund.id, 'Different reason').expect(409);
    expect((await read(fund.id).expect(200)).body.archiveReason).toBe(archived.archiveReason);
    const active = await api().get(path).set('x-test-role', 'reader').expect(200);
    expect(active.body.rows.map(({ id }: { id: string }) => id)).not.toContain(fund.id);
    const history = await api()
      .get(path + '?status=archived')
      .set('x-test-role', 'reader')
      .expect(200);
    expect(history.body.rows.map(({ id }: { id: string }) => id)).toContain(fund.id);
  });
  it('records the actual conversion example, keeps fee outside operating profit and reverses once', async () => {
    const [{ startAt }] = await db.$queryRaw<
      { startAt: Date }[]
    >`SELECT ('2026-06-01'::date::timestamp AT TIME ZONE 'Asia/Tehran') AS "startAt"`;
    await db.financeOpening.create({
      data: { id: 1, startDay: '2026-06-01', startAt, actorId, rows: [] },
    });
    const id = (await create({ name: 'Conversion reserve' }).expect(201)).body.id;
    const route = path + '/' + id + '/movements';
    const body = {
      id: randomUUID(),
      day: '2026-06-02',
      kind: 'DEPOSIT',
      asset: 'TOMAN',
      quantity: '60000000',
    };
    const move = (data: object, role = 'manager') =>
      api().post(route).set('x-test-role', role).send(data);
    await move(body, 'reader').expect(403);
    const deposited = (await move(body).expect(201)).body;
    expect(deposited.journalId).toEqual(expect.any(String));
    await move(body).expect(201);
    await move({ ...body, quantity: '60000001' }).expect(409);
    const conversion = {
      ...body,
      id: randomUUID(),
      kind: 'CONVERT',
      quantity: '26000000',
      targetAsset: 'USD',
      targetQuantity: '200',
      feeAsset: 'TOMAN',
      feeQuantity: '100000',
    };
    await move({ ...conversion, feeQuantity: '34000001' }).expect(409);
    const exchanged = (await move(conversion).expect(201)).body;
    await move(conversion).expect(201);
    expect(exchanged).toMatchObject({
      transactionRate: '130000',
      sourceCostToman: '26000000',
      targetCostToman: '26000000',
      feeCostToman: '100000',
    });
    expect((await read(id).expect(200)).body.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ asset: 'USD', quantity: '200', costBasisToman: '26000000' }),
        expect.objectContaining({
          asset: 'TOMAN',
          quantity: '33900000',
          costBasisToman: '33900000',
        }),
      ]),
    );
    const ledger = await db.financeJournalEvent.findMany({
      where: { sourceId: conversion.id },
      include: { postings: true },
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]).toMatchObject({ kind: 'FUND_MOVEMENT', totalToman: 26100000n });
    expect(ledger[0].postings.every(({ accountRef }) => !accountRef.startsWith('expense:'))).toBe(
      true,
    );
    const reversal = { id: randomUUID(), day: '2026-06-03', reason: 'Correct entry' };
    const undo = (data: object) =>
      api()
        .post(route + '/' + conversion.id + '/reverse')
        .set('x-test-role', 'manager')
        .send(data);
    expect((await undo(reversal).expect(201)).body.reversalOfId).toBe(conversion.id);
    await undo(reversal).expect(201);
    await undo({ ...reversal, id: randomUUID() }).expect(409);
    expect((await read(id).expect(200)).body.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ asset: 'USD', quantity: '0' }),
        expect.objectContaining({ asset: 'TOMAN', quantity: '60000000' }),
      ]),
    );
  });

  it('transfers one partial lot under concurrent requests and respects bounds and history on both sides', async () => {
    const ids = await Promise.all(
      ['Origin', 'Receiving A', 'Receiving B'].map(
        async (name) => (await create({ name }).expect(201)).body.id as string,
      ),
    );
    const [from, a, b] = ids;
    const route = path + '/' + from + '/movements';
    const move = (data: object) => api().post(route).set('x-test-role', 'manager').send(data);
    const deposit = {
      id: randomUUID(),
      day: '2026-06-03',
      kind: 'DEPOSIT',
      asset: 'SILVER_990',
      quantity: '3.000001',
      purchaseToman: '10000',
    };
    await move(deposit).expect(201);
    const transfer = { day: deposit.day, kind: 'TRANSFER', asset: deposit.asset, quantity: '2' };
    await move({ ...transfer, id: randomUUID(), targetFundId: from }).expect(400);
    const result = await Promise.all(
      [a, b].map((targetFundId) => move({ ...transfer, id: randomUUID(), targetFundId })),
    );
    expect(result.map(({ status }) => status).sort()).toEqual([201, 409]);
    const winner = result.find(({ status }) => status === 201)!.body;
    expect(winner).toMatchObject({ sourceCostToman: '6666', targetCostToman: '6666' });
    expect((await read(from).expect(200)).body.positions[0]).toMatchObject({
      quantity: '1.000001',
      costBasisToman: '3334',
    });
    expect((await read(winner.targetFundId).expect(200)).body.positions[0]).toMatchObject({
      quantity: '2',
      costBasisToman: '6666',
    });
    await move({
      ...transfer,
      id: randomUUID(),
      kind: 'WITHDRAW',
      quantity: '1.000002',
      reason: 'Taken externally',
    }).expect(409);
    await move({ ...transfer, id: randomUUID(), kind: 'WITHDRAW', quantity: '0.25' }).expect(400);
    const withdrawal = (
      await move({
        ...transfer,
        id: randomUUID(),
        kind: 'WITHDRAW',
        quantity: '0.25',
        reason: 'Taken externally',
      }).expect(201)
    ).body;
    expect(withdrawal.sourceCostToman).toBe('833');
    expect((await read(from).expect(200)).body.positions[0]).toMatchObject({
      quantity: '0.750001',
      costBasisToman: '2501',
    });
    const history = await api()
      .get(path + '/' + winner.targetFundId + '/movements')
      .set('x-test-role', 'reader')
      .expect(200);
    expect(history.body.rows).toContainEqual(
      expect.objectContaining({ id: winner.id, kind: 'TRANSFER' }),
    );
  });

  it('rolls back invalid private evidence, preserves unknown basis and protects receipt access', async () => {
    const id = (await create({ name: 'Historical reserve' }).expect(201)).body.id;
    const url = path + '/' + id + '/movements';
    const input = {
      id: randomUUID(),
      day: '2026-05-31',
      kind: 'DEPOSIT',
      asset: 'GOLD_18',
      quantity: '0.150001',
    };
    const attach = (data: Buffer) => {
      const req = api().post(url).set('x-test-role', 'manager');
      for (const [key, value] of Object.entries(input)) req.field(key, value);
      return req.attach('files', data, { filename: 'fixture.jpg', contentType: 'image/jpeg' });
    };
    await attach(Buffer.from('invalid')).expect(400);
    expect((await read(id).expect(200)).body.positions).toEqual([]);
    const jpeg = Buffer.from([255, 216, 255, 224, 0, 1, 34, 255, 217]);
    const failingStore = jest
      .spyOn(app.get(FinanceDocumentsService), 'attachFundDocuments')
      .mockRejectedValueOnce(new Error('fixture attachment storage failure'));
    await attach(jpeg).expect(500);
    failingStore.mockRestore();
    expect((await read(id).expect(200)).body.positions).toEqual([]);
    const afterRollback = await api().get(url).set('x-test-role', 'reader').expect(200);
    expect(afterRollback.body.total).toBe(0);
    const recorded = (await attach(jpeg).expect(201)).body;
    await attach(jpeg).expect(201);
    expect(recorded).toMatchObject({ targetCostToman: null, journalId: null });
    expect((await read(id).expect(200)).body.positions[0]).toMatchObject({
      quantity: '0.150001',
      costBasisToman: null,
    });
    const docs = url + '/' + input.id + '/documents';
    await api().get(docs).set('x-test-role', 'reader').expect(403);
    const listed = await api().get(docs).set('x-test-role', 'manager').expect(200);
    expect(listed.body).toHaveLength(1);
    const download = await api()
      .get(docs + '/' + listed.body[0].id)
      .set('x-test-role', 'manager')
      .expect(200)
      .expect('Content-Type', 'application/octet-stream')
      .expect('Content-Disposition', /attachment;.*\.jpeg/);
    expect(download.body).toEqual(jpeg);
  });

  it('posts a confirmed paying account once and consumes a third asset for the conversion fee', async () => {
    const id = (await create({ name: 'Account and third fee asset' }).expect(201)).body.id;
    const account = await db.financeAccount.create({
      data: { kind: 'CASH', label: 'Witnessed payment source', cashKey: 'sof042-account' },
    });
    const move = (data: object) =>
      api()
        .post(path + '/' + id + '/movements')
        .set('x-test-role', 'manager')
        .send({
          id: randomUUID(),
          day: '2026-06-04',
          ...data,
        });
    const dollar = await move({
      kind: 'DEPOSIT',
      asset: 'USD',
      quantity: '12.50',
      usdRateToman: '123456.78',
      accountId: account.id,
    }).expect(201);
    expect(dollar.body.targetCostToman).toBe('1543210');
    const entries = await db.financeJournalPosting.findMany({
      where: { eventId: dollar.body.journalId },
    });
    expect(entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'finance-account:' + account.id,
          side: 'CREDIT',
          amountToman: 1543210n,
        }),
      ]),
    );
    await move({
      kind: 'DEPOSIT',
      asset: 'SILVER_990',
      quantity: '2',
      purchaseToman: '25000',
    }).expect(201);
    const converted = await move({
      kind: 'CONVERT',
      asset: 'USD',
      quantity: '10',
      targetAsset: 'TOMAN',
      targetQuantity: '1250000',
      feeAsset: 'SILVER_990',
      feeQuantity: '0.5',
    }).expect(201);
    expect(converted.body).toMatchObject({
      sourceCostToman: '1234568',
      targetCostToman: '1250000',
      feeCostToman: '6250',
    });
    const postings = await db.financeJournalPosting.findMany({
      where: { eventId: converted.body.journalId },
    });
    expect(postings).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          accountRef: 'fund:conversion-variance',
          side: 'CREDIT',
          amountToman: 15432n,
        }),
        expect.objectContaining({
          accountRef: 'fund:conversion-fee',
          side: 'DEBIT',
          amountToman: 6250n,
        }),
      ]),
    );
    expect((await read(id).expect(200)).body.positions).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ asset: 'SILVER_990', quantity: '1.5', costBasisToman: '18750' }),
      ]),
    );
  });

  it('SOF-047 reports only posted account legs, including internal toman and the dated reversal', async () => {
    const fund = (await create({ name: 'SOF-047 cash bridge' }).expect(201)).body;
    const fundingDay = '2026-06-08';
    const reversalDay = '2026-06-09';
    await db.financeOpening.upsert({
      where: { id: 1 },
      update: {},
      create: {
        id: 1,
        startDay: '2026-06-01',
        startAt: new Date('2026-05-31T20:30:00Z'),
        actorId,
        rows: [],
      },
    });
    const account = await db.financeAccount.create({
      data: { kind: 'CASH', label: 'SOF-047 cash flow fixture', cashKey: randomUUID() },
    });
    const route = path + '/' + fund.id + '/movements';
    const move = (body: object) =>
      api()
        .post(route)
        .set('x-test-role', 'manager')
        .send({ id: randomUUID(), day: fundingDay, ...body })
        .expect(201);
    const cashDeposit = (
      await move({
        kind: 'DEPOSIT',
        asset: 'TOMAN',
        quantity: '50000',
        accountId: account.id,
      })
    ).body;
    const metalDeposit = (
      await move({
        kind: 'DEPOSIT',
        asset: 'SILVER_925',
        quantity: '8',
        purchaseToman: '12000',
        accountId: account.id,
      })
    ).body;

    const reversal = { id: randomUUID(), day: reversalDay, reason: 'Correct recorded purchase' };
    const undo = () =>
      api()
        .post(route + '/' + metalDeposit.id + '/reverse')
        .set('x-test-role', 'manager')
        .send(reversal)
        .expect(201);
    await undo();
    await undo();
    const withdrawal = (
      await move({
        day: reversalDay,
        kind: 'WITHDRAW',
        asset: 'TOMAN',
        quantity: '20000',
        accountId: account.id,
        reason: 'Transfer to custody account',
      })
    ).body;
    await move({
      day: reversalDay,
      kind: 'DEPOSIT',
      asset: 'USD',
      quantity: '1',
      purchaseToman: '100000',
    });

    const list = (accountId?: string) =>
      api()
        .get('/api/v1/finance/cash-flow')
        .set('x-test-role', 'reader')
        .query({
          from: fundingDay,
          to: reversalDay,
          search: 'SOF-047 cash bridge',
          ...(accountId === undefined ? {} : { account: accountId }),
        })
        .expect(200);
    const { body: global } = await list();
    expect(global.total).toBe(4);
    expect(global.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          id: cashDeposit.id,
          source: 'FUND',
          direction: 'INTERNAL',
          outgoingToman: '0',
          incomingToman: '0',
        }),
        expect.objectContaining({
          id: withdrawal.id,
          source: 'FUND',
          direction: 'INTERNAL',
          outgoingToman: '0',
          incomingToman: '0',
        }),
        expect.objectContaining({
          id: metalDeposit.id,
          journalId: metalDeposit.journalId,
          direction: 'OUT',
          day: fundingDay,
          outgoingToman: '12000',
        }),
        expect.objectContaining({
          id: reversal.id,
          direction: 'IN',
          day: reversalDay,
          incomingToman: '12000',
        }),
      ]),
    );
    expect((await list('unassigned')).body.total).toBe(0);
    const { body: selected } = await list(account.id);
    expect(selected.total).toBe(4);
    expect(selected.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: cashDeposit.id, outgoingToman: '50000' }),
        expect.objectContaining({ id: withdrawal.id, incomingToman: '20000' }),
      ]),
    );
    expect(
      (
        await api()
          .get('/api/v1/finance/cash-flow/report')
          .set('x-test-role', 'reader')
          .query({ from: fundingDay, to: reversalDay, account: account.id })
          .expect(200)
      ).body,
    ).toEqual([
      expect.objectContaining({ day: fundingDay, outgoingToman: '62000', incomingToman: '0' }),
      expect.objectContaining({ day: reversalDay, outgoingToman: '0', incomingToman: '32000' }),
    ]);
  });
});
