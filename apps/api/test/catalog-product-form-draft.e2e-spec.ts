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
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { ProductFormDraftsController } from '../src/modules/catalog/product-form-drafts.controller';
import { ProductFormDraftsService } from '../src/modules/catalog/product-form-drafts.service';
import { ProductStorefrontPreviewController } from '../src/modules/catalog/product-storefront-preview.controller';
import { ProductImageUploadsService } from '../src/modules/catalog/product-image-uploads.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const snapshot = (name = '') => ({
  main: {
    kind: '',
    name,
    slug: '',
    shortDescription: '',
    description: '',
    salePriceToman: '',
    compareAtPriceToman: '',
    brandId: 'none',
    countryId: 'none',
    defaultPlatingType: 'none',
  },
  settings: {
    templateSelection: 'raw',
    appliedTemplateId: '',
    preferredCategoryId: 'auto',
    purchaseMode: 'SIMPLE',
    sizeMode: 'NONE',
    sizeGroupId: 'none',
    status: 'DRAFT',
    categoryIds: [],
    relatedIds: [],
    platingTypes: [],
    platingEdited: false,
    sizeEdited: false,
    referencesReviewed: false,
  },
  attributes: [],
  typed: {},
  gift: {},
  variants: [],
  seo: { title: '', description: '', canonicalPath: '', noIndex: false, ogMediaId: null },
});

