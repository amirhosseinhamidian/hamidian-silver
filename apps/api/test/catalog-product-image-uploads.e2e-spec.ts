import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import request from 'supertest';
import { configureApp } from '../src/app.setup';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { ProductImageUploadsController } from '../src/modules/catalog/product-image-uploads.controller';
import { ProductImageUploadsService } from '../src/modules/catalog/product-image-uploads.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { BsjSilverCrawlerAdapter } from '../src/modules/supplier-imports/adapters/bsj-silver-crawler.adapter';
import { SupplierImportsService } from '../src/modules/supplier-imports/supplier-imports.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR4kAAAAASUVORK5CYII=',
  'base64',
);

it('stages local and BSJ images privately and preserves gallery order, ownership, and retries', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const root = await mkdtemp(join(tmpdir(), 'pf14-media-'));
  let app: NestExpressApplication | undefined;
  const supplierFetch = jest.spyOn(globalThis, 'fetch');
  try {
    const config = new ConfigService({
      CORS_ORIGINS: '',
      MEDIA_STORAGE_ROOT: root,
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
    });
    const storage = new LocalMediaStorageService(config);
    const publicMedia = new PublicMediaUrlService(config);
    const supplierImports = new SupplierImportsService(db, new BsjSilverCrawlerAdapter());
    const uploads = new ProductImageUploadsService(db, storage);
    const [actor, other] = await Promise.all([
      db.user.create({ data: { phone: '+989000000024' } }),
      db.user.create({ data: { phone: '+989000000025' } }),
    ]);
    const module = await Test.createTestingModule({
      controllers: [CatalogController, ProductImageUploadsController],
      providers: [
        { provide: ConfigService, useValue: config },
        {
          provide: CatalogService,
          useValue: new CatalogService(db, publicMedia, undefined, undefined, uploads),
        },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        {
          provide: CatalogMediaService,
          useValue: new CatalogMediaService(db, storage, publicMedia, uploads),
        },
        { provide: ProductImageUploadsService, useValue: uploads },
        { provide: SupplierImportsService, useValue: supplierImports },
        { provide: PublicMediaUrlService, useValue: publicMedia },
      ],
    }).compile();
    app = module.createNestApplication<NestExpressApplication>();
    configureApp(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role !== 'anonymous') {
        const user = role === 'other' ? other : actor;
        req.auth = {
          userId: user.id,
          phone: user.phone,
          sessionId: user.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader'
              ? [PERMISSION_CODES.CATALOG_READ]
              : [PERMISSION_CODES.CATALOG_READ, PERMISSION_CODES.CATALOG_WRITE],
        };
      }
      next();
    });
    app.useGlobalGuards(new PermissionsGuard(new Reflector()));
    await app.init();

    const api = request(app.getHttpServer());
    const base = '/api/v1/catalog';
    const sessionId = randomUUID();
    const localId = randomUUID();
    const supplierId = randomUUID();
    const staging = (id: string, session = sessionId) => `${base}/image-uploads/${session}/${id}`;
    const localPath = staging(localId);
    await api
      .post(localPath)
      .set('x-test-role', 'anonymous')
      .attach('file', png, 'front.png')
      .expect(401);
    await api
      .post(localPath)
      .set('x-test-role', 'reader')
      .attach('file', png, 'front.png')
      .expect(403);
    await api
      .post(staging(randomUUID()))
      .attach('file', Buffer.from('not an image'), 'fake.png')
      .expect(400);
    await api
      .post(staging(randomUUID()))
      .attach('file', Buffer.alloc(10 * 1024 * 1024 + 1), 'large.png')
      .expect(413);
    await api.post(staging(randomUUID())).attach('file', png, 'wrong-type.webp').expect(400);
    const [first, repeated] = await Promise.all([
      api.post(localPath).attach('file', png, 'front.png').expect(201),
      api.post(localPath).attach('file', png, 'front.png').expect(201),
    ]);
    expect(repeated.body).toEqual(first.body);
    await api.post(localPath).attach('file', png, 'different.png').expect(409);
    await api.delete(localPath).set('x-test-role', 'other').expect(404);
    expect(await db.media.count()).toBe(0);
    expect((await api.get(`/media/.product-staging/${localId}`)).status).toBeGreaterThanOrEqual(
      400,
    );

    const source = await db.supplierSource.create({
      data: {
        supplier: { create: { code: 'PF14-BSJ', name: 'Test supplier' } },
        name: 'Test source',
        baseUrl: 'https://bsjsilver.com',
        hostname: 'bsjsilver.com',
        crawlerType: 'CUSTOM_ADAPTER',
        adapterKey: 'bsj-silver',
      },
    });
    const sourceUrl = 'https://bsjsilver.com/product/pf14';
    const crawl = await db.supplierCrawlRun.create({
      data: { supplierSourceId: source.id, scope: 'PRODUCT_URL', targetUrl: sourceUrl },
    });
    const imageUrl = 'https://bsjsilver.com/assets/test.png';
    const draft = await db.supplierProductImportDraft.create({
      data: {
        supplierSourceId: source.id,
        crawlRunId: crawl.id,
        sourceProductKey: 'pf14',
        sourceUrl,
        title: 'Silver gallery',
        imageUrls: [imageUrl, 'https://example.test/other.png'],
        attributes: [],
        rawPayload: {},
        lastCrawledAt: new Date(),
      },
    });
    const supplierPath = `${staging(supplierId)}/supplier`;
    const sourceImage = { draftId: draft.id, index: 0, sourceImageUrl: imageUrl };
    const rotatedUrl = 'https://bsjsilver.com/assets/rotated.png';
    await db.supplierProductImportDraft.update({
      where: { id: draft.id },
      data: { imageUrls: [rotatedUrl, imageUrl] },
    });
    await api.post(supplierPath).send(sourceImage).expect(409);
    expect(supplierFetch).not.toHaveBeenCalled();
    await db.supplierProductImportDraft.update({
      where: { id: draft.id },
      data: { imageUrls: [imageUrl, 'https://example.test/other.png'] },
    });
    supplierFetch.mockResolvedValueOnce(
      new globalThis.Response(null, {
        status: 302,
        headers: { location: 'https://example.test/other.png' },
      }),
    );
    await api.post(supplierPath).send(sourceImage).expect(400);
    supplierFetch.mockResolvedValueOnce(
      new globalThis.Response(new Uint8Array(png), { headers: { 'content-type': 'image/png' } }),
    );
    await api.post(supplierPath).send(sourceImage).expect(201);
    await db.supplierProductImportDraft.update({
      where: { id: draft.id },
      data: { imageUrls: [rotatedUrl, 'https://example.test/other.png'] },
    });
    await api.post(supplierPath).send(sourceImage).expect(201);
    await api
      .post(supplierPath)
      .send({ ...sourceImage, sourceImageUrl: rotatedUrl })
      .expect(409);
    await api
      .post(supplierPath)
      .send({ ...sourceImage, url: imageUrl })
      .expect(400);
    await api
      .post(`${staging(randomUUID())}/supplier`)
      .send({ draftId: draft.id, index: 1 })
      .expect(400);
    expect(supplierFetch).toHaveBeenCalledTimes(2);
    expect(String(supplierFetch.mock.calls[0]?.[0])).toBe(imageUrl);

    const creation = {
      mediaSessionId: sessionId,
      idempotencyKey: randomUUID(),
      kind: 'JEWELRY',
      name: 'Silver gallery',
      slug: 'pf14-gallery',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      variants: [{}],
      media: [
        { mediaId: localId, staged: true },
        { mediaId: supplierId, staged: true, isPrimary: true, altText: 'نمای تأمین‌کننده' },
      ],
    };
    const create = (body: object) => api.post(`${base}/products`).send(body);
    await create({ ...creation, mediaSessionId: randomUUID() }).expect(404);
    await create(creation).expect(404);
    await create({ ...creation, supplierImportDraftId: draft.id })
      .set('x-test-role', 'other')
      .expect(404);
    const relatedId = randomUUID();
    const body = { ...creation, supplierImportDraftId: draft.id, relatedProductIds: [relatedId] };
    await create(body).expect(404);
    expect(await db.media.count()).toBe(0);
    expect(await db.product.count({ where: { slug: creation.slug } })).toBe(0);
    expect(await db.productImageUpload.findUnique({ where: { id: localId } })).toMatchObject({
      attachedAt: null,
    });
    await db.product.create({
      data: { id: relatedId, name: 'Related product', slug: 'pf14-related' },
    });
    const [{ body: created }, { body: replay }] = await Promise.all([
      create(body).expect(201),
      create(body).expect(201),
    ]);
    expect(replay).toEqual(created);
    expect(created.media).toMatchObject([
      { mediaId: supplierId, isPrimary: true, sortOrder: 0, altText: 'نمای تأمین‌کننده' },
      { mediaId: localId, isPrimary: false, sortOrder: 1, altText: creation.name },
    ]);
    expect(await db.media.count()).toBe(2);

    const old = await db.media.findUniqueOrThrow({ where: { id: supplierId } });
    await db.product.update({ where: { id: created.id }, data: { seoOgMediaId: old.id } });
    const edit = `${base}/products/${created.id}/media-uploads`;
    const editSession = randomUUID();
    const replacement = randomUUID();
    const stagedEdit = (id: string) => `${staging(id, editSession)}?productId=${created.id}`;
    await api.post(stagedEdit(replacement)).attach('file', png, 'replace.png').expect(201);
    const changes = {
      idempotencyKey: randomUUID(),
      sessionId: editSession,
      expectedMediaIds: [supplierId, localId],
      images: [{ id: replacement, replaceMediaId: supplierId }],
    };
    await api
      .post(edit)
      .send({ ...changes, expectedMediaIds: [localId, supplierId] })
      .expect(409);
    const { body: updated } = await api.post(edit).send(changes).expect(201);
    expect((await api.post(edit).send(changes).expect(201)).body).toEqual(updated);
    expect(updated).toMatchObject([
      { id: replacement, isPrimary: true, sortOrder: 0, altText: 'نمای تأمین‌کننده' },
      { id: localId, isPrimary: false, sortOrder: 1 },
    ]);
    expect(await db.media.findUnique({ where: { id: old.id } })).toMatchObject({ deletedAt: null });

    const cancelled = randomUUID();
    await api.delete(staging(cancelled)).expect(200);
    await api.post(staging(cancelled)).attach('file', png, 'cancelled.png').expect(409);
    const abandoned = randomUUID();
    await api.post(staging(abandoned)).attach('file', png, 'abandoned.png').expect(201);
    const abandonedRow = await db.productImageUpload.findUniqueOrThrow({
      where: { id: abandoned },
    });
    await storage.publishProductImage(abandoned, abandonedRow.storageKey!);
    await db.productImageUpload.updateMany({ data: { expiresAt: new Date(0) } });
    await Promise.all([uploads.pruneExpiredImages(), uploads.pruneExpiredImages()]);
    expect(await db.productImageUpload.count()).toBe(0);
    await expect(readFile(join(root, '.product-staging', abandoned))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(readFile(join(root, abandonedRow.storageKey!))).rejects.toMatchObject({
      code: 'ENOENT',
    });
    await expect(readFile(join(root, old.storageKey))).resolves.toEqual(png);
    await expect(readFile(join(root, '.product-staging', supplierId))).rejects.toMatchObject({
      code: 'ENOENT',
    });
  } finally {
    supplierFetch.mockRestore();
    await app?.close();
    await close();
    await rm(root, { force: true, recursive: true });
  }
}, 60_000);
