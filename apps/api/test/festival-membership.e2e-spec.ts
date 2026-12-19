import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import type {
  CampaignCollectionFiltersDto,
  FestivalMembershipDto,
} from '../src/modules/campaigns/dto/campaign-landing.dto';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('preserves fixed festival membership, publishes without a festival discount and limits linked checkout offers', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({ CAMPAIGN_V2_CHECKOUT_ENABLED: true });
    const media = new PublicMediaUrlService(config);
    const promotions = new PromotionsService(db, config);
    const catalog = new CatalogService(db, media, undefined, promotions);
    const landings = new CampaignLandingsService(db, catalog, media, undefined, config);
    const campaigns = new CampaignsService(db, media, landings, config);
    const owner = await db.user.create({ data: { phone: '+982100002626' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-t26', name: 'انبار', isDefault: true },
    });
    const brand = await db.brand.create({ data: { slug: 'mcr-t26-brand', name: 'برند آزمون' } });
    const add = (slug: string, stock: number, pickedBrand = false) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman: 500_000,
          campaignBasePriceToman: 500_000,
          ...(pickedBrand ? { brandId: brand.id } : {}),
          variants: {
            create: {
              sku: slug,
              inventories: { create: { warehouseId: warehouse.id, onHand: stock } },
            },
          },
        },
        include: { variants: true },
      });
    const main = await add('mcr-t26-main', 3, true);
    const omitted = await add('mcr-t26-excluded', 3, true);
    const out = await add('mcr-t26-no-stock', 0, true);
    const manual = await add('mcr-t26-extra', 0);
    const outside = await add('mcr-t26-outside', 3);
    const now = new Date();
    const start = formatTehranDate(new Date(+now - 3_600_000));
    const end = formatTehranDate(new Date(+now + 3_600_000));
    const draft = {
      activityVersion: 2 as const,
      name: 'جشنوارهٔ آزمایشی',
      goal: 'آزمون',
      message: 'آزمون',
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      budgetToman: 0,
      startsTehran: start,
      endsTehran: end,
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const page = (slug: string) => ({
      slug,
      title: 'مجموعهٔ آزمایشی',
      story: 'معرفی مجموعه',
      seoMode: 'TEMPORARY' as const,
    });
    const slug = 'festival-membership-t26';
    const festival = await campaigns.create(
      { ...draft, slug, kind: 'FESTIVAL', festivalPage: page(slug) },
      owner.id,
    );
    const library = await campaigns.create(
      { ...draft, slug: 'festival-library-t26', kind: 'FESTIVAL' },
      owner.id,
    );
    await landings.save(
      library.id,
      {
        ...page('festival-library-t26'),
        expectedRevision: library.revision,
        collectionMode: 'MANUAL',
        manualProductSlugs: [main.slug],
        filters: {},
        placements: [],
      },
      owner.id,
    );
    const defaults = {
      stability: 'DYNAMIC' as const,
      includeSlugs: [],
      excludeSlugs: [],
      showOutOfStock: false,
    };
    const save = async (
      festivalMembership: FestivalMembershipDto,
      filters: CampaignCollectionFiltersDto = {},
    ) => {
      const { revision, landing } = await landings.editor(festival.id);
      return landings.save(
        festival.id,
        { ...landing!, expectedRevision: revision, filters, festivalMembership },
        owner.id,
      );
    };
    async function count() {
      const { landing } = await landings.editor(festival.id);
      return (await landings.preview(festival.id, landing!)).total;
    }
    expect(await count()).toBe(3);
    await save({
      ...defaults,
      mode: 'EXISTING',
      sourceId: library.id,
      includeSlugs: [outside.slug],
    });
    expect(await count()).toBe(2);
    await save({ ...defaults, mode: 'MANUAL', stability: 'FIXED', includeSlugs: [main.slug] });
    expect(await count()).toBe(1);
    await expect(
      save({ ...defaults, mode: 'RULES', includeSlugs: [main.slug], excludeSlugs: [main.slug] }),
    ).rejects.toThrow('valid festival members');

    const rules = {
      ...defaults,
      mode: 'RULES' as const,
      stability: 'FIXED' as const,
      includeSlugs: [manual.slug],
      excludeSlugs: [omitted.slug],
      showOutOfStock: true,
    };
    await save(rules, { brands: [brand.slug] });
    expect(await count()).toBe(3);
    const late = await add('mcr-t26-late', 3, true);
    await save({ ...rules, showOutOfStock: false }, { brands: [brand.slug] });
    expect(await count()).toBe(1);
    await save({ ...rules, stability: 'DYNAMIC' }, { brands: [brand.slug] });
    expect(await count()).toBe(4);
    const membersQuery = { scope: 'festival-members' as const, campaignId: festival.id };
    const dynamicMembers = await campaigns.selectProducts({ ...membersQuery, q: late.slug });
    expect(dynamicMembers.items.map(({ slug }) => slug)).toEqual([late.slug]);
    await save(rules, { brands: [brand.slug] });
    const future = await add('mcr-t26-future', 3, true);
    expect(await count()).toBe(4);

    const sale = await campaigns.create(
      {
        ...draft,
        slug: 'offer-t26-main',
        managementPurpose: 'SALES',
        salesFestivalId: festival.id,
        salesScopeMode: 'DYNAMIC',
        allProducts: false,
        productSlugs: [main.slug, outside.slug],
        budgetToman: 80_000,
      },
      owner.id,
    );
    const second = await campaigns.create(
      { ...draft, slug: 'offer-t26-second', managementPurpose: 'SALES', budgetToman: 12_000 },
      owner.id,
    );
    const attach = {
      salesFestivalId: festival.id,
      expectedRevision: second.revision,
      reason: 'آزمون اتصال',
      requestId: randomUUID(),
    };
    const attachable = await campaigns.relatedActivities(festival.id, 1, {
      role: 'SALES',
      selection: 'available',
    });
    expect(attachable.items.map(({ id }) => id)).toEqual([second.id]);
    const [linked, replayed] = await Promise.all([
      campaigns.updateRelationships(second.id, attach, owner.id),
      campaigns.updateRelationships(second.id, attach, owner.id),
    ]);
    expect(linked.revision).toBe(replayed.revision);
    await expect(
      campaigns.update(
        festival.id,
        {
          ...draft,
          budgetToman: 100,
          expectedRevision: (await campaigns.detail(festival.id, 1)).revision,
        },
        owner.id,
      ),
    ).rejects.toThrow('linked campaign activities');
    const marketing = await campaigns.create(
      {
        ...draft,
        slug: 'marketing-t26',
        kind: 'MARKETING',
        channel: 'instagram',
        budgetToman: 25_000,
        marketing: {
          destinationPath: '/products',
          relatedFestivalId: festival.id,
          relatedSalesCampaignId: sale.id,
        },
      },
      owner.id,
    );
    const { trackingId } = await campaigns.detail(marketing.id, 1);
    await db.growthCampaignCost.create({
      data: {
        id: randomUUID(),
        campaignId: trackingId,
        source: 'instagram',
        medium: 'social',
        day: new Date(),
        amountToman: 9_000,
      },
    });
    const totals = await campaigns.relatedActivities(festival.id, 1, {}, true);
    expect(totals.items).toHaveLength(3);
    expect(totals.totals).toEqual({
      salesBudgetToman: 92_000,
      plannedMarketingCostToman: 25_000,
      recordedMarketingCostToman: 9_000,
    });
    expect((await campaigns.relatedActivities(festival.id, 1)).totals).not.toHaveProperty(
      'recordedMarketingCostToman',
    );
    expect(await db.campaignQuota.count({ where: { campaignId: festival.id } })).toBe(0);
    async function move(id: string, action: 'APPROVE' | 'PUBLISH_NOW') {
      const { revision } = await campaigns.detail(id, 1);
      return campaigns.transition(
        id,
        { action, expectedRevision: revision, requestId: randomUUID() },
        owner.id,
      );
    }
    await move(festival.id, 'APPROVE');
    await move(festival.id, 'PUBLISH_NOW');
    const publicPage = await landings.publicLanding(slug, 1);
    expect(publicPage.products.items.map(({ slug }) => slug).sort()).toEqual(
      [main.slug, out.slug, late.slug, manual.slug].sort(),
    );
    expect(publicPage.products.items.find(({ slug }) => slug === out.slug)?.availableQuantity).toBe(
      0,
    );
    expect(publicPage.products.items.some(({ slug }) => slug === future.slug)).toBe(false);
    await promotions.save(
      sale.id,
      {
        kind: 'PERCENT',
        value: 1000,
        minSubtotalToman: 0,
        maxDiscountToman: 70_000,
        maxDiscountBps: 5000,
        priority: 1,
        bundleProductSlugs: [],
        expectedVersion: 0,
        v2Policy: { scopeMode: 'DYNAMIC' },
      },
      owner.id,
    );
    expect((await campaigns.publicationGate(sale.id, 'PUBLISH_NOW')).warnings).toContain(
      'Some offer products are outside the linked festival and will not receive this discount.',
    );
    expect(
      await promotions.batchPricePreview(sale.id, { productSlugs: [main.slug, outside.slug] }),
    ).toMatchObject({
      items: [
        { inScope: true },
        {
          inScope: false,
          prices: expect.arrayContaining([expect.objectContaining({ offer: null })]),
        },
      ],
    });
    await move(sale.id, 'PUBLISH_NOW');
    const basket = [main, outside].map((product) => ({
      lineId: product.id,
      variantId: product.variants[0].id,
      activeVariantCount: 1,
      productId: product.id,
      categoryIds: [],
      quantity: 1,
      unitSalePriceToman: 500_000,
      campaignBasePriceToman: 500_000,
    }));
    const plan = await db.$transaction((tx) =>
      promotions.checkoutOfferPlan(tx, basket, 0, now, null),
    );
    expect(plan?.offers).toMatchObject([
      { campaignId: sale.id, items: [{ lineId: main.id, discountToman: 50_000 }] },
    ]);
    const tiles = await promotions.catalogOfferPrices(db, [main.id, outside.id]);
    expect(tiles.products.get(main.id)?.price?.finalToman).toBe(450_000);
    expect(tiles.products.has(outside.id)).toBe(false);
    const members = await campaigns.selectProducts(membersQuery);
    expect(members.items.map(({ slug }) => slug).sort()).toEqual(
      [main.slug, out.slug, late.slug, manual.slug].sort(),
    );
    const unavailable = await campaigns.selectProducts({ ...membersQuery, stock: 'out-of-stock' });
    expect(unavailable.items.map(({ slug }) => slug).sort()).toEqual(
      [out.slug, manual.slug].sort(),
    );
    await expect(
      campaigns.selectProducts({ ...membersQuery, selected: [omitted.slug], variantPage: 1 }),
    ).resolves.toMatchObject({ items: [], hasMore: false });
    await expect(
      campaigns.selectProducts({ ...membersQuery, campaignId: sale.id }),
    ).rejects.toThrow('festival identifier');
    await db.productVariant.createMany({
      data: Array.from({ length: 12 }, (_, index) => ({
        productId: main.id,
        sku: `variant-${String(index + 1).padStart(2, '0')}`,
      })),
    });
    const variants = { ...membersQuery, selected: [main.slug] };
    const first = await campaigns.selectProducts({ ...variants, variantPage: 1 });
    expect(first.hasMore).toBe(true);
    expect(first.items[0].variantPreview).toHaveLength(12);
    await expect(campaigns.selectProducts({ ...variants, variantPage: 2 })).resolves.toMatchObject({
      hasMore: false,
      page: 2,
      items: [{ variantCount: 13, variantPreview: [{ sku: 'variant-12' }] }],
    });
    const { revision } = await campaigns.detail(festival.id, 1);
    await campaigns.transition(
      festival.id,
      { action: 'END', expectedRevision: revision, requestId: randomUUID() },
      owner.id,
    );
    expect(
      (await campaigns.selectProducts(membersQuery)).items.map(({ slug }) => slug).sort(),
    ).toEqual(members.items.map(({ slug }) => slug).sort());
  } finally {
    await close();
  }
});
