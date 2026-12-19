import { ConfigService } from '@nestjs/config';

import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import {
  defaultFestivalMembership,
  festivalMembershipJson,
} from '../src/modules/campaigns/festival-membership';
import { festivalPublication } from '../src/modules/campaigns/festival-publication';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('keeps published product IDs through history and reads current stock, price and independent offers', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService();
    const media = new PublicMediaUrlService(config);
    const promotions = new PromotionsService(db, config);
    const landings = new CampaignLandingsService(
      db,
      new CatalogService(db, media, undefined, promotions),
      media,
    );
    const owner = await db.user.create({ data: { phone: '+982100004242' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'history-fixture', name: 'انبار', isDefault: true },
    });
    const addProduct = (suffix: string) =>
      db.product.create({
        data: {
          slug: `history-${suffix}`,
          name: `محصول ${suffix}`,
          status: 'ACTIVE',
          salePriceToman: 500_000,
          variants: {
            create: {
              sku: `HISTORY-${suffix}`,
              inventories: { create: { warehouseId: warehouse.id, onHand: 3 } },
            },
          },
        },
        include: { variants: true },
      });
    const products = [];
    for (let index = 0; index < 27; index++)
      products.push(await addProduct(String(index).padStart(2, '0')));
    const [repriced, soldOut, removed, disabled] = products;
    const now = new Date();
    const at = (hours: number) => new Date(+now + hours * 3_600_000);
    const createActivity = async (slug: string, kind: 'FESTIVAL' | 'LEGACY', end: Date) => {
      await db.campaignLinkIdentity.create({ data: { id: slug, campaign: slug } });
      return db.campaign.create({
        data: {
          slug,
          trackingId: slug,
          kind,
          status: 'ACTIVE',
          name: slug,
          goal: 'آزمون مجموعهٔ تاریخی',
          message: 'آزمون',
          channel: 'email',
          startsAt: at(-3),
          endsAt: end,
          ownerId: owner.id,
          allProducts: true,
          budgetToman: 1_000_000,
        },
      });
    };
    const festival = await createActivity('history-festival', 'FESTIVAL', at(-1));
    const dynamic = {
      ...defaultFestivalMembership,
      config: { ...defaultFestivalMembership.config, showOutOfStock: true },
    };
    const originalLanding = await db.campaignLanding.create({
      data: {
        campaignId: festival.id,
        slug: festival.slug,
        seoMode: 'RECURRING',
        title: 'مجموعهٔ قبلی',
        story: 'معرفی مجموعهٔ ثبت‌شده در زمان انتشار.',
        collectionMode: 'FILTERED',
        filters: { festivalMembership: festivalMembershipJson(dynamic) },
      },
      include: { placements: true },
    });
    const publish = await db.$transaction(async (tx) => {
      const result = await landings.recordPublication(tx, festival);
      await tx.campaignRevision.create({
        data: {
          campaignId: festival.id,
          version: festival.revision,
          action: 'PUBLISH',
          snapshot: { publishedLanding: result.publishedLanding },
        },
      });
      return result.publishedLanding;
    });
    expect(publish.membershipRevision).toBe(festival.revision);
    expect(await db.festivalPublishedMember.count({ where: { campaignId: festival.id } })).toBe(27);

    const laterProduct = await addProduct('post-publication');
    await db.campaignLanding.update({
      where: { campaignId: festival.id },
      data: {
        title: 'متن منتشرنشده',
        filters: { minimumQuantity: 50 },
      },
    });
    await db.product.update({ where: { id: repriced.id }, data: { salePriceToman: 800_000 } });
    await db.product.update({ where: { id: removed.id }, data: { deletedAt: now } });
    await db.product.update({ where: { id: disabled.id }, data: { status: 'DRAFT' } });
    await db.inventory.updateMany({
      where: { variantId: soldOut.variants[0].id },
      data: { onHand: 0 },
    });

    // A prior festival and an independent offer can overlap the read. Only the independent offer is rendered.
    const unrelated = await createActivity('history-independent', 'LEGACY', at(3));
    const otherFestival = await createActivity('history-different-festival', 'FESTIVAL', at(3));
    await db.campaignPromotion.createMany({
      data: [festival, unrelated, otherFestival].map((campaign) => ({
        campaignId: campaign.id,
        actorUserId: owner.id,
        kind: 'PERCENT',
        value: campaign.id === unrelated.id ? 1000 : 3000,
        minSubtotalToman: 0,
        maxDiscountToman: 250_000,
        maxDiscountBps: 5000,
        priority: campaign.id === unrelated.id ? 1 : 50,
      })),
    });
    await db.campaignQuota.create({
      data: { campaignId: festival.id, productId: repriced.id, limit: 10 },
    });
    const first = await landings.publicLanding(festival.slug, 1, now);
    const second = await landings.publicLanding(festival.slug, 2, now);
    expect(first).toMatchObject({
      title: originalLanding.title,
      active: false,
      historicalStatus: 'ENDED',
      products: { total: 25, totalPages: 2, page: 1 },
      seo: { indexable: false },
    });
    expect(first).not.toHaveProperty('design');
    expect(first).not.toHaveProperty('endsAt');
    expect(first.products.items).toHaveLength(24);
    expect(second.products).toMatchObject({ page: 2, total: 25 });
    expect(second.products.items).toHaveLength(1);
    const items = [...first.products.items, ...second.products.items];
    expect(new Set(items.map(({ id }) => id)).size).toBe(25);
    for (const product of [laterProduct, removed, disabled])
      expect(items.map(({ id }) => id)).not.toContain(product.id);
    const card = items.find(({ id }) => id === repriced.id);
    expect(card).toMatchObject({
      salePriceToman: 800_000,
      campaignOffer: { campaignId: unrelated.id, price: { finalToman: 720_000 } },
    });
    expect(card).not.toHaveProperty('campaignQuota');
    expect(items.find(({ id }) => id === soldOut.id)).toMatchObject({
      availableQuantity: 0,
      campaignOffer: null,
    });
    await expect(landings.publicLanding(festival.slug, 3, now)).rejects.toThrow('page not found');

    await db.campaign.update({
      where: { id: festival.id },
      data: { status: 'PAUSED', endsAt: at(1) },
    });
    await expect(landings.publicLanding(festival.slug, 1, now)).resolves.toMatchObject({
      historicalStatus: 'PAUSED',
      products: { total: 25 },
    });
    await db.campaign.update({
      where: { id: festival.id },
      data: { status: 'ENDED', archivedAt: now },
    });
    await expect(landings.publicLanding(festival.slug, 1, now)).resolves.toMatchObject({
      historicalStatus: 'ENDED',
      products: { total: 25 },
    });
    expect((await landings.sitemap(now)).entries.every(({ slug }) => slug !== festival.slug)).toBe(
      true,
    );

    // Older dynamic snapshots are intentionally kept as an introduction and catalog link.
    const previousVersion = festivalPublication(festival, originalLanding);
    await db.campaignLanding.update({
      where: { campaignId: festival.id },
      data: { publication: previousVersion },
    });
    await expect(landings.publicLanding(festival.slug, 1, now)).resolves.toMatchObject({
      historicalStatus: 'ENDED',
      ctaPath: '/products',
      products: { total: 0 },
    });

    const fixed = festivalPublication(festival, {
      ...originalLanding,
      filters: {
        festivalMembership: festivalMembershipJson({
          ...dynamic,
          config: { ...dynamic.config, stability: 'FIXED', showOutOfStock: false },
          fixedIds: [repriced.id, soldOut.id, removed.id],
        }),
      },
    });
    await db.campaignLanding.update({
      where: { campaignId: festival.id },
      data: { publication: fixed },
    });
    await expect(landings.publicLanding(festival.slug, 1, now)).resolves.toMatchObject({
      products: { total: 1, items: [{ id: repriced.id }] },
    });
  } finally {
    await close();
  }
});
