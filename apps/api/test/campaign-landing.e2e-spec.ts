import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';

import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignOperationsCenterService } from '../src/modules/campaigns/campaign-operations-center.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { FestivalDesignService } from '../src/modules/campaigns/festival-design.service';
import type { FestivalDesignDto } from '../src/modules/campaigns/dto/festival-design.dto';
import type { CampaignLandingDraftDto } from '../src/modules/campaigns/dto/campaign-landing.dto';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('saves the festival and its public identity together while preserving the saved collection', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const media = new PublicMediaUrlService(new ConfigService());
    const catalog = new CatalogService(db, media);
    const festivals = new FestivalDesignService(db, catalog, media);
    const landings = new CampaignLandingsService(db, catalog, media, festivals);
    const campaigns = new CampaignsService(db, media, landings);
    const owner = await db.user.create({ data: { phone: '+982100002525' } });
    const now = new Date(Math.floor(Date.now() / 60_000) * 60_000 - 60_000);
    const draft = {
      kind: 'FESTIVAL' as const,
      slug: 'mcr-festival-t25',
      name: 'نام داخلی',
      message: 'متن بنر',
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      startsTehran: formatTehranDate(now),
      endsTehran: formatTehranDate(new Date(now.getTime() + 3_600_000)),
      budgetToman: 0,
      bannerEnabled: true,
      bannerPriority: 0,
      ctaPath: '/',
      ctaLabel: 'مشاهده جشنواره',
    };
    const festivalPage = {
      slug: draft.slug,
      seoMode: 'RECURRING' as const,
      title: 'عنوان عمومی نسخه اول',
      story: 'معرفی عمومی',
    };
    await expect(
      campaigns.create(
        { ...draft, festivalPage: { ...festivalPage, slug: 'different-slug' } },
        owner.id,
      ),
    ).rejects.toThrow('Use one slug');
    const festival = await campaigns.create({ ...draft, festivalPage }, owner.id);
    expect(await db.campaign.findUnique({ where: { id: festival.id } })).toMatchObject({
      name: draft.name,
      goal: '',
      slug: festivalPage.slug,
      revision: 1,
    });
    const { landing } = await landings.editor(festival.id);
    expect(landing).toMatchObject({ ...festivalPage, collectionMode: 'FILTERED' });
    await expect(landings.publicLanding(festivalPage.slug, 1, now)).rejects.toThrow(
      'Campaign landing not found',
    );
    const artwork = await Promise.all(
      ['desktop', 'mobile'].map((device) =>
        db.media.create({
          data: {
            storageKey: `catalog/t35-${device}.webp`,
            mimeType: 'image/webp',
            sizeBytes: 128,
            altText: `بنر ${device}`,
          },
        }),
      ),
    );
    const heroEnd = new Date(+now + 600_000);
    await landings.save(
      festival.id,
      {
        ...landing!,
        filters: { minimumQuantity: 3 },
        expectedRevision: 1,
        placements: [
          { slot: 'NAVIGATION', priority: 1 },
          {
            slot: 'COUNTDOWN',
            priority: 1,
            appearance: { display: { ctaPath: '/', ctaLabel: 'مشاهده جشنواره' } },
          },
          {
            slot: 'HOME_HERO',
            priority: 1,
            endsTehran: formatTehranDate(heroEnd),
            appearance: {
              mediaId: artwork[0].id,
              mobileMediaId: artwork[1].id,
              display: { useTheme: true, homePosition: 2, title: 'اسلاید اختصاصی خانه' },
            },
          },
          {
            slot: 'CATALOG',
            priority: 1,
            appearance: {
              display: {
                title: 'بنر کاتالوگ',
                textBackgroundColor: '#112233',
                textBackgroundOpacity: 0,
                showCta: false,
              },
            },
          },
        ],
      },
      owner.id,
    );

    const renamed = { ...festivalPage, title: 'عنوان عمومی ویرایش‌شده' };
    await expect(
      campaigns.update(
        festival.id,
        { ...draft, festivalPage: renamed, expectedRevision: 1 },
        owner.id,
      ),
    ).rejects.toThrow();
    await expect(
      campaigns.update(
        festival.id,
        {
          ...draft,
          name: 'نام نامعتبر برای این درخواست',
          festivalPage: { ...renamed, slug: 'move-public-url' },
          expectedRevision: 2,
        },
        owner.id,
      ),
    ).rejects.toThrow('The saved landing path and SEO mode are fixed');
    expect(await db.campaign.findUnique({ where: { id: festival.id } })).toMatchObject({
      name: draft.name,
      revision: 2,
    });
    await campaigns.update(
      festival.id,
      { ...draft, name: 'نام داخلی ویرایش‌شده', festivalPage: renamed, expectedRevision: 2 },
      owner.id,
    );
    expect(await landings.editor(festival.id)).toMatchObject({
      revision: 3,
      landing: {
        ...renamed,
        filters: { minimumQuantity: 3 },
        placements: expect.arrayContaining([
          expect.objectContaining({ slot: 'NAVIGATION' }),
          expect.objectContaining({ slot: 'HOME_HERO' }),
          expect.objectContaining({ slot: 'CATALOG' }),
        ]),
      },
    });
    expect(
      await db.campaignRevision.findUnique({
        where: { campaignId_version: { campaignId: festival.id, version: 3 } },
      }),
    ).toMatchObject({ snapshot: { festivalPage: renamed } });

    const repeat = await campaigns.create({ ...draft, festivalPage }, owner.id);
    expect(repeat.id).not.toBe(festival.id);
    expect((await landings.editor(repeat.id)).landing).toMatchObject(festivalPage);
    await expect(
      campaigns.create(
        { ...draft, festivalPage: { ...festivalPage, seoMode: 'TEMPORARY' } },
        owner.id,
      ),
    ).rejects.toThrow();
    expect(await db.campaign.count({ where: { ownerId: owner.id } })).toBe(2);
    const warehouse = await db.warehouse.create({
      data: { code: 'T25', name: 'انبار آزمون', isDefault: true },
    });
    await db.product.create({
      data: {
        name: 'انگشتر آزمون',
        slug: 'mcr-t25-test-ring',
        status: 'ACTIVE',
        salePriceToman: 200_000,
        variants: {
          create: {
            sku: 'MCR-T25-RING',
            inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
          },
        },
      },
    });
    const deadline = new Date(now.getTime() + 1_800_000);
    const marketing = await campaigns.create(
      {
        ...draft,
        kind: 'MARKETING',
        slug: 'mcr-festival-t31-linked',
        ctaPath: undefined,
        ctaLabel: undefined,
        channel: 'email',
        bannerEnabled: false,
        startsTehran: draft.startsTehran,
        endsTehran: formatTehranDate(deadline),
        marketing: { destinationPath: '/products', relatedFestivalId: festival.id },
      },
      owner.id,
    );
    const editor = await festivals.editor(festival.id);
    expect(editor.countdownActivities).toMatchObject([
      { id: marketing.id, endsTehran: formatTehranDate(deadline) },
    ]);
    const countdown = {
      kind: 'COUNTDOWN',
      title: 'مهلت خرید',
      enabled: true,
      layout: 'GRID',
      countdown: { mode: 'ACTIVITY_END', activityId: marketing.id },
    } satisfies FestivalDesignDto['sections'][number];
    const draftDesign = {
      schemaVersion: 1,
      theme: editor.presets[0].theme,
      productFallbackPath: '/products',
      sections: [
        countdown,
        {
          kind: 'PICKS',
          id: 'ranked',
          title: 'پرفروش‌ها',
          enabled: true,
          layout: 'GRID',
          productSource: 'BEST_SELLING',
        },
        {
          kind: 'PICKS',
          id: 'members',
          title: 'محصولات عضو',
          enabled: true,
          layout: 'GRID',
          productSource: 'MEMBERS',
        },
        { kind: 'PRODUCTS', title: 'همهٔ محصولات', enabled: false, layout: 'GRID' },
      ],
    } satisfies FestivalDesignDto;
    await expect(
      festivals.preview(festival.id, { ...draftDesign, productFallbackPath: undefined }),
    ).rejects.toThrow('full product list enabled');
    const withCountdown = (config: FestivalDesignDto['sections'][number]['countdown']) => ({
      ...draftDesign,
      sections: [{ ...countdown, countdown: config }, ...draftDesign.sections.slice(1)],
    });
    await expect(
      festivals.preview(
        festival.id,
        withCountdown({ mode: 'ACTIVITY_END', activityId: repeat.id }),
      ),
    ).rejects.toThrow('countdown deadline');
    await expect(
      festivals.preview(
        festival.id,
        withCountdown({
          mode: 'CUSTOM',
          endsTehran: formatTehranDate(now),
        }),
      ),
    ).rejects.toThrow('countdown deadline');
    await expect(
      festivals.preview(
        festival.id,
        withCountdown({
          mode: 'CUSTOM',
          endsTehran: draft.endsTehran,
        }),
      ),
    ).resolves.toMatchObject({
      design: {
        sections: expect.arrayContaining([
          expect.objectContaining({
            kind: 'COUNTDOWN',
            countdownEndsAt: new Date(+now + 3_600_000).toISOString(),
          }),
        ]),
      },
    });
    const preview = await festivals.preview(festival.id, draftDesign);
    expect(preview.design).toMatchObject({
      productFallbackPath: '/products',
      sections: [
        { kind: 'COUNTDOWN', countdownEndsAt: deadline.toISOString() },
        { id: 'ranked', empty: true, products: [] },
        { id: 'members', products: [{ slug: 'mcr-t25-test-ring' }] },
      ],
    });
    for (const timing of ['BEFORE', 'ACTIVE', 'AFTER'] as const) {
      const sample = await landings.previewDesign(festival.id, { ...draftDesign, timing });
      if (timing === 'ACTIVE') {
        expect(sample.design.productFallbackPath).toBe('/products');
        expect(sample.design.sections).toHaveLength(3);
        expect(sample.homepageSlide?.display).toMatchObject({
          homePosition: 2,
          title: 'اسلاید اختصاصی خانه',
        });
        expect(sample.homepageSlide?.ctaPath).toBe(`/campaigns/${festivalPage.slug}`);
        expect(sample.navigation?.ctaPath).toBe(`/campaigns/${festivalPage.slug}`);
        expect(sample.announcement?.ctaPath).toBe(`/campaigns/${festivalPage.slug}`);
        expect(sample.catalogBanner).toMatchObject({
          ctaPath: null,
          display: { textBackgroundOpacity: 0 },
        });
      } else {
        expect(sample.design.productFallbackPath).toBeUndefined();
        expect(sample.design.sections).toHaveLength(0);
        expect(sample.announcement).toBeUndefined();
        expect(sample.navigation).toBeUndefined();
        expect(sample.homepageSlide).toBeUndefined();
      }
    }
    await expect(festivals.editor(festival.id)).resolves.toMatchObject({
      revision: 3,
      design: null,
    });
    await expect(landings.publicLanding(renamed.slug, 1, now)).rejects.toThrow('not found');
    const savedDesign = await festivals.save(
      festival.id,
      { ...draftDesign, expectedRevision: 3 },
      owner.id,
    );
    for (const [action, expectedRevision] of [
      ['APPROVE', savedDesign.revision],
      ['PUBLISH_NOW', savedDesign.revision + 1],
    ] as const) {
      await campaigns.transition(
        festival.id,
        { action, expectedRevision, requestId: randomUUID() },
        owner.id,
      );
    }
    expect(await landings.publicLanding(renamed.slug, 1, now)).toMatchObject({
      title: renamed.title,
      design: {
        productFallbackPath: '/products',
        sections: [
          { kind: 'COUNTDOWN', countdownEndsAt: deadline.toISOString() },
          { id: 'members', products: [{ slug: 'mcr-t25-test-ring' }] },
        ],
      },
    });
    const ignoredControls = await landings.publicLanding(renamed.slug, 1, now, {
      scopeBrand: 'mcr-t33-absent',
      minPriceToman: 500_000,
    });
    expect(ignoredControls.products.items.map(({ slug }) => slug)).toEqual(['mcr-t25-test-ring']);
    const budget = await landings.publicLanding(renamed.slug, 1, now, { maxPriceToman: 100_000 });
    expect(budget.products.items).toEqual([]);
    expect(await landings.placement('NAVIGATION', undefined, now)).toMatchObject({
      banner: { name: renamed.title, ctaPath: `/campaigns/${renamed.slug}` },
    });
    expect(await landings.placement('COUNTDOWN', undefined, now)).toMatchObject({
      banner: { ctaPath: `/campaigns/${renamed.slug}` },
    });
    expect(await landings.placement('HOME_HERO', undefined, now)).toMatchObject({
      banner: {
        endsAt: heroEnd.toISOString(),
        media: { id: artwork[0].id },
        mobileMedia: { id: artwork[1].id },
        display: {
          title: 'اسلاید اختصاصی خانه',
          homePosition: 2,
          backgroundColor: draftDesign.theme.background,
        },
      },
    });
    expect(await landings.placement('HOME', undefined, now)).toBeNull();
    expect(await landings.placement('HOME_HERO', undefined, heroEnd)).toBeNull();
    expect(await landings.placement('CATALOG', undefined, heroEnd)).toMatchObject({
      banner: { ctaPath: null, ctaLabel: null, display: { title: 'بنر کاتالوگ' } },
    });
  } finally {
    await close();
  }
});

