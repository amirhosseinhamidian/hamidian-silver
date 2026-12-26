import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { ConfigService } from '@nestjs/config';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { DedicatedInventoryController } from '../src/modules/inventory/dedicated-inventory.controller';
import { DedicatedInventoryService } from '../src/modules/inventory/dedicated-inventory.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const path = '/api/v1/inventory/dedicated';

describe('SOF-044 dedicated inventory', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let closeDb: () => Promise<void>;
  let variantId: string;
  let productId: string;
  let warehouseId: string;
  let actorId: string;

  beforeAll(async () => {
    ({ db, close: closeDb } = await createIsolatedTestDatabase());
    actorId = (await db.user.create({ data: { phone: '+08000004401' } })).id;
    warehouseId = (
      await db.warehouse.create({ data: { code: 'SOF044', name: 'Main', isDefault: true } })
    ).id;
    const product = await db.product.create({
      data: {
        slug: 'sof044-fixture',
        name: 'Silver bracelet',
        kind: 'JEWELRY',
        status: 'ACTIVE',
        variants: { create: { sku: 'SOF044-FIXTURE', weightGrams: '20.75' } },
      },
      include: { variants: true },
    });
    productId = product.id;
    variantId = product.variants[0].id;
    await db.inventory.create({ data: { variantId, warehouseId, onHand: 7, reserved: 2 } });
    const test = await Test.createTestingModule({
      controllers: [DedicatedInventoryController],
      providers: [
        DedicatedInventoryService,
        PublicMediaUrlService,
        { provide: ConfigService, useValue: new ConfigService() },
        { provide: PrismaService, useValue: db },
      ],
    }).compile();
    app = test.createNestApplication();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.get('x-test-role');
      req.auth = {
        userId: actorId,
        phone: '+08000004401',
        sessionId: actorId,
        roleCodes: [],
        permissionCodes:
          role === 'writer'
            ? ['inventory.read', 'inventory.write']
            : role === 'reader'
              ? ['inventory.read']
              : ['catalog.write'],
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
  });

  afterAll(async () => {
    await app?.close();
    await closeDb?.();
  });

  it('reads the same existing variant from the full catalog and the product context', async () => {
    const api = request(app.getHttpServer());
    const byProduct = await api
      .get(path)
      .query({ warehouseId, productId })
      .set('x-test-role', 'reader')
      .expect(200);
    const byCatalog = await api
      .get(path)
      .query({ warehouseId, q: 'SOF044-FIXTURE' })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(byCatalog.body.rows).toEqual(byProduct.body.rows);
    expect(byCatalog.body.rows).toMatchObject([
      { variantId, productId, existingOnHand: 7, quantity: '0' },
    ]);
  });

  it('prohibits stock entry from a catalog-only or read-only session', async () => {
    for (const role of ['catalog', 'reader']) {
      await request(app.getHttpServer())
        .post(path + '/movements')
        .set('x-test-role', role)
        .send({
          id: randomUUID(),
          warehouseId,
          variantId,
          operation: 'RECEIPT',
          quantity: 2,
          weightGrams: '18.125',
          disposition: 'HELD',
          reason: 'Physical count',
        })
        .expect(403);
    }
  });
  it('keeps held stock, actual weight, cost quality and the ledger distinct from existing availability', async () => {
    const api = request(app.getHttpServer());
    const before = await db.financeJournalEvent.count();
    const catalog = new CatalogService(db, new PublicMediaUrlService(new ConfigService()));
    const beforeOffer = await catalog.getPublicProduct('sof044-fixture', true);
    const lotInput = {
      id: randomUUID(),
      warehouseId,
      variantId,
      operation: 'RECEIPT',
      quantity: 2,
      weightGrams: '18.125',
      purityPermille: 925,
      disposition: 'HELD',
      reason: 'Measured delivery',
    };
    const record = (input: object) =>
      api
        .post(path + '/movements')
        .set('x-test-role', 'writer')
        .send(input);
    const matching = await Promise.all([record(lotInput), record(lotInput)]);
    expect(matching.map(({ status }) => status)).toEqual([201, 201]);
    const lot = matching[0].body.after;
    expect(matching[1].body).toEqual(matching[0].body);
    expect(lot).toMatchObject({
      quantity: 2,
      weightGrams: '18.125',
      purityPermille: 925,
      purchaseCostToman: null,
      disposition: 'HELD',
      version: 1,
    });
    await record({ ...lotInput, reason: 'Changed' }).expect(409);
    await record({
      ...lotInput,
      id: randomUUID(),
      quantity: 1,
      weightGrams: '9.25',
      purchaseCostToman: '650000',
      disposition: 'AVAILABLE',
    }).expect(201);
    const listing = (search: object) =>
      api
        .get(path)
        .query({ warehouseId, ...search })
        .set('x-test-role', 'reader')
        .expect(200);
    const [productRows, catalogRows] = await Promise.all([
      listing({ productId }),
      listing({ scope: 'registered' }),
    ]);
    expect(productRows.body.rows).toEqual(catalogRows.body.rows);
    expect(productRows.body.rows).toMatchObject([
      {
        variantId,
        quantity: '3',
        heldQuantity: '2',
        availableQuantity: '1',
        weightGrams: '27.375',
        purchaseCostToman: null,
        existingOnHand: 7,
        existingReserved: 2,
        preference: 'SUPPLIER',
      },
    ]);
    const update = {
      ...lotInput,
      id: randomUUID(),
      operation: 'COUNT',
      lotId: lot.id,
      expectedVersion: lot.version,
      quantity: 1,
      weightGrams: '9.125',
      reason: 'Physical recount',
    };
    const competing = await Promise.all([
      record(update),
      record({ ...update, id: randomUUID(), operation: 'CORRECTION' }),
    ]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    expect((await listing({ productId })).body.rows).toMatchObject([
      { quantity: '2', weightGrams: '18.375' },
    ]);
    const { body } = await api
      .get(path + '/lots/' + lot.id + '/movements')
      .query({ warehouseId })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(body).toMatchObject({
      total: 2,
      rows: [
        {
          actorId,
          before: { quantity: 2 },
          after: { quantity: 1, purchaseCostToman: null, version: 2 },
        },
        { operation: 'RECEIPT', before: null, after: { quantity: 2, weightGrams: '18.125' } },
      ],
    });
    expect(await db.financeJournalEvent.count()).toBe(before);
    expect(await db.product.count({ where: { id: productId } })).toBe(1);
    expect(await db.inventory.count({ where: { warehouseId, variantId } })).toBe(1);
    expect(await db.inventoryMovement.count({ where: { dedicatedLotId: lot.id } })).toBe(2);
    await expect(
      db.inventoryMovement.update({
        where: { id: matching[0].body.id },
        data: { reason: 'Overwrite movement' },
      }),
    ).rejects.toThrow();
    expect(await catalog.getPublicProduct('sof044-fixture', true)).toEqual(beforeOffer);
  });

  it('rejects inconsistent input and records an independently configurable per-variant preference', async () => {
    const api = request(app.getHttpServer());
    const input = {
      id: randomUUID(),
      warehouseId,
      variantId,
      operation: 'RECEIPT',
      quantity: 1,
      weightGrams: '9.000',
      purityPermille: 925,
      disposition: 'AVAILABLE',
      reason: 'Counted',
    };
    for (const change of [
      { weightGrams: '0' },
      { weightGrams: '0.0009' },
      { quantity: '' },
      { purityPermille: 1001 },
      { lotId: randomUUID() },
      { reason: '   ' },
    ]) {
      await api
        .post(path + '/movements')
        .set('x-test-role', 'writer')
        .send({ ...input, ...change })
        .expect(400);
    }
    await api
      .post(path + '/movements')
      .set('x-test-role', 'writer')
      .send({
        ...input,
        operation: 'CORRECTION',
        lotId: randomUUID(),
        expectedVersion: 1,
      })
      .expect(404);
    const { updatedAt } = await db.productVariant.findUniqueOrThrow({ where: { id: variantId } });
    const preference = path + '/variants/' + variantId + '/preference';
    const data = { preference: 'DEDICATED', expectedPreference: 'SUPPLIER' };
    await api.patch(preference).set('x-test-role', 'reader').send(data).expect(403);
    await api
      .patch(preference)
      .set('x-test-role', 'writer')
      .send(data)
      .expect(200, { preference: 'DEDICATED' });
    await api
      .patch(preference)
      .set('x-test-role', 'writer')
      .send(data)
      .expect(200, { preference: 'DEDICATED' });
    const { body } = await api
      .get(path)
      .query({ warehouseId, productId })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(body.rows).toMatchObject([{ preference: 'DEDICATED' }]);
    expect(
      (await db.productVariant.findUniqueOrThrow({ where: { id: variantId } })).updatedAt,
    ).toEqual(updatedAt);
  });

  it('uses separate inventory identities for the same variant in different warehouses', async () => {
    const api = request(app.getHttpServer());
    const other = await db.warehouse.create({ data: { code: 'SOF044-OTHER', name: 'Alternate' } });
    const added = await api
      .post(path + '/movements')
      .set('x-test-role', 'writer')
      .send({
        id: randomUUID(),
        warehouseId: other.id,
        variantId,
        operation: 'RECEIPT',
        quantity: 4,
        weightGrams: '10',
        purchaseCostToman: '0',
        disposition: 'AVAILABLE',
        reason: 'Initial measurement',
      })
      .expect(201);
    const lotId = added.body.after.id;
    await api
      .get(path + '/lots/' + lotId + '/movements')
      .query({ warehouseId })
      .set('x-test-role', 'reader')
      .expect(404);
    const { body } = await api
      .get(path)
      .query({ warehouseId: other.id, productId })
      .set('x-test-role', 'reader')
      .expect(200);
    expect(body.rows).toMatchObject([
      { quantity: '4', weightGrams: '10', purchaseCostToman: '0', existingOnHand: 0 },
    ]);
    await api
      .post(path + '/movements')
      .set('x-test-role', 'writer')
      .send({
        id: randomUUID(),
        warehouseId: other.id,
        variantId,
        operation: 'COUNT',
        lotId,
        expectedVersion: 1,
        quantity: 0,
        weightGrams: '0',
        disposition: 'HELD',
        reason: 'No units remain',
      })
      .expect(201);
    expect(
      (await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: lotId } })).quantity,
    ).toBe(0);
  });
  it('prevents identity changes while a variant has dedicated stock without legacy stock', async () => {
    const api = request(app.getHttpServer());
    const independent = await db.productVariant.create({
      data: { productId, sku: 'SOF044-DEDICATED-ONLY' },
    });
    await api
      .post(path + '/movements')
      .set('x-test-role', 'writer')
      .send({
        id: randomUUID(),
        warehouseId,
        variantId: independent.id,
        operation: 'RECEIPT',
        quantity: 1,
        weightGrams: '1.125',
        disposition: 'HELD',
        reason: 'Identity fixture',
      })
      .expect(201);
    const catalog = new CatalogVariantsService(db);
    await expect(
      catalog.updateVariant(productId, independent.id, {
        sku: 'SOF044-REPLACEMENT-INVALID',
      }),
    ).rejects.toThrow('SKU یا سایز');
  });
});
