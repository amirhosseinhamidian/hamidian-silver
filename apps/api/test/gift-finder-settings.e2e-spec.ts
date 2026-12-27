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
import { GiftFinderSort } from '../src/modules/catalog/dto/gift-finder-recommendations.dto';
import { PublicCatalogAvailability } from '../src/modules/catalog/dto/public-catalog-facets.dto';
import type { LocalMediaStorageService } from '../src/modules/catalog/local-media-storage.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { GuideService } from '../src/modules/guide/guide.service';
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
    const category = await db.category.create({ data: { name: 'Fixture', slug: 'fixture gift' } });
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
    const presetImage = await db.media.create({
      data: { storageKey: 'fixture/preset.webp', mimeType: 'image/webp', sizeBytes: 100 },
    });
    const presetMediaCategory = await db.category.create({
      data: {
        name: 'Gift preset media fixture',
        slug: 'gift-preset-media',
        imageId: presetImage.id,
      },
    });
    const introImage = await db.media.create({
      data: { storageKey: 'fixture/gift-intro.webp', mimeType: 'image/webp', sizeBytes: 100 },
    });
    const introCategory = await db.category.create({
      data: {
        name: 'Homepage gift fixture',
        slug: 'homepage-gift-fixture',
        imageId: introImage.id,
      },
    });
    await db.category.update({ where: { id: category.id }, data: { imageId: image.id } });
    const mediaUrls = new PublicMediaUrlService(
      new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test' }),
    );
    const catalog = new CatalogService(db, mediaUrls);
    const giftFinder = new GiftFinderSettingsService(db, mediaUrls, catalog);
    const module = await Test.createTestingModule({
      controllers: [SiteSettingsController, CatalogAttributesController],
      providers: [
        { provide: SiteSettingsService, useValue: {} },
        {
          provide: HomepageService,
          useValue: new HomepageService(
            db,
            catalog,
            mediaUrls,
            giftFinder,
            new GuideService(db, mediaUrls),
          ),
        },
        { provide: ContentPagesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: mediaUrls },
        {
          provide: GiftFinderSettingsService,
          useValue: giftFinder,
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
    const homepagePath = '/api/v1/site-settings/homepage';
    const publicHomepagePath = '/api/v1/site-settings/public/homepage';
    const homepage = {
      primaryHeroSlides: [],
      categoryIds: [],
      popularProductIds: [],
      featuredBrandIds: [],
      manufacturerCountriesEnabled: false,
      manufacturerCountryIds: [],
    };
    const giftFinderIntro = {
      enabled: true,
      title: 'هدیهٔ ویژه',
      description: 'پیشنهادهای فروشگاه',
      actionLabel: 'دیدن راهنما',
      desktopMediaId: introImage.id,
      mobileMediaId: presetImage.id,
    };
    await api
      .put(homepagePath)
      .set('x-test-role', 'reader')
      .send({ ...homepage, giftFinderIntro })
      .expect(403);
    await api
      .put(homepagePath)
      .set('x-test-role', 'writer')
      .send({ ...homepage, giftFinderIntro: [{ ...giftFinderIntro }] })
      .expect(400);
    await api
      .put(homepagePath)
      .set('x-test-role', 'writer')
      .send({ ...homepage, giftFinderIntro: { ...giftFinderIntro, enabled: 'true' } })
      .expect(400);
    await api
      .put(homepagePath)
      .set('x-test-role', 'writer')
      .send({ ...homepage, giftFinderIntro })
      .expect(200);
    await api.put(homepagePath).set('x-test-role', 'writer').send(homepage).expect(200);
    const publicHomepage = await api.get(publicHomepagePath).expect(200);
    expect(publicHomepage.body.giftFinderIntro).toMatchObject({
      title: giftFinderIntro.title,
      desktopMedia: { url: 'https://media.example.test/fixture/gift-intro.webp' },
      mobileMedia: { url: 'https://media.example.test/fixture/preset.webp' },
      presets: expect.arrayContaining([expect.objectContaining({ slug: 'mother' })]),
    });
    expect(publicHomepage.body.giftFinderIntro).not.toHaveProperty('desktopMediaId');
    expect(publicHomepage.body.giftFinderIntro.desktopMedia).not.toHaveProperty('id');
    await api
      .put(homepagePath)
      .set('x-test-role', 'writer')
      .send({
        ...homepage,
        giftFinderIntro: { ...giftFinderIntro, enabled: false, mobileMediaId: null },
      })
      .expect(200);
    expect((await api.get(publicHomepagePath).expect(200)).body.giftFinderIntro).toBeNull();
    const settings = '/api/v1/site-settings/gift-finder';
    const publicSettings = '/api/v1/site-settings/public/gift-finder';
    const recommendations = `${publicSettings}/recommendations`;
    const recommended = await api
      .post(recommendations)
      .send({ recipient: 'women', minBudget: 10_000, budget: 10_000 })
      .expect(200);
    expect(recommended.headers['cache-control']).toBe('no-store');
    expect(recommended.body).toMatchObject({
      total: 1,
      items: [{ id: product.id, matchedPriceToman: 10_000, section: 'best', match: 'matched' }],
    });
    await api.post(recommendations).send({}).expect(200);
    await api.post(recommendations).send([]).expect(400);
    await api.post(recommendations).expect(400);
    await api
      .post(recommendations)
      .send({ categories: [category.slug] })
      .expect(200);
    await api
      .post(recommendations)
      .send({ categories: ['missing'] })
      .expect(400);
    await api.post(recommendations).send({ minBudget: 2, budget: 1 }).expect(400);
    await api.post(recommendations).send({ budget: '10000' }).expect(400);
    const published = await api.get(publicSettings).expect(200);
    expect(published.body.options.recipient).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: 'recipient:mother' }),
        expect.objectContaining({ value: 'women' }),
      ]),
    );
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
      presets: [
        {
          slug: 'fixture-mother',
          title: 'هدیه برای مادر',
          enabled: true,
          order: 0,
          recipient: 'recipient:mother',
          category: category.slug,
          minToman: 8_000,
          maxToman: 10_000,
          mediaId: presetImage.id,
        },
        {
          slug: 'fixture-father',
          title: 'هدیه برای پدر',
          enabled: false,
          order: 1,
          recipient: 'recipient:father',
        },
        { slug: 'fixture-pause', title: 'مسیر خاموش', enabled: false, order: 2, maxToman: 10_000 },
      ],
    };
    await api.put(settings).set('x-test-role', 'reader').send(payload).expect(403);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({
        ...payload,
        presets: [{ ...payload.presets[0], category: presetMediaCategory.slug, style: 'minimal' }],
      })
      .expect(400);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({ ...payload, presets: [payload.presets[0], payload.presets[0]] })
      .expect(400);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({ ...payload, presets: [{ ...payload.presets[0], maxToman: '10000' }] })
      .expect(400);
    await api
      .put(settings)
      .set('x-test-role', 'writer')
      .send({ ...payload, presets: [{ ...payload.presets[0], recipient: 'recipient:missing' }] })
      .expect(400);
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
    await media.removeCategoryImage(presetMediaCategory.id);
    await media.removeCategoryImage(introCategory.id);
    expect(await db.media.findUnique({ where: { id: image.id } })).toMatchObject({
      deletedAt: null,
    });
    expect(storage.delete).not.toHaveBeenCalled();
    expect(await db.media.findUnique({ where: { id: presetImage.id } })).toMatchObject({
      deletedAt: null,
    });
    expect(await db.media.findUnique({ where: { id: introImage.id } })).toMatchObject({
      deletedAt: null,
    });
    const after = await api.get(publicSettings).expect(200);
    expect(after.body.presets).toEqual([
      {
        slug: 'fixture-mother',
        title: 'هدیه برای مادر',
        recipient: 'recipient:mother',
        category: category.slug,
        minToman: 8_000,
        maxToman: 10_000,
        media: {
          id: presetImage.id,
          url: 'https://media.example.test/fixture/preset.webp',
          altText: null,
          mimeType: 'image/webp',
        },
      },
    ]);
    await api.post(recommendations).send({ recipient: 'recipient:father' }).expect(400);
    expect(after.body.options.recipient.map(({ value }: { value: string }) => value)).not.toContain(
      'recipient:father',
    );
    await db.category.update({ where: { id: category.id }, data: { isActive: false } });
    const dormantPublic = await api.get(publicSettings).expect(200);
    expect(dormantPublic.body.presets).toEqual([]);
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

