import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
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
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { ContentPagesService } from '../src/modules/site-settings/content-pages.service';
import { GiftFinderSettingsService } from '../src/modules/site-settings/gift-finder-settings.service';
import { HomepageService } from '../src/modules/site-settings/homepage.service';
import { SiteSettingsController } from '../src/modules/site-settings/site-settings.controller';
import { SiteSettingsService } from '../src/modules/site-settings/site-settings.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('validates product form gift choices, restores their revisions, and ranks using the saved data', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let app: INestApplication<App> | undefined;
  try {
    const root = await db.category.create({ data: { name: 'Root', slug: 'fixture-gift-root' } });
    const child = await db.category.create({
      data: { name: 'Child', slug: 'fixture-gift-child', parentId: root.id },
    });
    const unrelated = await db.category.create({
      data: { name: 'Other', slug: 'fixture-gift-other' },
    });
    const galleryImage = await db.media.create({
      data: { storageKey: 'fixture/pf04-gifts.png', mimeType: 'image/png', sizeBytes: 240 },
    });
    const actor = await db.user.create({ data: { phone: '+989000000004' } });
    const warehouse =
      (await db.warehouse.findFirst({ where: { isDefault: true } })) ??
      (await db.warehouse.create({ data: { name: 'Fixture', code: 'PF04', isDefault: true } }));
    const registry = new CatalogAttributesService(db);
    const codes = ['gift-recipient', 'gift-occasion', 'gift-style'];
    const definitions = (await registry.listDefinitions()).filter(({ code }) =>
      codes.includes(code),
    );
    const revisions = new Map<string, number>();
    for (const { code, version, ...config } of definitions) {
      const current = await registry.updateDefinition(code, {
        ...config,
        categoryIds: [root.id, unrelated.id],
        expectedVersion: version,
      });
      revisions.set(code, current.version);
    }
    const legacy = await registry.createDefinition({
      code: 'intended-for',
      label: 'مخاطب قدیمی',
      kind: 'SELECT',
      unit: 'NONE',
      source: 'MANUAL',
      isActive: true,
      sortOrder: 1,
      categoryIds: [root.id],
      excludedCategoryIds: [],
      options: [{ code: 'women', label: 'بانوان' }],
      legacyMappings: [],
    });
    const config = {
      enabled: true,
      budgetBands: [],
      priorities: [],
      presets: [],
      options: [
        { group: 'recipient', value: 'recipient:father', enabled: false },
        { group: 'style', value: 'classic', enabled: true, categoryIds: [root.id] },
      ],
    };
    await db.siteSettings.upsert({
      where: { id: 'site' },
      create: { giftFinderConfiguration: config },
      update: { giftFinderConfiguration: config },
    });
    const media = new PublicMediaUrlService(
      new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test' }),
    );
    const catalog = new CatalogService(db, media, registry);
    const gift = new GiftFinderSettingsService(db, media, catalog);
    const module = await Test.createTestingModule({
      controllers: [CatalogController, CatalogAttributesController, SiteSettingsController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogAttributesService, useValue: registry },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
        { provide: GiftFinderSettingsService, useValue: gift },
        { provide: ContentPagesService, useValue: {} },
        { provide: HomepageService, useValue: {} },
        { provide: SiteSettingsService, useValue: {} },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      if (role === 'catalog' || role === 'reader') {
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
    await app.init();
    const api = request(app.getHttpServer());
    const products = '/api/v1/catalog/products';
    const publicOptions = '/api/v1/site-settings/public/gift-finder';
    const recommendations = `${publicOptions}/recommendations`;
    const fixture = {
      kind: 'JEWELRY',
      name: 'Gift fixture',
      slug: 'gift-form-product',
      sizeMode: 'NONE',
      status: 'ACTIVE',
      idempotencyKey: randomUUID(),
      salePriceToman: 100_000,
      categoryIds: [child.id],
      media: [{ mediaId: galleryImage.id }],
      variants: [
        { sku: 'PF04-GIFT', initialInventory: { warehouseId: warehouse.id, quantity: 1 } },
      ],
    };
    const choices = (code: string, optionCodes: string[], expectedRevision = 0) => ({
      code,
      definitionVersion: revisions.get(code),
      expectedRevision,
      value: { optionCodes },
    });
    const giftValues = [
      choices('gift-recipient', ['mother', 'friend']),
      choices('gift-occasion', ['birthday', 'wedding']),
      choices('gift-style', ['minimal', 'classic']),
      {
        code: legacy.code,
        definitionVersion: legacy.version,
        expectedRevision: 0,
        value: { optionCode: 'women' },
      },
    ];
    await api.post(products).send(fixture).expect(401);
    await api.post(products).set('x-test-role', 'reader').send(fixture).expect(403);
    const options = (await api.get(publicOptions).set('x-test-role', 'catalog').expect(200)).body
      .options;
    expect(options.recipient).not.toContainEqual(
      expect.objectContaining({ value: 'recipient:father' }),
    );
    expect(options.style).toContainEqual(
      expect.objectContaining({ value: 'classic', categoryIds: [root.id] }),
    );
    for (const invalid of [
      { typedAttributes: [choices('gift-recipient', ['father'])] },
      { typedAttributes: [choices('gift-occasion', ['unknown'])] },
      { categoryIds: [unrelated.id], typedAttributes: [choices('gift-style', ['classic'])] },
    ]) {
      await api
        .post(products)
        .set('x-test-role', 'catalog')
        .send({ ...fixture, ...invalid })
        .expect(400);
    }
    expect(await db.product.findUnique({ where: { slug: fixture.slug } })).toBeNull();
    await api
      .post(products)
      .set('x-test-role', 'catalog')
      .send({
        ...fixture,
        slug: 'gift-form-unlabelled',
        idempotencyKey: randomUUID(),
        variants: [{ sku: 'PF04-NO-GIFTS', initialInventory: { quantity: 0 } }],
      })
      .expect(201);
    const created = (
      await api
        .post(products)
        .set('x-test-role', 'catalog')
        .send({ ...fixture, typedAttributes: giftValues })
        .expect(201)
    ).body;
    const path = `${products}/${created.id}`;
    const read = () =>
      api
        .get(`${path}/typed-attributes?includeOutOfScope=true`)
        .set('x-test-role', 'catalog')
        .expect(200);
    const fields = (await read()).body;
    for (const { code, value } of giftValues) {
      expect(fields).toContainEqual(
        expect.objectContaining({
          definition: expect.objectContaining({ code }),
          value: 'optionCodes' in value ? { optionCodes: [...value.optionCodes].sort() } : value,
          revision: 1,
        }),
      );
    }

    const ranked = await api
      .post(recommendations)
      .send({
        recipient: 'recipient:friend',
        occasion: 'wedding',
        styles: ['classic'],
        categories: [root.slug],
        minBudget: 100_000,
        budget: 100_000,
      })
      .expect(200);
    expect(ranked.body.items[0]).toMatchObject({
      id: created.id,
      match: 'matched',
      matchedPriceToman: 100_000,
      reasons: expect.arrayContaining(
        ['recipient', 'occasion', 'style'].map((group) =>
          expect.objectContaining({ group, match: 'direct' }),
        ),
      ),
    });

    await db.siteSettings.update({
      where: { id: 'site' },
      data: {
        giftFinderConfiguration: {
          ...config,
          options: [
            ...config.options,
            { group: 'recipient', value: 'recipient:friend', enabled: false },
          ],
        },
      },
    });
    await api
      .patch(path)
      .set('x-test-role', 'catalog')
      .send({
        typedAttributes: [choices('gift-recipient', ['mother', 'friend', 'colleague'], 1)],
      })
      .expect(200);
    expect((await read()).body).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          definition: expect.objectContaining({ code: 'gift-recipient' }),
          value: { optionCodes: ['colleague', 'friend', 'mother'] },
          revision: 2,
        }),
        expect.objectContaining({
          definition: expect.objectContaining({ code: legacy.code }),
          value: { optionCode: 'women' },
          revision: 1,
        }),
      ]),
    );
    const publicProduct = (
      await api.get(`/api/v1/catalog/public/products/${fixture.slug}`).expect(200)
    ).body;
    expect(publicProduct.attributes).toEqual([]);
    expect(
      publicProduct.typedAttributes.every(
        (item: { showOnProductPage?: boolean }) => !item.showOnProductPage,
      ),
    ).toBe(true);
  } finally {
    try {
      await app?.close();
    } finally {
      await close();
    }
  }
}, 60000);
