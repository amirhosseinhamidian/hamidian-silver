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
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('creates independent simple and composite drafts without copying source identity or stock', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000034' } });
    const category = await db.category.create({ data: { name: 'Rings', slug: 'pf17-rings' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'PF17-MAIN', name: 'Fixture warehouse', isDefault: true },
    });
    const media = new PublicMediaUrlService(
      new ConfigService({
        MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
      }),
    );
    const registry = new CatalogAttributesService(db);
    const catalog = new CatalogService(db, media, registry);
    const module = await Test.createTestingModule({
      controllers: [CatalogController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role !== 'anonymous') {
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader'
              ? [PERMISSION_CODES.CATALOG_READ]
              : [
                  PERMISSION_CODES.CATALOG_READ,
                  PERMISSION_CODES.CATALOG_WRITE,
                  PERMISSION_CODES.INVENTORY_WRITE,
                ],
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
    await app.init();

    const api = request(app.getHttpServer());
    const products = '/api/v1/catalog/products';
    const record = await db.media.create({
      data: { storageKey: 'fixture/pf17.png', mimeType: 'image/png', sizeBytes: 500 },
    });
    const reusable = await db.product.create({ data: { name: 'Related', slug: 'pf17-related' } });
    const style = await registry.createDefinition({
      code: 'pf17-style',
      label: 'Surface',
      kind: 'SELECT',
      unit: 'NONE',
      source: 'MANUAL',
      sortOrder: 1,
      isActive: true,
      isRequired: false,
      options: [{ code: 'matte', label: 'Matte' }],
      categoryIds: [category.id],
      excludedCategoryIds: [],
      legacyTextKeys: ['surface'],
      legacyMappings: [],
    });
    const {
      code: giftCode,
      version: giftVersion,
      ...giftDefinition
    } = (await registry.listDefinitions()).find(({ code }) => code === 'gift-style')!;
    const gift = await registry.updateDefinition(giftCode, {
      ...giftDefinition,
      categoryIds: [category.id],
      expectedVersion: giftVersion,
    });
    const choice = gift.options[0]!.code;
    const common = {
      kind: 'JEWELRY',
      name: 'Silver ring',
      shortDescription: 'Silver ring',
      description: 'Detailed text',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      defaultPlatingType: 'RHODIUM',
      categoryIds: [category.id],
      primaryCategoryId: category.id,
      relatedProductIds: [reusable.id],
      seoTitle: 'Silver article',
      seoDescription: 'Description for search',
    };
    const source = (
      await api
        .post(products)
        .send({
          ...common,
          slug: 'pf17-source',
          status: 'ACTIVE',
          idempotencyKey: randomUUID(),
          seoCanonicalPath: '/products/some-other-path',
          seoOgMediaId: record.id,
          media: [{ mediaId: record.id }],
          variants: [
            { sku: 'PF17-OLD', initialInventory: { warehouseId: warehouse.id, quantity: 3 } },
          ],
        })
        .expect(201)
    ).body;
    await db.inventory.updateMany({
      where: { variantId: source.variants[0].id },
      data: { reserved: 1 },
    });
    await db.productAttribute.create({
      data: { productId: source.id, key: 'surface', value: 'Historical description', sortOrder: 1 },
    });
    const sourceSnapshot = await db.product.findUniqueOrThrow({ where: { id: source.id } });
    const clone = (body: object, sourceId = source.id) =>
      api.post(`${products}/${sourceId}/duplicates`).send(body);
    const copy = {
      ...common,
      slug: 'pf17-copy',
      idempotencyKey: randomUUID(),
      variants: [{ weightGrams: 3.125, lengthMm: 15 }],
      attributes: [{ key: 'surface', value: 'Historical description', sortOrder: 1 }],
      typedAttributes: [
        {
          code: style.code,
          definitionVersion: style.version,
          expectedRevision: 0,
          value: { optionCode: 'matte' },
        },
        {
          code: gift.code,
          definitionVersion: gift.version,
          expectedRevision: 0,
          value: { optionCodes: [choice] },
        },
      ],
    };
    await clone(copy).set('x-test-role', 'reader').expect(403);
    await clone(copy).set('x-test-role', 'anonymous').expect(401);
    await clone({ ...copy, idempotencyKey: undefined }).expect(400);
    for (const change of [
      { status: 'ACTIVE' },
      { media: [{ mediaId: record.id }] },
      { seoOgMediaId: record.id },
      { seoCanonicalPath: '/products/pf17-source' },
      { supplierImportDraftId: randomUUID() },
      { variants: [{ initialInventory: { quantity: 3 } }] },
      { relatedProductIds: [source.id] },
    ])
      await clone({ ...copy, ...change }).expect(400);
    await clone({ ...copy, slug: 'pf17-source' }).expect(409);
    await clone({ ...copy, variants: [{ sku: 'PF17-OLD' }] }).expect(409);
    await clone({
      ...copy,
      attributes: [{ ...copy.attributes[0], value: 'New duplicate display text' }],
    }).expect(400);
    await clone(copy, randomUUID()).expect(404);
    const watch = await db.product.create({
      data: { name: 'Old watch', kind: 'WATCH', slug: 'pf17-archived-watch', status: 'ARCHIVED' },
    });
    await clone(copy, watch.id).expect(400);
    const [first, repeated] = await Promise.all([clone(copy).expect(201), clone(copy).expect(201)]);
    expect(first.body).toEqual(repeated.body);
    expect(first.body).toMatchObject({
      status: 'DRAFT',
      slug: 'pf17-copy',
      seoCanonicalPath: null,
      seoOgMediaId: null,
      seoTitle: common.seoTitle,
      defaultPlatingType: 'RHODIUM',
      media: [],
      variants: [
        { sku: expect.stringMatching(/^HJ-[A-Z0-9]{12}$/), lengthMm: 15, weightGrams: '3.125' },
      ],
    });
    expect(await db.product.count({ where: { slug: copy.slug } })).toBe(1);
    expect(await db.inventory.count({ where: { variant: { productId: first.body.id } } })).toBe(0);
    expect(
      await db.inventoryMovement.count({
        where: { inventory: { variant: { productId: first.body.id } } },
      }),
    ).toBe(0);
    expect(await db.productPriceHistory.count({ where: { productId: first.body.id } })).toBe(0);
    expect(await db.supplierProductImportDraft.count({ where: { productId: first.body.id } })).toBe(
      0,
    );
    expect((await catalog.listProductRelations(first.body.id)).map(({ id }) => id)).toEqual([
      reusable.id,
    ]);
    expect(
      (await registry.listProductValues(first.body.id)).filter(({ value }) => value),
    ).toHaveLength(2);
    expect(await db.product.findUniqueOrThrow({ where: { id: source.id } })).toEqual(
      sourceSnapshot,
    );
    expect(
      await db.inventory.findFirst({ where: { variantId: source.variants[0].id } }),
    ).toMatchObject({ onHand: 3, reserved: 1 });
    await api.get('/api/v1/catalog/public/products/pf17-copy').expect(404);
    await clone({ ...copy, name: 'Changed request' }).expect(409);

    const composite = {
      ...common,
      name: 'Set of rings',
      purchaseMode: 'COMPOSITE',
      variants: [
        { draftRowId: 'one', name: 'First ring', lengthMm: 20, isActive: true },
        { draftRowId: 'two', name: 'Second ring', weightGrams: 2, isActive: false },
        {
          draftRowId: 'bundle',
          name: 'Bundle',
          inventoryMode: 'COMPONENTS',
          components: [{ componentDraftRowId: 'one', quantity: 2 }],
        },
      ],
    };
    const compositeSource = (
      await api
        .post(products)
        .send({ ...composite, slug: 'pf17-set-origin' })
        .expect(201)
    ).body;
    const copiedSet = (
      await clone(
        { ...composite, slug: 'pf17-set-copy', idempotencyKey: randomUUID() },
        compositeSource.id,
      ).expect(201)
    ).body;
    expect(copiedSet).toMatchObject({ status: 'DRAFT', purchaseMode: 'COMPOSITE' });
    const part = copiedSet.variants.find(({ name }: { name: string }) => name === 'First ring');
    const bundle = copiedSet.variants.find(({ name }: { name: string }) => name === 'Bundle');
    expect(bundle.bundleComponents).toMatchObject([{ componentVariantId: part.id, quantity: 2 }]);
    expect(
      copiedSet.variants.find(({ name }: { name: string }) => name === 'Second ring').isActive,
    ).toBe(false);
    expect(compositeSource.variants.map(({ id }: { id: string }) => id)).not.toContain(part.id);
  } finally {
    await app?.close();
    await close();
  }
}, 60_000);
