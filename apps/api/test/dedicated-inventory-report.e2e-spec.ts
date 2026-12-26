import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import type { OrderChannel } from '../src/generated/prisma/enums';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import {
  FinanceJournalService,
  type PostFinanceJournalEvent,
} from '../src/modules/finance/finance-journal.service';
import { MarketRateProviders } from '../src/modules/finance/market-rates/market-rate-providers';
import { MarketRatesService } from '../src/modules/finance/market-rates/market-rates.service';
import { DedicatedInventoryController } from '../src/modules/inventory/dedicated-inventory.controller';
import { DedicatedInventoryReportController } from '../src/modules/inventory/dedicated-inventory-report.controller';
import { DedicatedInventoryReportService } from '../src/modules/inventory/dedicated-inventory-report.service';
import { DedicatedInventoryService } from '../src/modules/inventory/dedicated-inventory.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const endpoint = '/api/v1/inventory/dedicated';
const january = { from: '2026-01-01', to: '2026-01-31' };
const deliveredAt = new Date('2026-01-01T20:29:59.999Z');
const journal = new FinanceJournalService();

describe('SOF-046 dedicated inventory overview', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let closeDb: () => Promise<void>;
  let actorId: string;
  let warehouseId: string;
  let variantId: string;
  let externalVariantId: string;
  let lotId: string;
  let categoryId: string;

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+08000004601' } })).id;
    const warehouse = await db.warehouse.create({ data: { code: 'SOF046', name: 'Gallery' } });
    warehouseId = warehouse.id;
    const category = await db.category.create({
      data: { name: 'Bracelets QA', slug: 'sof046-bracelets-qa' },
    });
    categoryId = category.id;
    const product = await db.product.create({
      data: {
        slug: 'sof046-bracelet',
        name: 'Silver bracelet QA',
        kind: 'JEWELRY',
        status: 'ACTIVE',
        primaryCategoryId: categoryId,
        variants: { create: { sku: 'SOF046-SILVER' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    const external = await db.productVariant.create({
      data: { productId: product.id, sku: 'SOF046-OUTSIDE' },
    });
    externalVariantId = external.id;
    const test = await Test.createTestingModule({
      controllers: [DedicatedInventoryController, DedicatedInventoryReportController],
      providers: [
        DedicatedInventoryService,
        DedicatedInventoryReportService,
        PublicMediaUrlService,
        MarketRatesService,
        { provide: MarketRateProviders, useValue: {} },
        { provide: ConfigService, useValue: new ConfigService() },
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = test.createNestApplication();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.get('x-role');
      req.auth = {
        userId: actorId,
        phone: '+08000004601',
        sessionId: actorId,
        roleCodes: [],
        permissionCodes:
          role === 'finance'
            ? ['finance.read', 'inventory.read']
            : role === 'finance-only'
              ? ['finance.read']
              : role === 'writer'
                ? ['inventory.read', 'inventory.write']
                : ['inventory.read'],
      };
      next();
    });
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalGuards(new PermissionsGuard(new Reflector()));
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();

    const available = await receive({
      quantity: 3,
      weightGrams: '10.123',
      purchaseCostToman: '900',
    });
    lotId = available.body.after.id;
    await receive({ quantity: 2, weightGrams: '4.001', disposition: 'HELD' });
    const main = await db.inventory.findUniqueOrThrow({
      where: {
        warehouseId_variantId: { warehouseId, variantId },
      },
    });
    await db.inventory.update({ where: { id: main.id }, data: { onHand: 20, reserved: 3 } });
    const other = await db.warehouse.create({
      data: { code: 'SOF046-CLOSED', name: 'Closed', isActive: false },
    });
    await db.inventoryDedicatedLot.create({
      data: {
        id: randomUUID(),
        quantity: 1,
        weightGrams: '5.876',
        purityPermille: 925,
        purchaseCostToman: 10n,
        disposition: 'AVAILABLE',
        inventory: { create: { warehouseId: other.id, variantId } },
      },
    });
    const order = await db.order.create({
      data: {
        orderNumber: 'SOF046-RESERVED',
        userId: actorId,
        warehouseId,
        grandTotalToman: 1000,
        merchandiseTotalToman: 1000,
        reservationExpiresAt: new Date(Date.now() + 60000),
        items: {
          create: {
            variantId,
            quantity: 1,
            productNameSnapshot: 'Bracelet',
            skuSnapshot: 'SOF046-SILVER',
            unitSalePriceToman: 1000,
            lineTotalToman: 1000,
            stockSource: 'DEDICATED',
            dedicatedStockRevision: 1,
          },
        },
      },
      include: { items: true },
    });
    await db.$transaction([
      db.inventoryDedicatedLot.update({ where: { id: lotId }, data: { reserved: 1 } }),
      db.orderDedicatedStockAllocation.create({
        data: {
          id: randomUUID(),
          orderItemId: order.items[0].id,
          lotId,
          revision: 1,
          quantity: 1,
          weightGrams: '3.375',
          costToman: 300n,
          state: 'RESERVED',
        },
      }),
    ]);
  });

  afterAll(async () => {
    await app?.close();
    await closeDb?.();
  });

  function receive(overrides: object) {
    return request(app.getHttpServer())
      .post(endpoint + '/movements')
      .set('x-role', 'writer')
      .send({
        id: randomUUID(),
        warehouseId,
        variantId,
        operation: 'RECEIPT',
        disposition: 'AVAILABLE',
        purityPermille: 925,
        reason: 'Opening count fixture',
        ...overrides,
      })
      .expect(201);
  }

  it('distinguishes physical, sellable, reserved and held measurements, omitting unknown basis and stale rates', async () => {
    await db.marketRateSnapshot.create({
      data: {
        id: randomUUID(),
        symbol: 'SILVER_925',
        source: 'MANUAL',
        actorId,
        reason: 'Recorded QA rate',
        amountToman: 99000n,
        observedAt: new Date('2020-01-01'),
      },
    });
    const { body } = await request(app.getHttpServer())
      .get(endpoint + '/summary')
      .expect(200);
    expect(body).toMatchObject({
      quantity: '6',
      reservedQuantity: '1',
      heldQuantity: '2',
      sellableQuantity: '2',
      weightGrams: '20',
      sellableWeightGrams: '6.748',
      goalWeightGrams: '20',
      purchaseCostToman: null,
      marketValueToman: null,
      marketRates: [{ symbol: 'SILVER_925', status: 'STALE' }],
      goal: { grams: null, version: 0 },
    });
    const byStatus = (stockStatus: string, category = categoryId) =>
      request(app.getHttpServer())
        .get(endpoint)
        .query({ warehouseId, stockStatus, categoryId: category })
        .expect(200);
    for (const stockStatus of ['AVAILABLE', 'HELD', 'RESERVED']) {
      const { body: list } = await byStatus(stockStatus);
      expect(list.total).toBe(1);
      expect(list.rows[0]).toMatchObject({
        dedicatedReservedQuantity: '1',
        existingReserved: 3,
        availableQuantity: '2',
        heldQuantity: '2',
      });
    }
    expect((await byStatus('AVAILABLE', randomUUID())).body.total).toBe(0);
  });

  it('validates goal permissions and prevents concurrent writers from overwriting one another', async () => {
    const patch = (role: string, grams: unknown, expectedVersion = 0) =>
      request(app.getHttpServer())
        .patch(endpoint + '/goal')
        .set('x-role', role)
        .send({ grams, expectedVersion });
    await patch('reader', '2000').expect(403);
    for (const input of ['0.000', '0', '-1', '1.0001', '1000000000000', 2, undefined]) {
      await patch('writer', input).expect(400);
    }
    const race = await Promise.all([patch('writer', '25.125'), patch('writer', '30')]);
    expect(race.map(({ status }) => status).sort()).toEqual([200, 409]);
    const goal = race.find(({ status }) => status === 200)!.body;
    const summary = await request(app.getHttpServer())
      .get(endpoint + '/summary')
      .expect(200);
    expect(summary.body.goal).toEqual({ grams: goal.grams, version: 1 });
    expect(summary.body.goalWeightGrams).toBe('20');
    const clear = await patch('writer', null, 1).expect(200);
    expect(clear.body).toEqual({ grams: null, version: 2 });
  });

  it('filters dedicated journaled movements by civil dates, operation and warehouse', async () => {
    const receipts = await db.inventoryMovement.findMany({
      where: { dedicatedLotId: { not: null } },
    });
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.inventoryMovement.createMany({
        data: receipts.map(({ id: _id, dedicatedSnapshot, ...row }, index) => ({
          ...row,
          id: randomUUID(),
          referenceId: randomUUID(),
          dedicatedSnapshot: dedicatedSnapshot!,
          createdAt: index === 0 ? deliveredAt : new Date('2026-01-01T20:30:00Z'),
        })),
      });
    });
    const params = { from: '2026-01-01', to: '2026-01-01', operation: 'RECEIPT', warehouseId };
    const { body } = await request(app.getHttpServer())
      .get(endpoint + '/activity')
      .query(params)
      .expect(200);
    expect(body).toMatchObject({
      total: 1,
      rows: [
        {
          sku: 'SOF046-SILVER',
          warehouseName: 'Gallery',
          operation: 'RECEIPT',
          recordedAt: deliveredAt.toISOString(),
          before: null,
          reason: 'Opening count fixture',
        },
      ],
    });
    for (const filter of [{ operation: 'RETURN' }, { warehouseId: randomUUID() }]) {
      const empty = await request(app.getHttpServer())
        .get(endpoint + '/activity')
        .query({ ...params, ...filter })
        .expect(200);
      expect(empty.body.total).toBe(0);
    }
    await request(app.getHttpServer())
      .get(endpoint + '/activity')
      .query({ from: '2026-02-31', to: '2026-02-31' })
      .expect(400);
  });

  async function post(
    orderId: string,
    namespace: string,
    kind: PostFinanceJournalEvent['kind'],
    amountToman: bigint,
    debit: string,
    credit: string,
    sourceId = orderId,
    effectiveAt = deliveredAt,
  ) {
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      return journal.post(tx, {
        sourceNamespace: 'order.' + namespace,
        sourceId,
        kind,
        effectiveAt,
        orderId,
        postings: [
          { accountRef: debit, side: 'DEBIT', amountToman },
          { accountRef: credit, side: 'CREDIT', amountToman },
        ],
      });
    });
  }

  async function sale(channel: OrderChannel, costToman: bigint | null, mixed = false) {
    const order = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      return tx.order.create({
        data: {
          channel,
          orderNumber: 'SOF046-' + channel,
          ...(channel === 'WEBSITE'
            ? {}
            : {
                socialRequestId: randomUUID(),
                socialRequestHash: 'a'.repeat(64),
                socialCustomerName: 'QA customer',
                shippingPricingModeSnapshot: 'COLLECT' as const,
              }),
          userId: actorId,
          warehouseId,
          deliveredAt,
          status: 'DELIVERED',
          createdAt: deliveredAt,
          paidAt: deliveredAt,
          grandTotalToman: mixed ? 2800 : 2200,
          merchandiseTotalToman: mixed ? 3000 : 2000,
          platingTotalToman: 200,
          discountTotalToman: mixed ? 400 : 0,
          reservationExpiresAt: deliveredAt,
          ...(mixed && {
            purchaseRewardBasis: {
              items: [
                { variantId, platingType: null, directDiscountToman: 300 },
                { variantId: externalVariantId, platingType: null, directDiscountToman: 100 },
              ],
            },
          }),
          items: {
            create: [
              {
                variantId,
                quantity: 2,
                productNameSnapshot: 'Bracelet',
                skuSnapshot: 'SOF046-SILVER',
                unitSalePriceToman: 1000,
                unitPlatingPriceToman: 100,
                lineTotalToman: 2200,
                stockSource: 'DEDICATED',
                dedicatedStockRevision: 2,
              },
              ...(mixed
                ? [
                    {
                      variantId: externalVariantId,
                      quantity: 1,
                      productNameSnapshot: 'External',
                      skuSnapshot: 'SOF046-OUTSIDE',
                      unitSalePriceToman: 1000,
                      lineTotalToman: 1000,
                    },
                  ]
                : []),
            ],
          },
        },
        include: { items: true },
      });
    });
    const item = order.items.find(({ stockSource }) => stockSource === 'DEDICATED')!;
    await db.orderDedicatedStockAllocation.createMany({
      data: [
        {
          id: randomUUID(),
          orderItemId: item.id,
          lotId,
          quantity: 2,
          revision: 2,
          state: 'SOLD',
          weightGrams: '5.137',
          costToman,
        },
        {
          id: randomUUID(),
          orderItemId: item.id,
          lotId,
          quantity: 1,
          revision: 1,
          state: 'RELEASED',
          weightGrams: '5',
          costToman: 1000n,
        },
      ],
    });
    await post(
      order.id,
      'delivery',
      'SALE_RECOGNITION',
      mixed ? 2800n : 2200n,
      'liability:customer-advances',
      'revenue:sales',
    );
    if (costToman) {
      await post(
        order.id,
        'dedicated-cost',
        'COST_OF_SALES',
        costToman,
        'cost:dedicated-inventory',
        'asset:dedicated-inventory',
      );
    }
    return { order, item };
  }

  it('uses the journal and frozen discount shares across all channels and isolates performance from new rates', async () => {
    await sale('WEBSITE', 400n, true);
    const instagram = await sale('INSTAGRAM', 500n);
    await sale('TELEGRAM', 300n);
    await sale('WHATSAPP', null);
    await sale('BALE', 0n);
    const effectiveAt = new Date('2026-01-05T05:30:00Z');
    const receipt = await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      return tx.orderReturn.create({
        data: {
          id: randomUUID(),
          orderId: instagram.order.id,
          status: 'RECEIVED',
          receivedAt: effectiveAt,
          createdAt: effectiveAt,
          items: {
            create: {
              id: randomUUID(),
              orderItemId: instagram.item.id,
              quantity: 1,
              disposition: 'RESTOCK',
            },
          },
        },
        include: { items: true },
      });
    });
    await post(
      instagram.order.id,
      'return',
      'SALE_ADJUSTMENT',
      1100n,
      'revenue:sales',
      'liability:customer-refunds',
      receipt.id,
      effectiveAt,
    );
    await post(
      instagram.order.id,
      'dedicated-restock',
      'COST_OF_SALES',
      250n,
      'asset:dedicated-inventory',
      'cost:dedicated-inventory',
      receipt.items[0].id,
      effectiveAt,
    );

    const performance = (
      params: typeof january & { channel?: OrderChannel } = january,
      role = 'finance',
    ) =>
      request(app.getHttpServer())
        .get(endpoint + '/performance')
        .set('x-role', role)
        .query(params);
    await performance(january, 'reader').expect(403);
    await performance(january, 'finance-only').expect(403);
    const { body } = await performance().expect(200);
    expect(body.rows).toHaveLength(5);
    expect(body.rows).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          channel: 'WEBSITE',
          soldQuantity: '2',
          soldWeightGrams: '5.137',
          netSalesToman: '1900',
          costOfSalesToman: '400',
          grossProfitToman: '1500',
        }),
        expect.objectContaining({
          channel: 'INSTAGRAM',
          returnedQuantity: '1',
          netSalesToman: '1100',
          costOfSalesToman: '250',
          grossProfitToman: '850',
        }),
        expect.objectContaining({ channel: 'TELEGRAM', grossProfitToman: '1900' }),
        expect.objectContaining({
          channel: 'WHATSAPP',
          costOfSalesToman: null,
          grossProfitToman: null,
        }),
        expect.objectContaining({
          channel: 'BALE',
          costOfSalesToman: '0',
          grossProfitToman: '2200',
        }),
      ]),
    );
    expect((await performance({ ...january, channel: 'BALE' }).expect(200)).body.rows).toEqual(
      body.rows.filter(({ channel }: { channel: string }) => channel === 'BALE'),
    );
    const later = await performance({ from: '2026-01-05', to: '2026-01-05' }).expect(200);
    expect(later.body.rows).toContainEqual(
      expect.objectContaining({
        channel: 'INSTAGRAM',
        soldQuantity: '0',
        returnedQuantity: '1',
        netSalesToman: '-1100',
        costOfSalesToman: '-250',
        grossProfitToman: '-850',
      }),
    );
    await db.$transaction(async (tx) => {
      await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      await tx.marketRateSnapshot.create({
        data: {
          id: randomUUID(),
          symbol: 'SILVER_925',
          source: 'MANUAL',
          actorId,
          reason: 'Recorded QA rate',
          amountToman: 420000n,
          observedAt: new Date(),
        },
      });
    });
    expect(
      (
        await request(app.getHttpServer())
          .get(endpoint + '/summary')
          .expect(200)
      ).body,
    ).toMatchObject({ marketValueToman: '8400000', marketRates: [{ status: 'MANUAL' }] });
    expect((await performance().expect(200)).body).toEqual(body);
  });
});
