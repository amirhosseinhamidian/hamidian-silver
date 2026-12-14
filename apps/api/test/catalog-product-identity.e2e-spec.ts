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
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { SeoController } from '../src/modules/seo/seo.controller';
import { SeoRedirectsService } from '../src/modules/seo/seo-redirects.service';
import { SeoSitemapService } from '../src/modules/seo/seo-sitemap.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('warns on names and preserves unique catalog identities, canonical paths and redirect ownership', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000033' } });
    const category = await db.category.create({ data: { name: 'Rings', slug: 'pf16-rings' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'PF16-MAIN', name: 'Fixture warehouse', isDefault: true },
    });
    const image = await db.media.create({
      data: { storageKey: 'fixture/pf16.png', mimeType: 'image/png', sizeBytes: 240 },
    });
    const media = new PublicMediaUrlService(
      new ConfigService({
        MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
      }),
    );
    const catalog = new CatalogService(db, media);
    const module = await Test.createTestingModule({
      controllers: [CatalogController, SeoController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
        { provide: SeoRedirectsService, useValue: new SeoRedirectsService(db) },
        { provide: SeoSitemapService, useValue: new SeoSitemapService(db, media) },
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
    const preview = (input: object) => api.post(`${products}/identity-check`).send(input);
    const create = (input: object) => api.post(products).send(input);
    const modify = (id: string, input: object) => api.patch(`${products}/${id}`).send(input);
    const redirect = (slug: string) =>
      api.get('/api/v1/seo/redirects/resolve').query({ path: `/products/${slug}` });
    const initial = {
      idempotencyKey: randomUUID(),
      kind: 'JEWELRY',
      name: 'انگشتر‌ نقره كيان ۹۲۵',
      slug: 'pf16-ring-original',
      sizeMode: 'NONE',
      status: 'ACTIVE',
      media: [{ mediaId: image.id }],
      categoryIds: [category.id],
      salePriceToman: 10_000,
      variants: [
        { sku: 'PF16-UNIQUE', initialInventory: { warehouseId: warehouse.id, quantity: 3 } },
      ],
    };
    const validPreview = {
      name: 'انگشتر نقره کیان 925',
      slug: initial.slug,
      skus: ['PF16-UNIQUE'],
    };

    await preview(validPreview).set('x-test-role', 'reader').expect(403);
    await preview(validPreview).set('x-test-role', 'anonymous').expect(401);
    await create({ ...initial, slug: 'اسلاگ-فارسی' }).expect(400);
    await create({ ...initial, slug: 'pf16--broken' }).expect(400);
    await create({ ...initial, seoCanonicalPath: 'https://other.example/products/ring' }).expect(
      400,
    );
    const { body: first } = await create(initial).expect(201);
    expect(first.seoCanonicalPath).toBeNull();
    const normal = (await preview(validPreview).expect(200)).body;
    expect(normal).toMatchObject({
      similarProducts: [{ id: first.id, exact: true, score: 100 }],
      slugConflict: true,
      conflictingSkus: ['PF16-UNIQUE'],
      supplierConflict: false,
    });
    expect(
      (await preview({ ...validPreview, productId: first.id }).expect(200)).body,
    ).toMatchObject({
      similarProducts: [],
      slugConflict: false,
      conflictingSkus: [],
    });
    const nearName = 'انگشتر نقره کیان ۹۲۵ ساده';
    expect(
      (await preview({ name: nearName, slug: 'pf16-ring-similar' }).expect(200)).body
        .similarProducts,
    ).toEqual([expect.objectContaining({ id: first.id, exact: false, score: expect.any(Number) })]);
    const compare = {
      kind: 'JEWELRY',
      name: nearName,
      slug: 'pf16-ring-similar',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      variants: [{ sku: 'PF16-SIMILAR' }],
      seoCanonicalPath: `/products/${initial.slug}`,
    };
    const { body: second } = await create(compare).expect(201);
    await create({ ...compare, slug: initial.slug, variants: [{ sku: 'PF16-NEW' }] }).expect(409);
    await create({
      ...compare,
      slug: 'pf16-duplicate-sku',
      variants: [{ sku: 'PF16-UNIQUE' }],
    }).expect(409);
    await create({
      ...compare,
      slug: 'pf16-case-sensitive-sku',
      variants: [{ sku: 'pf16-unique' }],
    }).expect(201);
    await modify(second.id, { slug: initial.slug }).expect(409);

    await db.product.update({
      where: { id: first.id },
      data: { seoCanonicalPath: `/products/${initial.slug}` },
    });
    const { body: renamed } = await modify(first.id, { slug: 'pf16-ring-revised' }).expect(200);
    expect(renamed.seoCanonicalPath).toBeNull();
    await modify(first.id, {
      slug: 'pf16-ring-final',
      seoCanonicalPath: `/products/${initial.slug}`,
    }).expect(200);
    for (const previous of [initial.slug, 'pf16-ring-revised']) {
      expect((await redirect(previous).expect(200)).body).toEqual({
        destinationPath: '/products/pf16-ring-final',
        permanent: true,
      });
    }
    await redirect('pf16-ring-final').expect(404);
    expect(await db.product.findUnique({ where: { id: second.id } })).toMatchObject({
      seoCanonicalPath: '/products/pf16-ring-final',
    });
    expect(
      (await preview({ name: 'Unrelated product', slug: initial.slug }).expect(200)).body
        .slugConflict,
    ).toBe(true);
    expect(
      (
        await preview({ name: 'Own former slug', slug: initial.slug, productId: first.id }).expect(
          200,
        )
      ).body.slugConflict,
    ).toBe(false);
    await create({ ...compare, slug: initial.slug, variants: [{ sku: 'PF16-ALIAS' }] }).expect(409);
    await modify(second.id, { slug: 'pf16-ring-revised' }).expect(409);
    const newOverride = (
      await modify(second.id, { seoCanonicalPath: `/products/${initial.slug}` }).expect(200)
    ).body;
    expect(newOverride.seoCanonicalPath).toBe('/products/pf16-ring-final');

    const publicResponse = (
      await api.get('/api/v1/catalog/public/products/pf16-ring-final').expect(200)
    ).body;
    expect(publicResponse).toMatchObject({ slug: 'pf16-ring-final', seoCanonicalPath: null });
    await api.get(`/api/v1/catalog/public/products/${initial.slug}`).expect(404);
    const sitemap = (await api.get('/api/v1/seo/sitemap').expect(200)).body;
    expect(sitemap.products).toContainEqual(
      expect.objectContaining({ slug: 'pf16-ring-final', seoCanonicalPath: null }),
    );
    expect(sitemap.products.some(({ slug }: { slug: string }) => slug === initial.slug)).toBe(
      false,
    );

    // A racing registration may observe either state, but it can never take the previous URL.
    const renaming = modify(first.id, { slug: 'pf16-ring-new' });
    const collision = create({
      ...compare,
      slug: 'pf16-ring-final',
      variants: [{ sku: 'PF16-RACING' }],
    });
    const [move, reject] = await Promise.all([renaming, collision]);
    expect(move.status).toBe(200);
    expect(reject.status).toBe(409);
    await modify(first.id, { slug: initial.slug }).expect(200);
    await redirect(initial.slug).expect(404);
    expect((await redirect('pf16-ring-new').expect(200)).body.destinationPath).toBe(
      `/products/${initial.slug}`,
    );

    const legacy = await db.product.create({ data: { name: 'Legacy product', slug: 'old_محصول' } });
    await modify(legacy.id, { slug: legacy.slug, name: 'Legacy edited' }).expect(200);
    await modify(legacy.id, { slug: 'old_دیگر' }).expect(400);
    await modify(legacy.id, { slug: 'pf16-legacy' }).expect(200);

    const source = await db.supplierSource.create({
      data: {
        supplier: { create: { code: 'PF16-BSJ', name: 'BSJ fixture' } },
        name: 'Source',
        baseUrl: 'https://bsjsilver.com',
        hostname: 'bsjsilver.com',
        crawlerType: 'CUSTOM_ADAPTER',
        adapterKey: 'bsj-silver',
      },
    });
    const sourceUrl = 'https://bsjsilver.com/product/pf16';
    const crawl = await db.supplierCrawlRun.create({
      data: { supplierSourceId: source.id, scope: 'PRODUCT_URL', targetUrl: sourceUrl },
    });
    const draft = await db.supplierProductImportDraft.create({
      data: {
        supplierSourceId: source.id,
        crawlRunId: crawl.id,
        sourceUrl,
        sourceProductKey: 'pf16-unique-source',
        title: 'Supplier product',
        attributes: [],
        imageUrls: [],
        rawPayload: {},
        lastCrawledAt: new Date(),
      },
    });
    const imported = {
      ...compare,
      slug: 'pf16-import',
      variants: [{ sku: 'PF16-IMPORT' }],
      supplierImportDraftId: draft.id,
    };
    const exactSupplier = {
      name: imported.name,
      slug: imported.slug,
      supplierImportDraftId: draft.id,
    };
    expect((await preview(exactSupplier).expect(200)).body.supplierConflict).toBe(false);
    const { body: linked } = await create(imported).expect(201);
    expect((await preview(exactSupplier).expect(200)).body.supplierConflict).toBe(true);
    expect(
      (await preview({ ...exactSupplier, productId: linked.id }).expect(200)).body.supplierConflict,
    ).toBe(false);
    await create({
      ...imported,
      slug: 'pf16-import-again',
      variants: [{ sku: 'PF16-IMPORT-AGAIN' }],
    }).expect(400);
  } finally {
    await app?.close();
    await close();
  }
}, 60_000);
