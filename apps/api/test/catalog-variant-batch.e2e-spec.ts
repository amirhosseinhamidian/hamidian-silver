import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('atomically updates selected variants, protects dependencies and rejects stale or unauthorized writes', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000007' } });
    const product = await db.product.create({
      data: {
        name: 'Batch fixture',
        slug: 'variant-batch',
        purchaseMode: 'COMPOSITE',
        salePriceToman: 1000,
      },
    });
    const [first, second, bundle] = await Promise.all([
      db.productVariant.create({
        data: { productId: product.id, sku: 'BATCH-A', lengthMm: 24, weightGrams: 3 },
      }),
      db.productVariant.create({
        data: {
          productId: product.id,
          sku: 'BATCH-B',
          lengthMm: 31,
          weightGrams: 4,
          salePriceToman: 1200,
        },
      }),
      db.productVariant.create({
        data: {
          productId: product.id,
          sku: 'BATCH-C',
          weightGrams: 7,
          inventoryMode: 'COMPONENTS',
        },
      }),
    ]);
    await db.productVariantComponent.create({
      data: { bundleVariantId: bundle.id, componentVariantId: first.id, quantity: 2 },
    });
    const warehouse = await db.warehouse.create({ data: { name: 'Fixture', code: 'PF07' } });
    await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: second.id, onHand: 5, reserved: 2 },
    });
    const module = await Test.createTestingModule({
      controllers: [CatalogController],
      providers: [
        { provide: CatalogService, useValue: {} },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: {} },
        { provide: CatalogVariantsService, useValue: new CatalogVariantsService(db) },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role) {
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes:
            role === 'writer' ? [PERMISSION_CODES.CATALOG_WRITE] : [PERMISSION_CODES.CATALOG_READ],
        };
      }
      next();
    });
    app.useGlobalGuards(new PermissionsGuard(new Reflector()));
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.listen(0, '127.0.0.1');

    const api = request(app.getHttpServer());
    const route = `/api/v1/catalog/products/${product.id}/variants`;
    const row = (variant: typeof first) => ({
      variantId: variant.id,
      expectedUpdatedAt: variant.updatedAt.toISOString(),
    });
    const send = (rows: object[]) => api.patch(route).set('x-test-role', 'writer').send({ rows });
    const content = [
      { ...row(first), weightGrams: 3.125 },
      { ...row(second), lengthMm: 32 },
    ];
    const snapshot = () =>
      db.productVariant.findMany({ where: { productId: product.id }, orderBy: { sku: 'asc' } });
    await api.patch(route).send({ rows: content }).expect(401);
    await api.patch(route).set('x-test-role', 'reader').send({ rows: content }).expect(403);
    await send([{ ...row(first), sku: 'FORBIDDEN' }]).expect(400);
    await send([{ ...row(first), weightGrams: null }]).expect(400);
    await send([content[0], content[0]]).expect(400);

    await send([content[0], { ...row(second), compareAtPriceToman: 1100 }]).expect(400);
    const before = await snapshot();
    expect(before[0]?.weightGrams?.toNumber()).toBe(3);
    await api
      .patch(route + '/' + first.id)
      .set('x-test-role', 'writer')
      .send({ sku: 'CHANGED-A' })
      .expect(409);
    await api
      .patch(route + '/' + second.id)
      .set('x-test-role', 'writer')
      .send({ sku: 'CHANGED-B' })
      .expect(409);
    for (const variant of [first, second]) {
      await api
        .patch(route + '/' + variant.id)
        .set('x-test-role', 'writer')
        .send({ isActive: false })
        .expect(409);
    }
    await api
      .patch(route + '/' + second.id)
      .set('x-test-role', 'writer')
      .send({ weightGrams: 4.25 })
      .expect(200);
    await send(content).expect(409);
    const currentSecond = (await snapshot())[1]!;
    const accepted = await send([content[0], { ...row(currentSecond), lengthMm: 32 }]).expect(200);
    expect(accepted.body).toEqual({ updatedVariantIds: [first.id, second.id] });
    const after = await snapshot();
    expect(after[0]?.weightGrams?.toNumber()).toBe(3.125);
    expect(after[0]?.lengthMm).toBe(24);
    expect(after[1]).toMatchObject({ lengthMm: 32, salePriceToman: 1200 });
    expect(after[2]).toEqual(before[2]);
    expect(await db.inventory.findFirst({ where: { variantId: second.id } })).toMatchObject({
      onHand: 5,
      reserved: 2,
    });
    expect(
      await db.productVariantComponent.findFirst({ where: { bundleVariantId: bundle.id } }),
    ).toMatchObject({ componentVariantId: first.id, quantity: 2 });

    const same = await send([{ ...row(after[0]!), weightGrams: 3.125 }]).expect(200);
    expect(same.body.updatedVariantIds).toEqual([]);
    const competing = await Promise.all([
      send([
        { ...row(after[0]!), lengthMm: 25 },
        { ...row(after[1]!), lengthMm: 35 },
      ]),
      send([
        { ...row(after[0]!), lengthMm: 26 },
        { ...row(after[1]!), lengthMm: 36 },
      ]),
    ]);
    expect(competing.map(({ status }) => status).sort()).toEqual([200, 409]);
    const [finalFirst, finalSecond] = await snapshot();
    expect(finalSecond!.lengthMm! - finalFirst!.lengthMm!).toBe(10);
  } finally {
    await app?.close();
    await close();
  }
}, 30000);
