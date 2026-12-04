import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogAttributesController } from '../src/modules/catalog/catalog-attributes.controller';
import { CatalogAttributesService } from '../src/modules/catalog/catalog-attributes.service';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicCatalogAvailability } from '../src/modules/catalog/dto/public-catalog-facets.dto';
import type { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { ContentPagesService } from '../src/modules/site-settings/content-pages.service';
import { GiftFinderSettingsService } from '../src/modules/site-settings/gift-finder-settings.service';
import { HomepageService } from '../src/modules/site-settings/homepage.service';
import { SiteSettingsController } from '../src/modules/site-settings/site-settings.controller';
import { SiteSettingsService } from '../src/modules/site-settings/site-settings.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('protects settings publication and adds registry values only after a valid preview', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000001' } });
    const category = await db.category.create({ data: { name: 'Fixture', slug: 'fixture-gift' } });
    const product = await db.product.create({
      data: {
        name: 'Fixture',
        slug: 'fixture-gift-product',
        status: 'ACTIVE',
        salePriceToman: 10_000,
        categories: { create: { categoryId: category.id } },
      },
    });
    const warehouse =
      (await db.warehouse.findFirst({ where: { isDefault: true } })) ??
      (await db.warehouse.create({
        data: { name: 'Fixture', code: 'gift-fixture', isDefault: true },
      }));
    await db.productVariant.create({
      data: {
        productId: product.id,
        sku: 'gift-fixture',
        inventories: {
          create: { warehouseId: warehouse.id, onHand: 1 },
        },
      },
    });
    const attrs = new CatalogAttributesService(db);
    const current = (await attrs.listDefinitions()).find(({ code }) => code === 'gift-recipient');
    if (!current) throw new Error('Expected the gift-recipient seed migration.');
    const { code, version, ...config } = current;
    const updated = await attrs.updateDefinition(code, {
      ...config,
      categoryIds: [category.id],
      expectedVersion: version,
    });
    await attrs.setProductValue(product.id, code, {
      expectedRevision: 0,
      definitionVersion: updated.version,
      value: { optionCodes: ['father'] },
    });
    const legacy = await attrs.createDefinition({
      ...config,
      code: 'intended-for',
      categoryIds: [category.id],
      options: [{ code: 'women', label: 'بانوان' }],
    });
    await attrs.setProductValue(product.id, legacy.code, {
      expectedRevision: 0,
      definitionVersion: legacy.version,
      value: { optionCodes: ['women'] },
    });
    const image = await db.media.create({
      data: {
        storageKey: 'fixture/gift.webp',
        mimeType: 'image/webp',
        sizeBytes: 100,
      },
    });
    await db.category.update({ where: { id: category.id }, data: { imageId: image.id } });
    const mediaUrls = new PublicMediaUrlService(new ConfigService());
    const module = await Test.createTestingModule({
      controllers: [SiteSettingsController, CatalogAttributesController],
      providers: [
        { provide: SiteSettingsService, useValue: {} },
        { provide: HomepageService, useValue: {} },
        { provide: ContentPagesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: mediaUrls },
        {
          provide: GiftFinderSettingsService,
          useValue: new GiftFinderSettingsService(db, mediaUrls),
        },
        { provide: CatalogAttributesService, useValue: attrs },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role === 'reader' || role === 'writer') {
        req.auth = {
          userId: actor.id,
          phone: actor.phone,
          sessionId: actor.id,
          roleCodes: [],
          permissionCodes:
            role === 'reader'
              ? [PERMISSION_CODES.SETTINGS_READ]
              : [
                  PERMISSION_CODES.SETTINGS_READ,
                  PERMISSION_CODES.SETTINGS_WRITE,
                  PERMISSION_CODES.CATALOG_WRITE,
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
    await app.init();

    const api = request(app.getHttpServer());
    const settings = '/api/v1/site-settings/gift-finder';
    const publicSettings = '/api/v1/site-settings/public/gift-finder';
    const published = await api.get(publicSettings).expect(200);
    expect(published.body.options.recipient).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'recipient:mother' }),
        expect.objectContaining({ value: 'women' }),
      ]),
    );
    const catalog = new CatalogService(db, mediaUrls);
    await expect(
      catalog.searchPublicCatalog({
        checkoutStockOnly: true,
        availability: PublicCatalogAvailability.IN_STOCK,
        minPriceToman: 1,
        maxPriceToman: 10_000,
        attributes: [{ code: 'intended-for', values: ['women'] }],
      }),
    ).resolves.toMatchObject({ total: 1, items: [{ id: product.id }] });
    expect(published.body).not.toHaveProperty('revision');
    await api.get(settings).expect(401);
    const original = await api.get(settings).set('x-test-role', 'reader').expect(200);
    const payload = {
      ...original.body.configuration,
      expectedRevision: original.body.revision,
      options: [
        { group: 'recipient', value: 'recipient:father', enabled: false },
        { group: 'category', value: category.id, enabled: true, mediaId: image.id },
        { group: 'style', value: 'minimal', enabled: true, categoryIds: [category.id] },
      ],
    };
    await api.put(settings).set('x-test-role', 'reader').send(payload).expect(403);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({
        ...payload,
        options: [{ group: 'recipient', value: 'unknown', enabled: true }],
      })
      .expect(400);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({ ...payload, enabled: 'false' })
      .expect(400);
    await api.put(settings).set('x-test-role', 'writer').send(payload).expect(200);
    await api.put(settings).set('x-test-role', 'writer').send(payload).expect(409);
    const storage = { delete: jest.fn() };
    const media = new CatalogMediaService(
      db,
      storage as unknown as LocalMediaStorageService,
      mediaUrls,
    );
    await media.removeCategoryImage(category.id);
    expect(await db.media.findUnique({ where: { id: image.id } })).toMatchObject({
      deletedAt: null,
    });
    expect(storage.delete).not.toHaveBeenCalled();
    const after = await api.get(publicSettings).expect(200);
    expect(after.body.options.recipient.map(({ value }: { value: string }) => value)).not.toContain(
      'recipient:father',
    );
    await db.category.update({ where: { id: category.id }, data: { isActive: false } });
    const dormantPublic = await api.get(publicSettings).expect(200);
    expect(
      dormantPublic.body.options.style.map(({ value }: { value: string }) => value),
    ).not.toContain('minimal');
    const dormantAdmin = await api.get(settings).set('x-test-role', 'writer').expect(200);
    expect(dormantAdmin.body.configuration.options).toEqual(payload.options);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({
        ...dormantAdmin.body.configuration,
        expectedRevision: dormantAdmin.body.revision,
      })
      .expect(200);
    await db.category.update({
      where: { id: category.id },
      data: { isActive: true, slug: 'fixture-gift-renamed' },
    });
    const restored = await api.get(publicSettings).expect(200);
    expect(restored.body.options.category).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'fixture-gift-renamed', categoryId: category.id }),
      ]),
    );
    expect(restored.body.options.style).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'minimal', categoryIds: [category.id] }),
      ]),
    );

    const assignment = '/api/v1/catalog/gift-attribute-assignments';
    const selection = {
      preview: true,
      code,
      definitionVersion: updated.version,
      optionCode: 'mother',
      products: [{ productId: product.id }],
    };
    await api.post(assignment).set('x-test-role', 'reader').send(selection).expect(403);
    await api
      .post(assignment)
      .set('x-test-role', 'writer')
      .send({ ...selection, preview: false })
      .expect(400);
    const preview = await api
      .post(assignment)
      .set('x-test-role', 'writer')
      .send(selection)
      .expect(201);
    expect(preview.body).toEqual([{ productId: product.id, revision: 1, status: 'ready' }]);
    expect(
      await db.catalogProductAttributeValue.count({
        where: { productId: product.id, attributeCode: code },
      }),
    ).toBe(1);

    const change = {
      ...selection,
      preview: false,
      products: [{ productId: product.id, expectedRevision: 1 }],
    };
    const saved = await api.post(assignment).set('x-test-role', 'writer').send(change).expect(201);
    expect(saved.body).toEqual([{ productId: product.id, revision: 2, status: 'saved' }]);
    const replay = await api.post(assignment).set('x-test-role', 'writer').send(change).expect(201);
    expect(replay.body).toEqual([{ productId: product.id, revision: 2, status: 'unchanged' }]);
    const values = await db.catalogProductAttributeValue.findMany({
      where: { productId: product.id, attributeCode: code },
      orderBy: { revision: 'asc' },
      select: { value: true },
    });
    expect(values).toEqual([
      { value: { optionCodes: ['father'] } },
      { value: { optionCodes: ['father', 'mother'] } },
    ]);
  } finally {
    await app?.close();
    await close();
  }
}, 30_000);
