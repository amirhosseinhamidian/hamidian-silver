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
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogCreationMaintenance } from '../src/modules/catalog/catalog-creation-maintenance';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const pattern = /^HJ-[A-Z0-9]{12}$/u;

it('assigns unique automatic SKUs, replays a committed operation, and keeps supplier provenance separate', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000008' } });
    const another = await db.user.create({ data: { phone: '+989000000009' } });
    const media = new PublicMediaUrlService(
      new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test' }),
    );
    const module = await Test.createTestingModule({
      controllers: [CatalogController],
      providers: [
        { provide: CatalogService, useValue: new CatalogService(db, media) },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
        { provide: CatalogVariantsService, useValue: new CatalogVariantsService(db) },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role) {
        const principal = role === 'another' ? another : actor;
        req.auth = {
          userId: principal.id,
          phone: principal.phone,
          sessionId: principal.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader' ? [PERMISSION_CODES.CATALOG_READ] : [PERMISSION_CODES.CATALOG_WRITE],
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
    const catalog = '/api/v1/catalog';
    const starts = (slug: string) => ({
      slug,
      name: 'Silver fixture',
      kind: 'JEWELRY',
      sizeMode: 'NONE',
      salePriceToman: 1000,
      idempotencyKey: randomUUID(),
      variants: [{}],
    });
    const product = (body: object, role = 'writer') =>
      api
        .post(catalog + '/products')
        .set('x-test-role', role)
        .send(body);
    const suggestionRoute = catalog + '/variant-sku-suggestions';
    await api.post(suggestionRoute).set('x-test-role', 'reader').send({ count: 2 }).expect(403);
    const suggested = (
      await api.post(suggestionRoute).set('x-test-role', 'writer').send({ count: 2 }).expect(201)
    ).body.skus as string[];
    expect(new Set(suggested).size).toBe(2);
    expect(suggested.every((sku) => pattern.test(sku))).toBe(true);
    await api.post(suggestionRoute).set('x-test-role', 'writer').send({ count: 101 }).expect(400);

    const collision = 'HJ-AAAAAAAAAAAA';
    const manual = starts('manual');
    await product({ ...manual, variants: [{ sku: ` ${collision} ` }] }).expect(201);
    const simultaneous = await Promise.all(
      ['copy-a', 'copy-b', 'copy-c'].map((slug) =>
        product({ ...starts(slug), variants: [{ skuSuggestion: collision }] }).expect(201),
      ),
    );
    const generated = simultaneous.map((response) => response.body.variants[0].sku as string);
    expect(new Set(generated).size).toBe(3);
    expect(generated.every((sku) => sku !== collision && pattern.test(sku))).toBe(true);

    const durable = starts('one-operation');
    const repeats = await Promise.all([product(durable).expect(201), product(durable).expect(201)]);
    expect(repeats[0].body).toEqual(repeats[1].body);
    expect(await db.product.count({ where: { slug: durable.slug } })).toBe(1);
    await product({ ...durable, salePriceToman: 1500 }).expect(409);
    await product({ ...durable, slug: 'scope-user' }, 'another').expect(201);
    const rejected = starts('duplicate-manual');
    const duplicate = await product({ ...rejected, variants: [{ sku: collision }] }).expect(409);
    expect(duplicate.body.error.message).toContain(collision);
    expect(await db.catalogCreationReceipt.count({ where: { key: rejected.idempotencyKey } })).toBe(
      0,
    );
    expect(await db.product.count({ where: { slug: rejected.slug } })).toBe(0);
    await product({ ...rejected, variants: [{ sku: 'Manual-2' }] }).expect(201);
    await product({
      ...starts('case-in-request'),
      variants: [{ sku: 'AB' }, { sku: 'ab' }],
    }).expect(400);

    const bundleBody = {
      ...starts('bundle'),
      purchaseMode: 'COMPOSITE',
      variants: [
        { draftRowId: 'independent-row', skuSuggestion: collision },
        {
          draftRowId: 'bundle-row',
          inventoryMode: 'COMPONENTS',
          components: [{ componentDraftRowId: 'independent-row', quantity: 2 }],
        },
      ],
    };
    const bundle = (await product(bundleBody).expect(201)).body;
    const component = bundle.variants.find(
      (variant: { inventoryMode: string }) => variant.inventoryMode === 'OWN',
    );
    const option = bundle.variants.find(
      (variant: { inventoryMode: string }) => variant.inventoryMode === 'COMPONENTS',
    );
    expect(component.sku).toMatch(pattern);
    expect(component.sku).not.toBe(collision);
    expect(option.bundleComponents[0]).toMatchObject({
      componentVariantId: component.id,
      quantity: 2,
    });
    const variantRoute = `${catalog}/products/${bundle.id}/variants`;
    const variantBody = { idempotencyKey: durable.idempotencyKey, skuSuggestion: suggested[0] };
    const single = (
      await api.post(variantRoute).set('x-test-role', 'writer').send(variantBody).expect(201)
    ).body;
    expect(single.sku).toBe(suggested[0]);
    const repeatedSingle = (
      await api.post(variantRoute).set('x-test-role', 'writer').send(variantBody).expect(201)
    ).body;
    expect(repeatedSingle).toEqual(single);
    await api
      .post(variantRoute)
      .set('x-test-role', 'writer')
      .send({ ...variantBody, name: 'Changed' })
      .expect(409);
    await api
      .patch(variantRoute + '/' + single.id)
      .set('x-test-role', 'writer')
      .send({ name: 'Renamed' })
      .expect(200);
    expect((await db.productVariant.findUniqueOrThrow({ where: { id: single.id } })).sku).toBe(
      single.sku,
    );
    expect(
      (await api.post(variantRoute).set('x-test-role', 'writer').send(variantBody).expect(201))
        .body,
    ).toEqual(single);

    const supplier = await db.supplier.create({ data: { code: 'PF08-BSJ', name: 'BSJ fixture' } });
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
    const sourceUrl = 'https://bsjsilver.com/product/10611820-fixture';
    const crawl = await db.supplierCrawlRun.create({
      data: { supplierSourceId: source.id, scope: 'PRODUCT_URL', targetUrl: sourceUrl },
    });
    const draft = await db.supplierProductImportDraft.create({
      data: {
        supplierSourceId: source.id,
        crawlRunId: crawl.id,
        title: 'Silver fixture',
        sourceProductKey: '10611820',
        sourceSku: '10611820',
        sourceUrl,
        attributes: [],
        imageUrls: [],
        rawPayload: {},
        lastCrawledAt: new Date(),
      },
    });
    const supplierBody = { ...starts('supplier'), supplierImportDraftId: draft.id };
    const imported = (await product(supplierBody).expect(201)).body;
    expect(imported.variants[0].sku).toMatch(pattern);
    const linked = await db.supplierProductImportDraft.findUniqueOrThrow({
      where: { id: draft.id },
    });
    expect(linked).toMatchObject({
      productId: imported.id,
      status: 'IMPORTED',
      sourceSku: '10611820',
    });
    expect((await product(supplierBody).expect(201)).body).toEqual(imported);

    const similar = (
      await api
        .post(`${catalog}/products/${imported.id}/duplicates`)
        .set('x-test-role', 'writer')
        .send(starts('supplier-related-draft'))
        .expect(201)
    ).body;
    expect(similar.status).toBe('DRAFT');
    expect(similar.variants[0].sku).not.toBe(imported.variants[0].sku);
    expect(await db.supplierProductImportDraft.findUnique({ where: { id: draft.id } })).toEqual(
      linked,
    );
    expect(await db.supplierProductImportDraft.count({ where: { productId: similar.id } })).toBe(0);

    const expired = { actorId: actor.id, scope: 'product', key: supplierBody.idempotencyKey };
    await db.catalogCreationReceipt.update({
      where: { actorId_scope_key: expired },
      data: { expiresAt: new Date(0) },
    });
    await new CatalogCreationMaintenance(db).pruneExpiredReceipts();
    expect(
      await db.catalogCreationReceipt.findUnique({ where: { actorId_scope_key: expired } }),
    ).toBeNull();
    await product(supplierBody).expect(400);
    expect(await db.product.count({ where: { slug: supplierBody.slug } })).toBe(1);
  } finally {
    await app?.close();
    await close();
  }
}, 30000);