it('ranks the full buyable set and keeps variant, stock, price and section boundaries', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const root = await db.category.create({ data: { name: 'Root', slug: 'fixture-root' } });
    const child = await db.category.create({
      data: { name: 'Child', slug: 'fixture-child', parentId: root.id },
    });
    const second = await db.category.create({
      data: { name: 'Second', slug: 'fixture-second' },
    });
    const main =
      (await db.warehouse.findFirst({ where: { isDefault: true } })) ??
      (await db.warehouse.create({
        data: { name: 'Checkout', code: 'GIFT-CHECKOUT', isDefault: true },
      }));
    const other = await db.warehouse.create({ data: { name: 'Other', code: 'GIFT-OTHER' } });
    const makeProduct = (
      slug: string,
      categoryId = child.id,
      salePriceToman: number | null = 120_000,
    ) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman,
          createdAt: new Date('2026-01-01T00:00:00Z'),
          categories: { create: { categoryId } },
        },
      });
    const makeVariant = (
      productId: string,
      sku: string,
      salePriceToman: number | null,
      warehouseId = main.id,
      reserved = 0,
    ) =>
      db.productVariant.create({
        data: {
          productId,
          sku,
          salePriceToman,
          inventories: { create: { warehouseId, onHand: 3, reserved } },
        },
      });

    const direct = await makeProduct('direct');
    const exact = await makeVariant(direct.id, 'exact-gift', 100_000);
    await makeVariant(direct.id, 'inherit-gift', null);
    const mapped = await makeProduct('mapped', second.id);
    await makeVariant(mapped.id, 'mapped-gift', 110_000);
    const alternate = await makeProduct('alternate');
    await makeVariant(alternate.id, 'alternate-gift', 105_000);
    const split = await makeProduct('split');
    await makeVariant(split.id, 'under', 90_000);
    await makeVariant(split.id, 'over', 115_000);
    const wrongWarehouse = await makeProduct('other-warehouse');
    const wrongWarehouseVariant = await makeVariant(
      wrongWarehouse.id,
      'other-warehouse',
      100_000,
      other.id,
    );
    await db.inventory.create({
      data: {
        warehouseId: main.id,
        variantId: wrongWarehouseVariant.id,
        onHand: 3,
        reserved: 3,
      },
    });
    const missingPrice = await makeProduct('missing-price', child.id, null);
    await makeVariant(missingPrice.id, 'missing-price', null);
    const component = await makeProduct('component');
    const componentVariant = await makeVariant(component.id, 'component', 200_000);
    const bundle = await makeProduct('bundle');
    await db.product.update({ where: { id: bundle.id }, data: { purchaseMode: 'COMPOSITE' } });
    const bundleVariant = await db.productVariant.create({
      data: {
        productId: bundle.id,
        sku: 'bundle',
        salePriceToman: 100_000,
        inventoryMode: 'COMPONENTS',
        bundleComponents: { create: { quantity: 2, componentVariantId: componentVariant.id } },
      },
    });
    await db.catalogMerchandisingEntry.create({
      data: {
        productId: bundle.id,
        enabled: true,
        pinned: true,
        startsAt: new Date('2020-01-01T00:00:00Z'),
        endsAt: new Date('2040-01-01T00:00:00Z'),
      },
    });
    const outside = await makeProduct('outside');
    await db.productCategory.deleteMany({ where: { productId: outside.id } });
    await makeVariant(outside.id, 'outside', 100_000);

    const attrs = new CatalogAttributesService(db);
    const style = (await attrs.listDefinitions()).find(({ code }) => code === 'gift-style')!;
    const { code, version, ...config } = style;
    const updated = await attrs.updateDefinition(code, {
      ...config,
      expectedVersion: version,
      categoryIds: [root.id, second.id],
      legacyMappings: [{ legacyValue: 'classic fixture', value: { optionCodes: ['classic'] } }],
    });
    const assignment = { definitionVersion: updated.version, expectedRevision: 0 };
    await attrs.setProductValue(direct.id, code, {
      ...assignment,
      value: { optionCodes: ['minimal', 'classic'] },
    });
    await attrs.setProductValue(mapped.id, code, {
      ...assignment,
      legacyValue: 'classic fixture',
    });
    await attrs.setProductValue(alternate.id, code, {
      ...assignment,
      value: { optionCodes: ['classic'] },
    });
    for (let index = 0; index < 14; index++) {
      const item = await makeProduct(`neutral-${index}`);
      await makeVariant(item.id, `neutral-${index}`, 80_000 + index * 100);
      await db.product.update({
        where: { id: item.id },
        data: { createdAt: new Date('2026-02-01T00:00:00Z') },
      });
    }

    const catalog = new CatalogService(db, new PublicMediaUrlService(new ConfigService()));
    const categoryIds = [root.id, second.id];
    const query = { categoryIds, budget: 120_000, styles: ['minimal', 'classic'] };
    const first = await catalog.searchGiftFinder(query);
    const next = await catalog.searchGiftFinder({ ...query, page: 2 });
    expect(first).toMatchObject({ total: 19, totalPages: 2, suggestedBudget: null });
    expect(
      first.items
        .slice(0, 3)
        .map(({ id }) => id)
        .sort(),
    ).toEqual([direct.id, alternate.id, mapped.id].sort());
    expect(first.items[2].id).toBe(mapped.id);
    expect(first.items.find(({ id }) => id === direct.id)).toMatchObject({
      matchedVariantId: exact.id,
      matchedPriceToman: 100_000,
      defaultSalePriceToman: 120_000,
      match: 'matched',
      section: 'best',
      reasons: [{ group: 'style', match: 'direct' }],
    });
    expect(first.items[2]).toMatchObject({ reasons: [{ match: 'mapped', label: 'کلاسیک' }] });
    expect(first.items[3]).toMatchObject({ id: bundle.id, match: 'nearby', reasons: [] });
    const all = [...first.items, ...next.items];
    expect(new Set(all.map(({ id }) => id)).size).toBe(19);
    expect(all.filter(({ section }) => section === 'economical')).toHaveLength(4);
    expect(all.filter(({ section }) => section === 'other')).toHaveLength(11);
    expect(all.map(({ id }) => id)).not.toContain(wrongWarehouse.id);
    const descending = await catalog.searchGiftFinder({
      ...query,
      sort: GiftFinderSort.PRICE_DESC,
    });
    expect(descending.items.slice(0, 8)).toEqual(first.items.slice(0, 8));
    const otherPrices = descending.items.slice(8).map(({ matchedPriceToman }) => matchedPriceToman);
    expect(otherPrices).toEqual([...otherPrices].sort((a, b) => b - a));

    const addStyle = { code, definitionVersion: updated.version, optionCode: 'minimal' };
    const [preview] = await attrs.assignGiftOption({
      ...addStyle,
      preview: true,
      products: [{ productId: mapped.id }],
    });
    expect(
      await attrs.assignGiftOption({
        ...addStyle,
        preview: false,
        products: [{ productId: mapped.id, expectedRevision: preview.revision }],
      }),
    ).toMatchObject([{ status: 'saved' }]);
    const classic = await catalog.searchGiftFinder({ ...query, styles: ['classic'] });
    const minimal = await catalog.searchGiftFinder({ ...query, styles: ['minimal'] });
    expect(classic.items.find(({ id }) => id === mapped.id)?.reasons).toMatchObject([
      { match: 'mapped', label: 'کلاسیک' },
    ]);
    expect(minimal.items.find(({ id }) => id === mapped.id)?.reasons).toMatchObject([
      { match: 'direct' },
    ]);

    const equality = { categoryIds, minBudget: 100_000, budget: 100_000 };
    const equal = await catalog.searchGiftFinder(equality);
    expect(equal.total).toBe(2);
    expect(equal.items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ matchedVariantId: exact.id, match: 'neutral' }),
        expect.objectContaining({ matchedVariantId: bundleVariant.id, availableQuantity: 1 }),
      ]),
    );
    await db.product.update({ where: { id: component.id }, data: { status: 'DRAFT' } });
    expect(await catalog.searchGiftFinder(equality)).toMatchObject({ total: 1 });
    expect(await catalog.getPublicProduct(wrongWarehouse.slug, true)).toMatchObject({
      variants: [{ availableQuantity: 3, checkoutAvailableQuantity: 0 }],
    });
    const open = await catalog.searchGiftFinder({ categoryIds });
    expect(open.total).toBe(18);
    expect(await catalog.searchGiftFinder({ categoryIds, budget: 70_000 })).toMatchObject({
      total: 0,
      items: [],
      suggestedBudget: 80_000,
    });
    expect(await catalog.searchGiftFinder({ ...query, page: 3 })).toMatchObject({
      total: 18,
      items: [],
      suggestedBudget: null,
    });
    await db.inventory.updateMany({ where: { variantId: exact.id }, data: { reserved: 3 } });
    await db.productVariant.update({ where: { id: exact.id }, data: { salePriceToman: 130_000 } });
    expect(await catalog.getPublicProduct(direct.slug, true)).toMatchObject({
      variants: expect.arrayContaining([
        expect.objectContaining({
          id: exact.id,
          salePriceToman: 130_000,
          checkoutAvailableQuantity: 0,
        }),
      ]),
    });
  } finally {
    await close();
  }
}, 30_000);