it('isolates private drafts, compares versions, retains staged media and atomically finalizes once', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const storageRoot = await mkdtemp(join(tmpdir(), 'pf19-media-'));
  let app: INestApplication<App> | undefined;
  try {
    const owner = await db.user.create({ data: { phone: '+989000000019' } });
    const other = await db.user.create({ data: { phone: '+989000000029' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'PF19', name: 'Isolated warehouse', isDefault: true },
    });
    const config = new ConfigService({
      MEDIA_STORAGE_ROOT: storageRoot,
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
    });
    const storage = new LocalMediaStorageService(config);
    const uploads = new ProductImageUploadsService(db, storage);
    const media = new PublicMediaUrlService(config);
    const drafts = new ProductFormDraftsService(db, storage, media);
    const catalog = new CatalogService(
      db,
      media,
      new CatalogAttributesService(db),
      undefined,
      uploads,
    );
    const module = await Test.createTestingModule({
      controllers: [
        CatalogController,
        ProductFormDraftsController,
        ProductStorefrontPreviewController,
      ],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
        { provide: ProductFormDraftsService, useValue: drafts },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      const actor = role === 'other' ? other : owner;
      if (role !== 'anonymous') {
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader'
              ? [PERMISSION_CODES.CATALOG_READ]
              : role === 'writer'
                ? [PERMISSION_CODES.CATALOG_WRITE]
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

    const http = request(app.getHttpServer());
    const route = '/api/v1/catalog/product-form-drafts';
    const id = randomUUID();
    const path = route + '/' + id;
    const initial = { schemaVersion: 1, expectedVersion: 0, payload: snapshot(), images: [] };
    await http.put(path).set('x-test-role', 'reader').send(initial).expect(403);
    await http.put(path).set('x-test-role', 'anonymous').send(initial).expect(401);
    await http
      .put(path)
      .send({ ...initial, payload: { ...snapshot(), invalid: { arbitrary: true } } })
      .expect(400);
    await http.put(path).send(initial).expect(200).expect('Cache-Control', 'private, no-store');
    expect((await http.get(path).expect(200)).body).toMatchObject({
      version: 1,
      payload: snapshot(),
    });
    const formPreview = path + '/storefront-preview';
    await http
      .get(formPreview + '?version=1')
      .set('x-test-role', 'anonymous')
      .expect(401);
    await http
      .get(formPreview + '?version=1')
      .set('x-test-role', 'writer')
      .expect(403);
    await http
      .get(formPreview + '?version=1')
      .set('x-test-role', 'other')
      .expect(404);
    await http
      .get(formPreview + '?version=2')
      .set('x-test-role', 'reader')
      .expect(409);
    const authorized = await http
      .get(formPreview + '?version=1')
      .set('x-test-role', 'reader')
      .expect(200)
      .expect('Cache-Control', 'private, no-store')
      .expect('X-Robots-Tag', 'noindex, nofollow');
    expect(authorized.body).toMatchObject({ version: 1, id });
    expect(authorized.body).not.toHaveProperty('payload');
    expect(authorized.body).not.toHaveProperty('images');
    await http.get(path).set('x-test-role', 'other').expect(404);
    await http.put(path).set('x-test-role', 'other').send(initial).expect(404);
    expect((await http.get(route).set('x-test-role', 'other').expect(200)).body.total).toBe(0);
    expect((await http.get(route).expect(200)).body).toMatchObject({
      total: 1,
      page: 1,
      limit: 20,
    });
    const updated = await Promise.all(
      ['One', 'Two'].map((name) =>
        http.put(path).send({ ...initial, expectedVersion: 1, payload: snapshot(name) }),
      ),
    );
    expect(updated.map(({ status }) => status).sort()).toEqual([200, 409]);

    const uploadId = randomUUID();
    const imagePath = path + '/images/' + uploadId;
    const binary = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRVoAAAAASUVORK5CYII=',
      'base64',
    );
    await uploads.uploadLocal(
      uploadId,
      { actorId: owner.id, sessionId: id },
      {
        buffer: binary,
        mimetype: 'image/png',
        originalname: 'fixture.png',
        size: binary.length,
      },
    );
    await http.get(imagePath).expect(404);
    const img = { id: 'preview', name: 'fixture.png', kind: 'local', uploadId };
    const anotherUpload = randomUUID();
    await uploads.uploadLocal(
      anotherUpload,
      { actorId: other.id, sessionId: id },
      {
        buffer: binary,
        mimetype: 'image/png',
        originalname: 'other.png',
        size: binary.length,
      },
    );
    await http
      .put(path)
      .send({
        ...initial,
        expectedVersion: 2,
        images: [{ ...img, uploadId: anotherUpload }],
      })
      .expect(400);
    await http
      .put(path)
      .send({ ...initial, expectedVersion: 2, images: [{ ...img, uploadId: randomUUID() }] })
      .expect(400);
    const prepared = (
      await http
        .put(path)
        .send({
          ...initial,
          expectedVersion: 2,
          images: [img],
          payload: snapshot('Silver fixture'),
        })
        .expect(200)
    ).body;
    expect(prepared.version).toBe(3);
    const staged = await db.productImageUpload.findUniqueOrThrow({ where: { id: uploadId } });
    expect(staged.expiresAt.toISOString()).toBe(prepared.expiresAt);
    expect(staged.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * 86_400_000);
    await http.get(imagePath).set('x-test-role', 'other').expect(404);
    await http.get(imagePath).set('x-test-role', 'reader').expect(403);
    await http
      .get(imagePath)
      .expect(200)
      .expect('Content-Type', /image\/png/)
      .expect('Cache-Control', 'private, no-store');
    expect(await db.product.count()).toBe(0);
    expect(await db.inventory.count()).toBe(0);
    expect(await db.media.count()).toBe(0);
    await http.delete(path + '?version=2').expect(409);

    const detachedId = randomUUID();
    await uploads.uploadLocal(
      detachedId,
      { actorId: owner.id, sessionId: id },
      {
        buffer: binary,
        mimetype: 'image/png',
        originalname: 'detached.png',
        size: binary.length,
      },
    );
    await http
      .put(path)
      .send({
        ...initial,
        expectedVersion: 3,
        images: [img, { ...img, id: 'to-remove', uploadId: detachedId }],
      })
      .expect(200);
    await http
      .put(path)
      .send({ ...initial, expectedVersion: 4, images: [img] })
      .expect(200);
    await http.get(path + '/images/' + detachedId).expect(404);
    const detached = await db.productImageUpload.findUniqueOrThrow({ where: { id: detachedId } });
    expect(detached.cancelledAt).not.toBeNull();
    expect(detached.expiresAt.getTime()).toBeLessThan(Date.now() + 2 * 86_400_000);

    const data = {
      formDraftId: id,
      formDraftVersion: 5,
      mediaSessionId: id,
      idempotencyKey: randomUUID(),
      kind: 'JEWELRY',
      name: 'Silver fixture',
      slug: 'pf19-final',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      status: 'DRAFT',
      variants: [{ initialInventory: { warehouseId: warehouse.id, quantity: 0 } }],
      media: [{ mediaId: uploadId, staged: true }],
    };
    const products = '/api/v1/catalog/products';
    await http.post(products).set('x-test-role', 'other').send(data).expect(404);
    await http
      .post(products)
      .send({ ...data, media: [] })
      .expect(400);
    await http
      .post(products)
      .send({ ...data, formDraftVersion: 2 })
      .expect(409);
    const [saved, retried] = await Promise.all([
      http.post(products).send(data).expect(201),
      http.post(products).send(data).expect(201),
    ]);
    expect(saved.body).toEqual(retried.body);
    await http.get(formPreview + '?version=5').expect(404);
    const storefrontPreview = products + '/' + saved.body.id + '/storefront-preview';
    await http.get(storefrontPreview).set('x-test-role', 'anonymous').expect(401);
    await http.get(storefrontPreview).set('x-test-role', 'writer').expect(403);
    const detail = await http
      .get(storefrontPreview)
      .set('x-test-role', 'reader')
      .expect(200)
      .expect('Cache-Control', 'private, no-store')
      .expect('X-Robots-Tag', 'noindex, nofollow');
    expect(detail.body).toMatchObject({
      name: data.name,
      salePriceToman: 10_000,
      isAvailable: false,
      primaryMedia: { mimeType: 'image/png' },
      variants: [{ salePriceToman: 10_000 }],
    });
    await http.get('/api/v1/catalog/public/products/' + data.slug).expect(404);
    const publicListing = await http.get('/api/v1/catalog/public/products').expect(200);
    expect(publicListing.body.items).toEqual([]);

    expect(await db.product.count()).toBe(1);
    expect(await db.inventory.count()).toBe(1);
    expect(await db.inventoryMovement.count()).toBe(1);
    expect(await db.media.count()).toBe(1);
    expect((await http.get(path).expect(200)).body).toMatchObject({
      productId: saved.body.id,
      payload: {},
      images: [],
    });
    await http.get(imagePath).expect(404);
    await http
      .post(products)
      .send({ ...data, idempotencyKey: randomUUID() })
      .expect(409);

    const deletedPath = route + '/' + randomUUID();
    await http.put(deletedPath).send(initial).expect(200);
    await http
      .delete(deletedPath + '?version=1')
      .set('x-test-role', 'other')
      .expect(404);
    await http.delete(deletedPath + '?version=1').expect(204);
    await http.put(deletedPath).send(initial).expect(404);
    await http.get(deletedPath).expect(404);
    const expiredId = randomUUID();
    await http
      .put(route + '/' + expiredId)
      .send(initial)
      .expect(200);
    await db.productFormDraft.update({
      where: { id: expiredId },
      data: { expiresAt: new Date(0) },
    });
    await http.get(route + '/' + expiredId).expect(404);
    await http.get(route + '/' + expiredId + '/storefront-preview?version=1').expect(404);
    await drafts.pruneExpiredDrafts();
    expect(await db.productFormDraft.findUnique({ where: { id: expiredId } })).toBeNull();
  } finally {
    await app?.close();
    await close();
    await rm(storageRoot, { recursive: true, force: true });
  }
}, 60_000);
