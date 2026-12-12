import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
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
import { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jR4kAAAAASUVORK5CYII=',
  'base64',
);

it('enforces gallery capacity and replaces only the selected product attachment, preserving shared SEO media', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const root = await mkdtemp(join(tmpdir(), 'pf12-test-media-'));
  let app: INestApplication<App> | undefined;
  try {
    const config = new ConfigService({
      MEDIA_STORAGE_ROOT: root,
      MEDIA_PUBLIC_BASE_URL: 'https://media.example.test/media',
    });
    const publicMedia = new PublicMediaUrlService(config);
    const mediaService = new CatalogMediaService(
      db,
      new LocalMediaStorageService(config),
      publicMedia,
    );
    const actor = await db.user.create({ data: { phone: '+989000000020' } });
    const product = await db.product.create({
      data: { name: 'Silver gallery', slug: 'pf12-gallery' },
    });
    const module = await Test.createTestingModule({
      controllers: [CatalogController],
      providers: [
        { provide: CatalogService, useValue: new CatalogService(db, publicMedia) },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogMediaService, useValue: mediaService },
        { provide: PublicMediaUrlService, useValue: publicMedia },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      req.auth = {
        userId: actor.id,
        phone: actor.phone,
        sessionId: actor.id,
        roleCodes: [],
        permissionCodes: [
          req.header('x-test-role') === 'reader'
            ? PERMISSION_CODES.CATALOG_READ
            : PERMISSION_CODES.CATALOG_WRITE,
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

    const api = request(app.getHttpServer());
    const gallery = `/api/v1/catalog/products/${product.id}/media`;
    const first = (
      await api
        .post(gallery)
        .field('altText', 'نمای روبه‌رو')
        .attach('file', png, 'front.png')
        .expect(201)
    ).body;
    const original = await db.media.findUniqueOrThrow({ where: { id: first.id } });
    await db.product.update({ where: { id: product.id }, data: { seoOgMediaId: original.id } });
    const additional = await db.media.createManyAndReturn({
      data: Array.from({ length: 10 }, (_, index) => ({
        storageKey: `test/catalog-${index}.png`,
        mimeType: 'image/png',
        sizeBytes: png.length,
      })),
    });
    await db.productMedia.createMany({
      data: additional.map(({ id }, index) => ({
        productId: product.id,
        mediaId: id,
        sortOrder: index + 1,
      })),
    });

    const concurrent = await Promise.all(
      ['more-a.png', 'more-b.png'].map((name) => api.post(gallery).attach('file', png, name)),
    );
    expect(concurrent.map(({ status }) => status).sort()).toEqual([201, 400]);
    expect(await db.productMedia.count({ where: { productId: product.id } })).toBe(12);
    const replace = `${gallery}/${first.id}`;
    await api
      .post(replace)
      .set('x-test-role', 'reader')
      .attach('file', png, 'replacement.png')
      .expect(403);
    await api
      .post(replace)
      .attach('file', Buffer.from('not an image'), {
        filename: 'invalid.png',
        contentType: 'image/png',
      })
      .expect(400);
    expect(
      await db.productMedia.findUnique({
        where: { productId_mediaId: { productId: product.id, mediaId: first.id } },
      }),
    ).toMatchObject({ isPrimary: true, sortOrder: 0 });

    const image = (await api.post(replace).attach('file', png, 'replacement.png').expect(201)).body;
    expect(image).toMatchObject({
      isPrimary: true,
      sortOrder: 0,
      altText: 'نمای روبه‌رو',
      originalName: 'replacement.png',
    });
    expect(image.id).not.toBe(first.id);
    expect(await db.productMedia.count({ where: { productId: product.id } })).toBe(12);
    expect(await db.productMedia.count({ where: { productId: product.id, isPrimary: true } })).toBe(
      1,
    );
    expect(await db.media.findUnique({ where: { id: first.id } })).toMatchObject({
      deletedAt: null,
    });
    expect(await db.product.findUnique({ where: { id: product.id } })).toMatchObject({
      seoOgMediaId: first.id,
    });
    expect(await readFile(join(root, original.storageKey))).toEqual(png);
    await api.post(replace).attach('file', png, 'duplicate-replace.png').expect(404);

    const replacement = await db.media.findUniqueOrThrow({ where: { id: image.id } });
    const again = (
      await api.post(`${gallery}/${image.id}`).attach('file', png, 'newest.png').expect(201)
    ).body;
    expect(again).toMatchObject({ isPrimary: true, sortOrder: 0, altText: 'نمای روبه‌رو' });
    expect(await db.media.findUnique({ where: { id: image.id } })).toMatchObject({
      deletedAt: expect.any(Date),
    });
    await expect(readFile(join(root, replacement.storageKey))).rejects.toMatchObject({
      code: 'ENOENT',
    });

    const createPayload = {
      name: 'Too many images',
      slug: 'pf12-overflow',
      kind: 'JEWELRY',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      variants: [{}],
    };
    await api
      .post('/api/v1/catalog/products')
      .send({
        ...createPayload,
        media: [...additional, original, replacement, { id: again.id }].map(({ id }) => ({
          mediaId: id,
        })),
      })
      .expect(400);
    await api
      .post('/api/v1/catalog/products')
      .send({ ...createPayload, media: [null] })
      .expect(400);
    expect(await db.product.count({ where: { slug: 'pf12-overflow' } })).toBe(0);
  } finally {
    await app?.close();
    await close();
    await rm(root, { force: true, recursive: true });
  }
});
