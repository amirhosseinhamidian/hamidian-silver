import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogAttributesController } from '../src/modules/catalog/catalog-attributes.controller';
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reports real readiness and gates create, status, supplier import and changes to active products', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const mediaRoot = await mkdtemp(join(tmpdir(), 'pf20-media-'));
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000020' } });
    const category = await db.category.create({ data: { name: 'Rings', slug: 'pf20-rings' } });
    const another = await db.category.create({ data: { name: 'Unrelated', slug: 'pf20-other' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'PF20', name: 'Fixture warehouse', isDefault: true },
    });
    const image = await db.media.create({
      data: { storageKey: 'fixture/pf20.png', mimeType: 'image/png', sizeBytes: 240 },
    });
    const config = new ConfigService({
      MEDIA_STORAGE_ROOT: mediaRoot,
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
    });
    const media = new PublicMediaUrlService(config);
    const gallery = new CatalogMediaService(db, new LocalMediaStorageService(config), media);
    const attributes = new CatalogAttributesService(db);
    const catalog = new CatalogService(db, media, attributes);
    const fixtureDefinition = {
      label: 'Coating',
      kind: 'SELECT',
      unit: 'NONE',
      source: 'MANUAL',
      sortOrder: 1,
      isActive: true,
      isRequired: true,
      options: [{ code: 'yes', label: 'Yes' }],
      categoryIds: [category.id],
      excludedCategoryIds: [],
      legacyTextKeys: ['coating fixture'],
      legacyMappings: [],
    } as const;
    const required = await attributes.createDefinition({
      ...fixtureDefinition,
      options: [...fixtureDefinition.options],
      code: 'pf20-coating',
      categoryIds: [category.id],
      excludedCategoryIds: [],
      showOnProductPage: true,
      legacyTextKeys: ['coating fixture'],
      legacyMappings: [{ legacyValue: 'Source coating', value: { optionCode: 'yes' } }],
    });
    await attributes.createDefinition({
      ...fixtureDefinition,
      options: [...fixtureDefinition.options],
      code: 'pf20-unrelated',
      categoryIds: [another.id],
      excludedCategoryIds: [],
      legacyTextKeys: ['unrelated fixture'],
      legacyMappings: [],
    });
    const gift = (await attributes.listDefinitions()).find(({ code }) => code === 'gift-style')!;
    const { code: giftCode, version: giftVersion, ...giftConfig } = gift;
    await attributes.updateDefinition(giftCode, {
      ...giftConfig,
      isRequired: true,
      categoryIds: [category.id],
      expectedVersion: giftVersion,
    });
    const typed = {
      code: required.code,
      definitionVersion: required.version,
      expectedRevision: 0,
      value: { optionCode: 'yes' },
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [CatalogController, CatalogAttributesController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogAttributesService, useValue: attributes },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: gallery },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: new CatalogVariantsService(db) },
        { provide: PublicMediaUrlService, useValue: media },
      ],
    }).compile();
    app = moduleRef.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role !== 'anonymous')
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

    const http = request(app.getHttpServer());
    const products = '/api/v1/catalog/products';
    const defaults = {
      name: 'Silver fixture',
      kind: 'JEWELRY',
      sizeMode: 'NONE',
      purchaseMode: 'SIMPLE',
      salePriceToman: 10_000,
      categoryIds: [category.id],
    };
    const stock = { warehouseId: warehouse.id, quantity: 0 };
    const preview = {
      ...defaults,
      slug: 'pf20-preview',
      primaryImageCount: 0,
      typedAttributes: [],
      variants: [{ id: 'plain', sku: '', active: true, inventoryMode: 'OWN', components: [] }],
    };
    const review = '/publication-quality';
    await http
      .post(products + review)
      .set('x-test-role', 'reader')
      .send(preview)
      .expect(403);
    await http
      .post(products + review)
      .set('x-test-role', 'anonymous')
      .send(preview)
      .expect(401);
    const quality = (
      await http
        .post(products + review)
        .send(preview)
        .expect(200)
    ).body;
    expect(quality.blockers.map(({ code }: { code: string }) => code)).toEqual([
      'media',
      'stock:plain',
      'attribute:pf20-coating',
    ]);
    expect(quality.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'gift:gift-style' })]),
    );
    expect(quality.total).toBe(11);
    expect(await db.product.count()).toBe(0);

    const proposed = {
      ...defaults,
      slug: 'pf20-new',
      status: 'ACTIVE',
      idempotencyKey: randomUUID(),
      variants: [{ initialInventory: stock }],
      media: [{ mediaId: image.id }],
    };
    const blocked = await http.post(products).send(proposed).expect(400);
    expect(blocked.body.error.details.blockers.map(({ code }: { code: string }) => code)).toEqual([
      'attribute:pf20-coating',
    ]);
    expect(await db.product.count()).toBe(0);
    expect(await db.inventoryMovement.count()).toBe(0);
    const published = (
      await http
        .post(products)
        .send({ ...proposed, typedAttributes: [typed] })
        .expect(201)
    ).body;
    expect(published.status).toBe('ACTIVE');
    expect(
      await db.inventory.findFirst({ where: { variantId: published.variants[0].id } }),
    ).toMatchObject({ onHand: 0, reserved: 0 });
    const ready = (await http.get(products + '/' + published.id + review).expect(200)).body;
    expect(ready.percent).toBe(100);
    expect(ready.warnings).toEqual(
      expect.arrayContaining([expect.objectContaining({ code: 'gift:gift-style' })]),
    );
    await http
      .patch(products + '/' + published.id + '/status')
      .send({ status: 'DRAFT' })
      .expect(200);
    await http
      .patch(products + '/' + published.id + '/status')
      .send({ status: 'ACTIVE' })
      .expect(200);

    await http.delete(products + '/' + published.id + '/media/' + image.id).expect(400);
    await http
      .patch(products + '/' + published.id + '/variants/' + published.variants[0].id)
      .send({ isActive: false })
      .expect(409);
    await http
      .patch(products + '/' + published.id)
      .send({
        typedAttributes: [{ ...typed, value: undefined, clear: true, expectedRevision: 1 }],
      })
      .expect(400);
    expect(await db.productMedia.count({ where: { productId: published.id } })).toBe(1);

    const incomplete = (
      await http
        .post(products)
        .send({
          ...defaults,
          slug: 'pf20-draft',
          status: 'DRAFT',
          variants: [{}],
        })
        .expect(201)
    ).body;
    await http
      .patch(products + '/' + incomplete.id + '/status')
      .send({ status: 'ACTIVE' })
      .expect(400);
    expect((await db.product.findUniqueOrThrow({ where: { id: incomplete.id } })).status).toBe(
      'DRAFT',
    );

    const legacy = await db.product.create({
      data: {
        name: 'Old jewelry',
        slug: 'pf20-legacy',
        status: 'ACTIVE',
        kind: 'JEWELRY',
        salePriceToman: 900,
      },
    });
    await http
      .patch(products + '/' + legacy.id)
      .send({ description: 'Unrelated edit' })
      .expect(200);
    await http
      .patch(products + '/' + legacy.id)
      .send({ name: 'Updated legacy name' })
      .expect(200);
    expect((await db.product.findUniqueOrThrow({ where: { id: legacy.id } })).status).toBe(
      'ACTIVE',
    );
    await http
      .patch(products + '/' + legacy.id + '/status')
      .send({ status: 'DRAFT' })
      .expect(200);
    await http
      .patch(products + '/' + legacy.id + '/status')
      .send({ status: 'ACTIVE' })
      .expect(400);

    const supplier = await db.supplier.create({
      data: { code: 'PF20-BSJ', name: 'Supplier fixture' },
    });
    const source = await db.supplierSource.create({
      data: {
        supplierId: supplier.id,
        name: 'Fixture source',
        baseUrl: 'https://bsjsilver.com',
        hostname: 'bsjsilver.com',
        crawlerType: 'CUSTOM_ADAPTER',
        adapterKey: 'bsj-silver',
      },
    });
    const sourceUrl = 'https://bsjsilver.com/product/pf20-fixture';
    const crawl = await db.supplierCrawlRun.create({
      data: { supplierSourceId: source.id, scope: 'PRODUCT_URL', targetUrl: sourceUrl },
    });
    const sourceAttributes = [{ key: 'coating fixture', value: 'Source coating' }];
    const draft = await db.supplierProductImportDraft.create({
      data: {
        supplierSourceId: source.id,
        crawlRunId: crawl.id,
        title: 'Imported fixture',
        sourceProductKey: 'pf20-bsj',
        sourceUrl,
        attributes: sourceAttributes,
        imageUrls: [],
        rawPayload: {},
        lastCrawledAt: new Date(),
      },
    });
    const importData = {
      ...proposed,
      slug: 'pf20-bsj',
      idempotencyKey: randomUUID(),
      supplierImportDraftId: draft.id,
      attributes: sourceAttributes.map((attribute) => ({ ...attribute, sortOrder: 1 })),
    };
    await http.post(products).send(importData).expect(400);
    expect(
      await db.supplierProductImportDraft.findUniqueOrThrow({ where: { id: draft.id } }),
    ).toMatchObject({ status: 'PENDING_REVIEW', productId: null });
    const firstImport = {
      ...importData,
      typedAttributes: [
        {
          code: required.code,
          definitionVersion: required.version,
          expectedRevision: 0,
          legacyValue: 'Source coating',
        },
      ],
    };
    const secondImport = { ...firstImport, slug: 'pf22-bsj-race', idempotencyKey: randomUUID() };
    const contenders = [firstImport, secondImport];
    const results = await Promise.all(contenders.map((input) => http.post(products).send(input)));
    expect(results.map(({ status }) => status).sort()).toEqual([201, 400]);
    const winner = results.findIndex(({ status }) => status === 201);
    const imported = results[winner].body;
    const replay = await http.post(products).send(contenders[winner]).expect(201);
    expect(replay.body).toEqual(imported);
    expect(results[1 - winner].body.error.message).toBe(
      'This supplier product draft was already imported.',
    );
    const display = await http.get('/api/v1/catalog/public/products/' + imported.slug).expect(200);
    expect(display.body).toMatchObject({
      isAvailable: false,
      attributes: sourceAttributes,
      typedAttributes: [{ code: required.code, value: { optionCode: 'yes' } }],
    });
    expect(
      await db.supplierProductImportDraft.findUniqueOrThrow({ where: { id: draft.id } }),
    ).toMatchObject({ status: 'IMPORTED', productId: imported.id, importedByUserId: actor.id });
    expect(
      await db.product.count({
        where: { slug: { in: contenders.map(({ slug }) => slug) } },
      }),
    ).toBe(1);
    expect(
      await db.inventoryMovement.count({
        where: { inventory: { variant: { productId: imported.id } } },
      }),
    ).toBe(1);

    const race = (
      await http
        .post(products)
        .send({
          ...proposed,
          slug: 'pf20-race',
          idempotencyKey: randomUUID(),
          status: 'DRAFT',
          typedAttributes: [typed],
        })
        .expect(201)
    ).body;
    const responses = await Promise.all([
      http.patch(products + '/' + race.id + '/status').send({ status: 'ACTIVE' }),
      http.delete(products + '/' + race.id + '/media/' + image.id),
    ]);
    expect(responses.filter(({ status }) => status >= 200 && status < 300)).toHaveLength(1);
    const final = await db.product.findUniqueOrThrow({
      where: { id: race.id },
      include: { media: true },
    });
    if (final.status === 'ACTIVE') expect(final.media).toHaveLength(1);
  } finally {
    await app?.close();
    await close();
    await rm(mediaRoot, { recursive: true, force: true });
  }
}, 60_000);
