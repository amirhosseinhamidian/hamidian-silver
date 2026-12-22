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
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { MarketRateProviders } from '../src/modules/finance/market-rates/market-rate-providers';
import { MarketRatesController } from '../src/modules/finance/market-rates/market-rates.controller';
import { MarketRatesService } from '../src/modules/finance/market-rates/market-rates.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const base = '/api/v1/finance/market-rates';
const actorId = randomUUID();
const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000);

describe('SOF-040 market rates', () => {
  let db: PrismaService;
  let service: MarketRatesService;
  let app: INestApplication<App>;
  let closeDb: () => Promise<void>;
  const originalPolling = process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING;
  const api = () => request(app.getHttpServer());

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    const module = await Test.createTestingModule({
      controllers: [MarketRatesController],
      providers: [
        MarketRatesService,
        MarketRateProviders,
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    service = module.get(MarketRatesService);
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role');
      if (role) {
        (req as RequestWithAuth).auth = {
          userId: actorId,
          phone: '+08000004000',
          sessionId: randomUUID(),
          roleCodes: [],
          permissionCodes:
            role === 'approver'
              ? ['finance.read', 'finance.approve']
              : role === 'reader'
                ? ['finance.read']
                : [],
        };
      }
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
    if (originalPolling === undefined) delete process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING;
    else process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING = originalPolling;
    await app?.close();
    await closeDb?.();
  });

  it('shares a scheduled poll across workers and reads without calling either provider', async () => {
    const time = at(1).toISOString();
    const items = [
      { id: 'usd', price: 100000.6, unit: 'IRT', stale: false, updated_utc: time.slice(0, -1) },
      { id: 'gold-18k', price: 100000, unit: 'IRR', stale: false, updated_utc: time },
      { id: 'gold-24k', price: 0, unit: 'IRT', stale: false, updated_utc: time },
      { id: 'silver-999', price: 9999, unit: 'IRT', stale: true, updated_utc: time },
      {
        id: 'coin-emami',
        price: 1000000,
        unit: 'IRT',
        stale: false,
        updated_utc: at(-60).toISOString(),
      },
    ];
    const fetch = jest.spyOn(globalThis, 'fetch').mockImplementation(async (url) =>
      String(url).includes('nerkhara')
        ? Response.json({ api: 'nerkhara/v1', items })
        : Response.json({
            ok: true,
            currency: 'IRT',
            updated_at: time,
            prices: { gram_990: 12345, gram_925: 6789 },
          }),
    );
    try {
      process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING = 'false';
      await service.refresh();
      expect(fetch).not.toHaveBeenCalled();
      process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING = 'true';
      const otherWorker = new MarketRatesService(db, new MarketRateProviders());
      await Promise.all([service.refresh(), otherWorker.refresh(), service.refresh()]);
      const current = (await api().get(base).set('x-test-role', 'reader').expect(200)).body;
      expect(current).toHaveLength(10);
      expect(current).toEqual(
        expect.arrayContaining([
          expect.objectContaining({
            symbol: 'USD',
            unit: 'DOLLAR',
            status: 'FRESH',
            snapshot: expect.objectContaining({
              amountToman: '100001',
              source: 'NERKHARA',
              observedAt: time,
            }),
          }),
          expect.objectContaining({
            symbol: 'SILVER_990',
            unit: 'GRAM',
            status: 'FRESH',
            snapshot: expect.objectContaining({ amountToman: '12345', source: 'GTA_SILVER' }),
          }),
          expect.objectContaining({ symbol: 'SILVER_925', status: 'FRESH' }),
          expect.objectContaining({ symbol: 'GOLD_18', status: 'UNAVAILABLE', snapshot: null }),
          expect.objectContaining({ symbol: 'GOLD_24', status: 'UNAVAILABLE', snapshot: null }),
          expect.objectContaining({ symbol: 'SILVER_999', status: 'UNAVAILABLE', snapshot: null }),
          expect.objectContaining({
            symbol: 'COIN_EMAMI',
            unit: 'COIN',
            status: 'UNAVAILABLE',
            snapshot: null,
          }),
        ]),
      );
      expect(fetch).toHaveBeenCalledTimes(2);

      await db.marketRateRefresh.update({ where: { id: 1 }, data: { attemptedAt: at(11) } });
      await service.refresh();
      expect(fetch).toHaveBeenCalledTimes(4);
      expect(await db.marketRateSnapshot.count()).toBe(3);

      await db.marketRateRefresh.update({ where: { id: 1 }, data: { attemptedAt: at(11) } });
      fetch.mockRejectedValueOnce(new Error('upstream unavailable'));
      await service.refresh();
      expect(await db.marketRateSnapshot.count()).toBe(3);
      expect(fetch).toHaveBeenCalledTimes(6);
    } finally {
      fetch.mockRestore();
    }
  });

  it('preserves source snapshots, enforces permissions and selects manual only as fallback', async () => {
    await api().get(base).expect(401);
    await api().get(base).set('x-test-role', 'operator').expect(403);
    await api()
      .get(base + '/history?symbol=OZ')
      .set('x-test-role', 'reader')
      .expect(400);

    await db.marketRateSnapshot.createMany({
      data: [
        { symbol: 'COIN_HALF', source: 'NERKHARA', amountToman: 31000n, observedAt: at(60) },
        { symbol: 'COIN_QUARTER', source: 'NERKHARA', amountToman: 20000n, observedAt: at(120) },
        {
          symbol: 'COIN_QUARTER',
          source: 'MANUAL',
          amountToman: 19000n,
          observedAt: at(1500),
          actorId,
          reason: 'Expired manual fixture',
        },
      ],
    });
    const input = {
      id: randomUUID(),
      symbol: 'COIN_HALF',
      amountToman: '32000',
      reason: 'Verified fixture quote',
    };
    const manual = (role: string, body = input) =>
      api()
        .post(base + '/manual')
        .set('x-test-role', role)
        .send(body);
    await manual('reader').expect(403);
    await manual('approver', { ...input, amountToman: '0' }).expect(400);
    const accepted = (await manual('approver').expect(201)).body;
    await manual('approver', { ...input, amountToman: '33000' }).expect(409);
    expect((await manual('approver').expect(201)).body).toEqual(accepted);
    expect(accepted).toMatchObject({ id: input.id, source: 'MANUAL', reason: input.reason });
    const latest = async () =>
      (await api().get(base).set('x-test-role', 'reader').expect(200)).body;
    expect(await latest()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ symbol: 'COIN_HALF', status: 'MANUAL', snapshot: accepted }),
        expect.objectContaining({
          symbol: 'COIN_QUARTER',
          status: 'STALE',
          snapshot: expect.objectContaining({ amountToman: '20000' }),
        }),
      ]),
    );
    await db.marketRateSnapshot.create({
      data: { symbol: 'COIN_HALF', source: 'NERKHARA', amountToman: 34000n, observedAt: at(1) },
    });
    expect(await latest()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          symbol: 'COIN_HALF',
          status: 'FRESH',
          snapshot: expect.objectContaining({ amountToman: '34000' }),
        }),
      ]),
    );
    const history = await api()
      .get(base + '/history?symbol=COIN_HALF')
      .set('x-test-role', 'reader')
      .expect(200);
    expect(history.body.map(({ amountToman }: { amountToman: string }) => amountToman)).toEqual([
      '32000',
      '34000',
      '31000',
    ]);
    await expect(db.marketRateSnapshot.delete({ where: { id: input.id } })).rejects.toThrow();
  });
});
