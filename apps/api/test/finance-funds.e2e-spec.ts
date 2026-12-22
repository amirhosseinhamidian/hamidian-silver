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
              ? ['finance.read', 'finance.approve', 'finance.accounts.select']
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
});