it('publishes only qualifying products, limits banner placements and archives a recurring campaign', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const slug = `landing-${randomUUID()}`;
  const secondarySlug = `${slug}-secondary`;
  const phone = `+0${BigInt(`0x${randomUUID().replaceAll('-', '').slice(0, 12)}`)}`;
  const now = new Date(Math.floor(Date.now() / 60_000) * 60_000);
  const end = new Date(now.valueOf() + 10 * 60_000);
  const bannerEnd = new Date(now.valueOf() + 5 * 60_000);
  try {
    const config = new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.example.test' });
    const media = new PublicMediaUrlService(config);
    const catalog = new CatalogService(db, media, undefined, new PromotionsService(db));
    const festivals = new FestivalDesignService(db, catalog, media);
    const landings = new CampaignLandingsService(db, catalog, media, festivals);
    const operations = new CampaignOperationsCenterService(db, catalog, landings, media);
    const campaigns = new CampaignsService(db, media, landings);
    const owner = await db.user.create({ data: { phone } });
    const primary = await db.warehouse.create({
      data: { code: slug, name: 'Landing checkout fixture', isDefault: true },
    });
    const backup = await db.warehouse.create({
      data: { code: `${slug}-backup`, name: 'Remote inventory fixture' },
    });
    const category = await db.category.create({ data: { name: 'جواهرات', slug } });
    const child = await db.category.create({
      data: { name: 'انگشتر', slug: `${slug}-rings`, parentId: category.id },
    });
    const brand = await db.brand.create({ data: { name: 'برند آزمون', slug } });
    const attribute = `${slug}-style`;
    await db.catalogAttributeDefinition.create({
      data: {
        code: attribute,
        versions: {
          create: {
            version: 1,
            kind: 'SELECT',
            source: 'MANUAL',
            unit: 'NONE',
            label: 'سبک',
            categoryIds: [category.id],
            options: [{ code: 'classic', label: 'کلاسیک' }],
            legacyMappings: [],
          },
        },
      },
    });
    const createProduct = async (
      label: string,
      warehouseId: string,
      price: number,
      withAttribute = true,
    ) => {
      const product = await db.product.create({
        data: {
          name: label,
          slug: `${slug}-${label}`,
          status: 'ACTIVE',
          brandId: brand.id,
          salePriceToman: price,
          categories: { create: { categoryId: child.id } },
          variants: {
            create: {
              sku: `${slug}-${label}`,
              inventories: { create: { warehouseId, onHand: 3 } },
            },
          },
        },
      });
      if (withAttribute) {
        await db.catalogProductAttributeValue.create({
          data: {
            productId: product.id,
            attributeCode: attribute,
            definitionVersion: 1,
            revision: 1,
            value: { optionCode: 'classic' },
          },
        });
      }
      return product;
    };
    const ring = await createProduct('ring', primary.id, 800_000);
    const chain = await createProduct('chain', primary.id, 900_000);
    const remote = await createProduct('remote', backup.id, 800_000);
    await createProduct('expensive', primary.id, 1_250_000);
    await createProduct('unmatched', primary.id, 800_000, false);

    const created = await campaigns.create(
      {
        slug,
        trackingId: slug,
        trackingLabel: slug,
        name: 'کمپین آزمایشی',
        goal: 'مجموعهٔ انگشتر',
        channel: 'email',
        budgetToman: 0,
        allProducts: true,
        productSlugs: [],
        categorySlugs: [],
        startsTehran: formatTehranDate(new Date(now.valueOf() - 120_000)),
        endsTehran: formatTehranDate(end),
        message: 'انگشترهای منتخب',
        bannerEnabled: true,
        bannerPriority: 20,
      },
      owner.id,
    );
    const assets = await Promise.all(
      ['gif', 'webp', 'png'].map((extension) =>
        db.media.create({
          data: {
            storageKey: `catalog/${slug}-${extension}.${extension}`,
            mimeType: `image/${extension}`,
            sizeBytes: 128,
            altText: 'تصویر کمپین آزمایشی',
          },
        }),
      ),
    );
    await db.productMedia.create({
      data: { productId: ring.id, mediaId: assets[1].id, isPrimary: true },
    });
    await db.productVariant.update({
      where: { sku: `${slug}-ring` },
      data: { sku: `${slug}-ring-sku` },
    });
    await expect(
      campaigns.selectProducts({ q: `${slug}-ring-sku`, stock: 'in-stock' }),
    ).resolves.toMatchObject({
      items: [
        {
          id: ring.id,
          defaultPriceToman: 800_000,
          availableQuantity: 3,
          imageAlt: 'تصویر کمپین آزمایشی',
        },
      ],
      hasMore: false,
    });
    await expect(
      campaigns.selectProducts({ q: slug, category: category.slug, categoryMode: 'direct' }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      campaigns.selectProducts({
        q: slug,
        category: category.slug,
        brand: brand.slug,
        stock: 'out-of-stock',
      }),
    ).resolves.toMatchObject({ items: [{ id: remote.id, availableQuantity: 0 }] });
    await expect(
      campaigns.selectProducts({ selected: [ring.slug, ring.slug], campaignId: created.id }),
    ).resolves.toMatchObject({ items: [{ id: ring.id }], hasMore: false });
    await expect(campaigns.selectProducts({ scope: 'campaign' })).rejects.toThrow('identifier');
    await db.campaign.update({
      where: { id: created.id },
      data: { allProducts: false, productIds: [ring.id], categoryIds: [child.id] },
    });
    await expect(
      campaigns.selectProducts({ q: ring.id, campaignId: created.id, scope: 'campaign' }),
    ).resolves.toMatchObject({ items: [{ id: ring.id }] });
    await db.campaign.update({
      where: { id: created.id },
      data: { allProducts: true, productIds: [], categoryIds: [] },
    });
    await expect(campaigns.selectionTaxonomy()).resolves.toMatchObject({
      categories: expect.arrayContaining([
        expect.objectContaining({ id: category.id, directProductCount: 0, subtreeProductCount: 5 }),
      ]),
    });
    const input = {
      slug,
      seoMode: 'RECURRING',
      collectionMode: 'FILTERED',
      title: 'مجموعهٔ مناسبتی',
      story: 'انگشترهای کلاسیک برای هدیه.',
      filters: {
        categories: [category.slug],
        brands: [brand.slug],
        maxPriceToman: 1_000_000,
        minimumQuantity: 2,
        attributes: [{ code: attribute, values: ['classic'] }],
      },
      manualProductSlugs: [],
      placements: [
        { slot: 'HOME', priority: 30 },
        {
          slot: 'CATEGORY',
          priority: 30,
          targetSlug: child.slug,
          endsTehran: formatTehranDate(bannerEnd),
        },
        { slot: 'PRODUCT', priority: 30, targetSlug: ring.slug },
        {
          slot: 'COUNTDOWN',
          priority: 40,
          endsTehran: formatTehranDate(bannerEnd),
          appearance: {
            mediaId: assets[0].id,
            mobileMediaId: assets[1].id,
            stillMediaId: assets[2].id,
            desktopHeight: 120,
            mobileHeight: 64,
            textColor: '#ffffff',
            display: {
              message: 'پیشنهاد نوروزی',
              backgroundColor: '#251a30',
              gradientColor: '#432e51',
              mediaFit: 'CONTAIN',
              overlay: 'SOFT',
              ctaStyle: 'SOLID',
              ctaPath: '/products',
              ctaLabel: 'دیدن محصولات',
              showCountdown: false,
            },
          },
        },
        {
          slot: 'NAVIGATION',
          priority: 40,
          appearance: {
            navigationEffect: 'ANIMATED',
            display: { useTheme: true, title: 'نوروز', icon: 'STAR' },
          },
        },
      ],
    } satisfies CampaignLandingDraftDto;

    await expect(landings.preview(created.id, input)).resolves.toEqual({ total: 2 });
    await expect(
      landings.preview(created.id, {
        ...input,
        collectionMode: 'MANUAL',
        manualProductSlugs: [remote.slug, ring.slug],
      }),
    ).resolves.toEqual({ total: 1 });
    await expect(
      landings.preview(created.id, {
        ...input,
        placements: [{ slot: 'COUNTDOWN', priority: 0, appearance: { mediaId: assets[0].id } }],
      }),
    ).rejects.toThrow('static fallback');
    const saved = await landings.save(created.id, { ...input, expectedRevision: 1 }, owner.id);
    expect(
      saved.landing?.placements.find(({ slot }) => slot === 'COUNTDOWN')?.appearance?.display,
    ).toEqual(input.placements.find(({ slot }) => slot === 'COUNTDOWN')?.appearance?.display);
    await expect(campaigns.selectCollections(slug)).resolves.toMatchObject({
      items: [{ id: created.id, slug, name: input.title }],
    });
    await expect(landings.publicLanding(slug, 1, now)).rejects.toThrow('not found');
    await expect(
      landings.save(created.id, { ...input, expectedRevision: 1 }, owner.id),
    ).rejects.toThrow('current draft');
    const editor = await festivals.editor(created.id);
    const design = {
      schemaVersion: 1,
      theme: editor.presets[0].theme,
      sections: [
        {
          kind: 'HERO',
          enabled: true,
          title: 'جشنواره',
          layout: 'GRID',
          slides: [
            {
              mediaId: assets[0].id,
              mobileMediaId: assets[1].id,
              stillMediaId: assets[2].id,
              desktopAlt: 'هدیه برای دسکتاپ',
              mobileAlt: 'هدیه برای موبایل',
              stillAlt: 'تصویر ثابت هدیه',
              fit: 'CONTAIN',
              showText: false,
              showAction: false,
              overlay: 'STRONG',
              title: 'هدیهٔ نقره',
              actionLabel: 'مزیت‌ها',
              actionPath: '#festival-section-welcome-highlights',
            },
          ],
        },
        {
          kind: 'CATEGORIES',
          enabled: true,
          title: 'انتخاب دسته',
          layout: 'GRID',
          slugs: [child.slug],
        },
        {
          kind: 'FAQ',
          enabled: true,
          title: 'پرسش‌ها',
          layout: 'GRID',
          startsTehran: formatTehranDate(bannerEnd),
          entries: [{ title: 'زمان پایان', body: 'پایان در تاریخ اعلام‌شده' }],
        },
        {
          kind: 'PICKS',
          enabled: true,
          title: 'انتخاب مدیر',
          description: '  انتخاب‌های این هفته  ',
          highlighted: true,
          layout: 'STRIP',
          itemLimit: 1,
          slugs: [remote.slug, chain.slug, ring.slug],
          artwork: {
            mediaId: assets[0].id,
            mobileMediaId: assets[1].id,
            stillMediaId: assets[2].id,
          },
        },
        {
          id: 'welcome-highlights',
          kind: 'HIGHLIGHTS',
          enabled: true,
          title: 'مزیت‌های خرید',
          layout: 'GRID',
          entries: [{ title: 'ضمانت اصالت' }],
        },
        {
          id: 'delivery-highlights',
          kind: 'HIGHLIGHTS',
          enabled: true,
          title: 'مزیت‌های ارسال',
          layout: 'STRIP',
          entries: [{ title: 'ارسال در بسته‌بندی هدیه' }],
        },
        { kind: 'PRODUCTS', enabled: true, title: 'همهٔ محصولات', layout: 'GRID' },
      ],
    } satisfies FestivalDesignDto;
    await expect(
      festivals.preview(created.id, {
        ...design,
        sections: design.sections.map((section) =>
          section.kind === 'PICKS'
            ? { ...section, artwork: { mobileMediaId: assets[1].id } }
            : section,
        ),
      }),
    ).rejects.toThrow('Section artwork needs a desktop image');
    const withDestination = (actionPath: string) => ({
      ...design,
      sections: design.sections.map((section) =>
        section.kind === 'HERO'
          ? { ...section, slides: [{ ...section.slides[0], actionPath }] }
          : section,
      ),
    });
    await expect(
      festivals.preview(created.id, withDestination('#festival-section-faq')),
    ).rejects.toThrow('compatible time window');
    await expect(
      festivals.preview(created.id, withDestination('#festival-section-removed')),
    ).rejects.toThrow('active destination section');
    await expect(
      festivals.preview(created.id, withDestination('/products/mcr-t31-missing')),
    ).rejects.toThrow('available campaign destination');
    await expect(
      festivals.preview(created.id, withDestination('//elsewhere.example')),
    ).rejects.toThrow('public storefront path');
    await expect(
      festivals.preview(created.id, withDestination('/products')),
    ).resolves.toMatchObject({
      design: {
        sections: expect.arrayContaining([
          expect.objectContaining({
            kind: 'HERO',
            slides: [expect.objectContaining({ actionPath: '/products' })],
          }),
        ]),
      },
    });
    const emptyTarget = withDestination('#festival-section-welcome-highlights');
    const withoutTargetContent = await festivals.preview(created.id, {
      ...emptyTarget,
      sections: emptyTarget.sections.map((section) =>
        section.id === 'welcome-highlights' ? { ...section, entries: [] } : section,
      ),
    });
    const heroWithEmptyTarget = withoutTargetContent.design.sections.find(
      ({ kind }) => kind === 'HERO',
    );
    expect(heroWithEmptyTarget?.slides?.[0].actionPath).toBeUndefined();
    expect(heroWithEmptyTarget?.slides?.[0].actionLabel).toBeUndefined();
    expect(
      withoutTargetContent.design.sections.find(({ id }) => id === 'welcome-highlights')?.empty,
    ).toBe(true);
    const products = design.sections.find(({ kind }) => kind === 'PRODUCTS')!;
    const highlights = design.sections.find(({ id }) => id === 'welcome-highlights')!;
    const rejected = [
      {
        sections: [...design.sections, { ...products, id: 'secondary-products' }],
        message: 'instance limit',
      },
      { sections: [...design.sections, highlights], message: 'identifiers must be unique' },
      {
        sections: design.sections.filter(({ kind }) => kind !== 'PRODUCTS'),
        message: 'full product list enabled',
      },
      {
        sections: [
          ...design.sections,
          { ...highlights, id: 'third-highlights' },
          { ...highlights, id: 'fourth-highlights' },
        ],
        message: 'instance limit',
      },
    ];
    for (const { sections, message } of rejected) {
      await expect(festivals.preview(created.id, { ...design, sections })).rejects.toThrow(message);
      await expect(
        festivals.save(
          created.id,
          { ...design, sections, expectedRevision: saved.revision },
          owner.id,
        ),
      ).rejects.toThrow(message);
    }
    await expect(festivals.editor(created.id)).resolves.toMatchObject({
      revision: saved.revision,
      design: null,
    });

    await expect(festivals.preview(created.id, design)).resolves.toMatchObject({
      products: { total: 2 },
      design: {
        sections: expect.arrayContaining([
          {
            id: 'faq',
            kind: 'FAQ',
            title: 'پرسش‌ها',
            layout: 'GRID',
            entries: [{ title: 'زمان پایان', body: 'پایان در تاریخ اعلام‌شده' }],
          },
        ]),
      },
    });
    for (const timing of ['BEFORE', 'ACTIVE', 'AFTER'] as const) {
      const sample = await landings.previewDesign(created.id, { ...design, timing });
      expect(sample).toMatchObject({
        timing,
        previewTime: new Date(
          timing === 'BEFORE' ? +now - 120_001 : timing === 'ACTIVE' ? +now - 120_000 : +end,
        ).toISOString(),
      });
      if (timing !== 'ACTIVE') {
        expect(sample.announcement).toBeUndefined();
        expect(
          sample.products.items.every(
            ({ campaignOffer, campaignQuota }) => !campaignOffer && !campaignQuota,
          ),
        ).toBe(true);
      }
    }
    await expect(campaigns.detail(created.id, 1)).resolves.toMatchObject({ status: 'DRAFT' });
    await db.campaign.update({ where: { id: created.id }, data: { budgetToman: 10_000_000 } });
    await db.campaignPromotion.create({
      data: {
        campaignId: created.id,
        actorUserId: owner.id,
        kind: 'PERCENT',
        value: 1_000,
        minSubtotalToman: 0,
        maxDiscountToman: 500_000,
        maxDiscountBps: 1_000,
        priority: 10,
      },
    });
    const quota = await db.campaignQuota.create({
      data: { campaignId: created.id, productId: ring.id, limit: 5 },
    });
    const draftPreview = await landings.previewDesign(created.id, {
      ...design,
      landing: {
        ...input,
        title: 'عنوان ذخیره‌نشده',
        collectionMode: 'MANUAL',
        manualProductSlugs: [ring.slug],
        placements: [
          {
            slot: 'NAVIGATION',
            priority: 40,
            appearance: { display: { title: 'منوی ذخیره‌نشده', useTheme: true } },
          },
        ],
      },
    });
    expect(draftPreview).toMatchObject({
      title: 'عنوان ذخیره‌نشده',
      navigation: {
        display: { title: 'منوی ذخیره‌نشده', backgroundColor: design.theme.background },
      },
      products: {
        items: [
          {
            id: ring.id,
            campaignOffer: { price: { finalToman: 720_000 } },
            campaignQuota: { limit: 5 },
          },
        ],
      },
    });
    expect(draftPreview.announcement).toBeUndefined();
    await expect(
      db.campaignQuota.findUnique({ where: { id: quota.id }, include: { allocations: true } }),
    ).resolves.toEqual({ ...quota, allocations: [] });
    await expect(landings.editor(created.id)).resolves.toMatchObject({
      revision: saved.revision,
      landing: { title: input.title },
    });
    await expect(landings.publicLanding(slug, 1, now)).rejects.toThrow('not found');
    await db.campaignQuota.deleteMany({ where: { campaignId: created.id } });
    await db.campaignPromotion.delete({ where: { campaignId: created.id } });
    await db.campaign.update({ where: { id: created.id }, data: { budgetToman: 0 } });
    const firstDesign = await festivals.save(
      created.id,
      { ...design, expectedRevision: saved.revision },
      owner.id,
    );
    const sectionIds = [
      'hero',
      'categories',
      'faq',
      'picks',
      'welcome-highlights',
      'delivery-highlights',
      'products',
    ];
    expect(firstDesign.design?.sections.map(({ id }) => id)).toEqual(sectionIds);
    await expect(
      festivals.save(created.id, { ...design, expectedRevision: saved.revision }, owner.id),
    ).rejects.toThrow('current draft');
    const secondDesign = await festivals.save(
      created.id,
      {
        ...design,
        theme: editor.presets[1].theme,
        sections: [...(firstDesign.design?.sections ?? [])]
          .reverse()
          .map((section) =>
            section.id === 'delivery-highlights' ? { ...section, enabled: false } : section,
          ),
        expectedRevision: firstDesign.revision,
      },
      owner.id,
    );
    expect(secondDesign.design?.sections.map(({ id }) => id)).toEqual([...sectionIds].reverse());
    const secondPreview = await festivals.preview(created.id, secondDesign.design!);
    expect(secondPreview.design.sections.some(({ id }) => id === 'delivery-highlights')).toBe(
      false,
    );
    const restoredDesign = await festivals.restore(
      created.id,
      secondDesign.revision,
      firstDesign.revision,
      owner.id,
    );
    expect(restoredDesign.design?.theme).toEqual(design.theme);
    expect(restoredDesign.design?.sections.map(({ id }) => id)).toEqual(sectionIds);
    expect(restoredDesign.history.map(({ revision }) => revision)).toEqual([
      restoredDesign.revision,
      secondDesign.revision,
      firstDesign.revision,
    ]);
    expect(
      await db.festivalDesignAsset.count({
        where: { campaignId: created.id, mediaId: assets[0].id },
      }),
    ).toBe(3);
    const move = (action: 'APPROVE' | 'SCHEDULE', expectedRevision: number) =>
      campaigns.transition(
        created.id,
        { action, expectedRevision, requestId: randomUUID() },
        owner.id,
      );
    const selectedIds = [ring.id, chain.id];
    await db.product.updateMany({
      where: { id: { in: selectedIds } },
      data: { salePriceToman: 1_100_000 },
    });
    await expect(move('APPROVE', restoredDesign.revision)).rejects.toThrow('no sellable products');
    await db.product.updateMany({
      where: { id: { in: selectedIds } },
      data: { salePriceToman: 850_000 },
    });
    const approved = await move('APPROVE', restoredDesign.revision);
    await move('SCHEDULE', approved.revision);
    await campaigns.advance(now);
    await expect(operations.read(created.id, {}, false, now)).resolves.toMatchObject({
      publication: 'LIVE',
      landingSlug: slug,
    });
    const health = () =>
      operations.readHealth(created.id, { quotaPercent: 20, budgetPercent: 80 }, false, now);
    const original = await health();
    expect(original.alerts.map(({ code }) => code)).not.toContain('PUBLICATION');
    expect(original.alerts.map(({ code }) => code)).not.toContain('MISSING_MEDIA');
    await db.media.update({ where: { id: assets[0].id }, data: { deletedAt: now } });
    expect((await health()).alerts).toContainEqual({
      code: 'MISSING_MEDIA',
      severity: 'BUSINESS',
      count: 1,
    });
    await db.media.update({ where: { id: assets[0].id }, data: { deletedAt: null } });
    expect(await health()).toEqual(original);

    const page = await landings.publicLanding(slug, 1, now);
    expect(page).toMatchObject({ active: true, products: { total: 2 } });
    expect(page.products.items.map(({ id }) => id).sort()).toEqual([...selectedIds].sort());
    expect(page.products.items.every(({ salePriceToman }) => salePriceToman === 850_000)).toBe(
      true,
    );
    expect(page.design?.sections.map(({ kind }) => kind)).toEqual([
      'HERO',
      'CATEGORIES',
      'PICKS',
      'HIGHLIGHTS',
      'HIGHLIGHTS',
      'PRODUCTS',
    ]);
    expect(page.design?.sections.find(({ kind }) => kind === 'HERO')).toMatchObject({
      slides: [
        {
          fit: 'CONTAIN',
          showText: false,
          showAction: false,
          overlay: 'STRONG',
          actionPath: '#festival-section-welcome-highlights',
          media: { altText: 'هدیه برای دسکتاپ' },
          mobileMedia: { altText: 'هدیه برای موبایل' },
          stillMedia: { altText: 'تصویر ثابت هدیه' },
        },
      ],
    });
    expect(page.design?.sections.filter(({ kind }) => kind === 'HIGHLIGHTS')).toMatchObject([
      { id: 'welcome-highlights', title: 'مزیت‌های خرید', entries: [{ title: 'ضمانت اصالت' }] },
      {
        id: 'delivery-highlights',
        title: 'مزیت‌های ارسال',
        entries: [{ title: 'ارسال در بسته‌بندی هدیه' }],
      },
    ]);
    expect(page.design?.refreshAt).toBe(bannerEnd.toISOString());
    expect(page.design?.filterCategories).toEqual(
      expect.arrayContaining([expect.objectContaining({ value: child.slug, count: 2 })]),
    );
    expect(page.design?.filterBrands).toEqual([
      expect.objectContaining({ value: brand.slug, count: 2 }),
    ]);
    expect(page.design?.sections.find(({ kind }) => kind === 'CATEGORIES')?.categories).toEqual([
      expect.objectContaining({ slug: child.slug }),
    ]);
    expect(page.design?.sections.find(({ kind }) => kind === 'PICKS')).toMatchObject({
      description: 'انتخاب‌های این هفته',
      highlighted: true,
      layout: 'STRIP',
      artwork: {
        media: { id: assets[0].id },
        mobileMedia: { id: assets[1].id },
        stillMedia: { id: assets[2].id },
      },
      products: [{ id: chain.id }],
    });
    await expect(landings.publicLanding(slug, 1, bannerEnd)).resolves.toMatchObject({
      design: { sections: expect.arrayContaining([expect.objectContaining({ kind: 'FAQ' })]) },
    });
    const filtered = await landings.publicLanding(slug, 1, now, { maxPriceToman: 800_000 }, true);
    expect(filtered.products.total).toBe(0);
    expect(filtered.design).toBeUndefined();
    await expect(landings.publicLanding(slug, 2, now)).rejects.toThrow('page not found');
    await expect(campaigns.publicBanner(now)).resolves.toMatchObject({
      banner: { ctaPath: `/campaigns/${slug}` },
    });
    await expect(landings.placement('CATEGORY', child.slug, now)).resolves.toMatchObject({
      banner: { endsAt: bannerEnd.toISOString() },
    });
    await expect(landings.placement('CATEGORY', category.slug, now)).resolves.toBeNull();
    await expect(landings.placement('CATEGORY', child.slug, bannerEnd)).resolves.toBeNull();
    await expect(landings.placement('PRODUCT', ring.slug, now)).resolves.toMatchObject({
      banner: { ctaPath: `/campaigns/${slug}` },
    });
    await db.campaignLinkIdentity.create({ data: { id: secondarySlug, campaign: secondarySlug } });
    const secondary = await db.campaign.create({
      data: {
        slug: secondarySlug,
        name: secondarySlug,
        goal: 'فروش',
        message: 'جشنوارهٔ دوم',
        channel: 'festival',
        ownerId: owner.id,
        trackingId: secondarySlug,
        kind: 'FESTIVAL',
        status: 'ACTIVE',
        bannerEnabled: true,
        allProducts: true,
        budgetToman: 0,
        startsAt: now,
        endsAt: end,
        landing: {
          create: {
            slug: secondarySlug,
            seoMode: 'TEMPORARY',
            title: secondarySlug,
            story: 'جشنوارهٔ دوم',
            collectionMode: 'MANUAL',
            manualProductIds: [ring.id],
            filters: {},
            placements: {
              create: [
                { slot: 'COUNTDOWN', priority: 30 },
                { slot: 'NAVIGATION', priority: 30 },
              ],
            },
          },
        },
      },
    });
    await expect(landings.placement('COUNTDOWN', undefined, now)).resolves.toMatchObject({
      banner: {
        campaignId: created.id,
        media: { id: assets[0].id },
        mobileMedia: { id: assets[1].id },
        stillMedia: { id: assets[2].id },
        desktopHeight: 120,
        mobileHeight: 64,
        message: 'پیشنهاد نوروزی',
        ctaPath: '/products',
        ctaLabel: 'دیدن محصولات',
        endsAt: bannerEnd.toISOString(),
        countdownEndsAt: end.toISOString(),
        display: { mediaFit: 'CONTAIN', overlay: 'SOFT', ctaStyle: 'SOLID', showCountdown: false },
      },
    });
    await expect(landings.placement('COUNTDOWN', undefined, bannerEnd)).resolves.toMatchObject({
      banner: { campaignId: secondary.id },
    });
    await expect(landings.placement('NAVIGATION', undefined, now)).resolves.toMatchObject({
      banner: {
        campaignId: created.id,
        navigationEffect: 'ANIMATED',
        ctaPath: `/campaigns/${slug}`,
        textColor: design.theme.foreground,
        display: { title: 'نوروز', icon: 'STAR', backgroundColor: design.theme.background },
      },
    });
    await expect(landings.header(now)).resolves.toMatchObject({
      navigation: { campaignId: created.id },
      countdown: { campaignId: created.id },
    });
    const navigationAtBannerEnd = await landings.placement('NAVIGATION', undefined, bannerEnd);
    expect(await landings.header(bannerEnd)).toMatchObject({
      navigation: navigationAtBannerEnd?.banner ?? null,
      countdown: { campaignId: secondary.id },
    });
    expect((await campaigns.publicActivity(now)).activeIds).toContain(created.id);
    await db.campaign.update({ where: { id: created.id }, data: { status: 'PAUSED' } });
    await expect(landings.placement('NAVIGATION', undefined, now)).resolves.toMatchObject({
      banner: { campaignId: secondary.id },
    });
    await expect(landings.header(now)).resolves.toMatchObject({
      navigation: { campaignId: secondary.id },
      countdown: { campaignId: secondary.id },
    });
    expect((await campaigns.publicActivity(now)).activeIds).not.toContain(created.id);
    await db.campaign.update({ where: { id: created.id }, data: { status: 'ACTIVE' } });
    await expect(landings.sitemap(now)).resolves.toMatchObject({
      entries: expect.arrayContaining([expect.objectContaining({ slug })]),
    });

    await db.product.updateMany({
      where: { id: { in: selectedIds } },
      data: { salePriceToman: 1_100_000 },
    });
    await expect(landings.publicLanding(slug, 1, now)).resolves.toMatchObject({
      active: true,
      products: { total: 0, items: [] },
    });
    await expect(landings.placement('PRODUCT', ring.slug, now)).resolves.toBeNull();
    await expect(operations.read(created.id, {}, false, now)).resolves.toMatchObject({
      publication: 'EMPTY',
    });
    expect((await landings.sitemap(now)).entries.some((entry) => entry.slug === slug)).toBe(false);
    await campaigns.advance(end);
    await expect(landings.publicLanding(slug, 1, end)).resolves.toMatchObject({
      active: false,
      seoMode: 'RECURRING',
      products: { total: 0 },
    });

    await db.product.createMany({
      data: Array.from({ length: 13 }, (_, index) => ({
        slug: `${slug}-page-${index}`,
        name: `محصول آزمون ${index}`,
        status: 'ACTIVE',
      })),
    });
    const firstPage = await campaigns.selectProducts({ q: `${slug}-page` });
    const secondPage = await campaigns.selectProducts({ q: `${slug}-page`, page: 2 });
    expect(firstPage).toMatchObject({ page: 1, hasMore: true });
    expect(firstPage.items).toHaveLength(12);
    expect(secondPage).toMatchObject({ page: 2, hasMore: false });
    expect(secondPage.items).toHaveLength(1);
    expect(firstPage.items.map(({ id }) => id)).not.toContain(secondPage.items[0].id);
  } finally {
    await close();
  }
}, 120_000);
