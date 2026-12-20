import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../src/generated/prisma/client';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('filters campaigns before pagination and preserves mixed and legacy records', async () => {
  const config = new ConfigService();
  const prisma = new PrismaService(config);
  const rollback = new Error('Roll back the campaign list fixtures');

  try {
    await prisma.$transaction(
      async (db) => {
        const prefix = `list-${randomUUID()}`;
        const phone = `+0${BigInt(`0x${randomUUID().replaceAll('-', '').slice(0, 12)}`)}`;
        const owner = await db.user.create({ data: { phone } });
        const start = Date.UTC(2099, 0, 1);
        function campaign(
          label: string,
          order: number,
          kind: Prisma.CampaignCreateManyInput['kind'] = 'LEGACY',
          plannedChannelCostToman?: number,
        ) {
          const slug = `${prefix}-${label}`;
          return {
            id: randomUUID(),
            slug,
            trackingId: slug,
            kind,
            plannedChannelCostToman,
            ownerId: owner.id,
            name: label,
            goal: 'Test campaign list views',
            message: 'Test campaign list',
            channel: 'email',
            allProducts: true,
            budgetToman: 5_000,
            startsAt: new Date(start + order * 60_000),
            endsAt: new Date(start + 3_600_000),
          } satisfies Prisma.CampaignCreateManyInput;
        }

        const sales = Array.from({ length: 25 }, (_, i) => campaign(`sale-${i}`, i));
        const mixed = campaign('mixed', 25, 'MARKETING');
        const festival = campaign('festival', 26, 'FESTIVAL');
        const planned = campaign('planned', 27, 'LEGACY', 1_000);
        const recorded = campaign('recorded', 28);
        const legacy = campaign('legacy', 29, 'LEGACY', 0);
        const offer = {
          ...campaign('draft-offer', 30),
          channel: 'sales',
          managementPurpose: 'SALES' as const,
        };
        const rows = [...sales, mixed, festival, planned, recorded, legacy, offer];
        await db.campaignLinkIdentity.createMany({
          data: rows.map(({ trackingId }) => ({ id: trackingId, campaign: trackingId })),
        });
        await db.campaign.createMany({ data: rows });
        await db.campaignPromotion.createMany({
          data: [...sales, mixed, festival].map(
            ({ id }): Prisma.CampaignPromotionCreateManyInput => ({
              campaignId: id,
              actorUserId: owner.id,
              kind: 'PERCENT',
              value: 500,
              minSubtotalToman: 0,
              maxDiscountToman: 5_000,
              maxDiscountBps: 500,
              priority: 0,
            }),
          ),
        });
        await db.growthCampaignCost.create({
          data: {
            id: randomUUID(),
            campaignId: recorded.trackingId,
            source: 'test',
            medium: 'email',
            day: new Date(start),
            amountToman: 500,
          },
        });

        const service = new CampaignsService(
          db as unknown as PrismaService,
          new PublicMediaUrlService(config),
        );
        const salesFirst = await service.list({ view: 'sales' });
        expect(salesFirst.hasMore).toBe(true);
        expect(salesFirst.items.map(({ id }) => id)).toEqual(
          [offer, mixed, ...sales.slice(2).reverse()].map(({ id }) => id),
        );
        expect(salesFirst.items[0]).toMatchObject({
          id: offer.id,
          managementPurpose: 'SALES',
          salesDetails: {
            allProducts: true,
            quotaProducts: 0,
            discountBudgetToman: 5_000,
          },
        });
        expect(
          (await service.list({ page: 2, view: 'sales' })).items.slice(0, 2).map(({ id }) => id),
        ).toEqual([sales[1].id, sales[0].id]);
        expect((await service.list({ view: 'festivals' })).items[0]?.id).toBe(festival.id);
        expect(
          (await service.list({ view: 'marketing' })).items.slice(0, 3).map(({ id }) => id),
        ).toEqual([recorded, planned, mixed].map(({ id }) => id));
        expect((await service.list()).items.slice(0, 2).map(({ id }) => id)).toEqual([
          offer.id,
          legacy.id,
        ]);
        const filtered = await service.list({
          view: 'sales',
          salesKind: 'existing',
          q: 'sale-',
          status: 'DRAFT',
          sort: 'oldest',
          fromTehran: formatTehranDate(new Date(start)),
          toTehran: formatTehranDate(new Date(start + 120_000)),
        });
        expect(filtered.items.map(({ id }) => id)).toEqual([sales[0].id, sales[1].id]);
        await expect(
          service.list({ view: 'sales', salesKind: 'offers', q: 'draft-offer', status: 'ACTIVE' }),
        ).resolves.toMatchObject({ items: [] });
        throw rollback;
      },
      { timeout: 15_000 },
    );
  } catch (error) {
    if (error !== rollback) throw error;
  } finally {
    await prisma.$disconnect();
  }
}, 20_000);

it('pages through a 6,001-product catalog and restores selections with real inventory', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const campaigns = new CampaignsService(db, new PublicMediaUrlService(new ConfigService()));
  try {
    const prefix = `picker-${randomUUID()}`;
    const slug = (index: number) => `${prefix}-${String(index).padStart(4, '0')}`;
    const products = Array.from({ length: 6001 }, (_, index) => ({
      id: randomUUID(),
      slug: slug(index),
      name: slug(index),
      status: 'ACTIVE' as const,
      salePriceToman: 50_000,
    }));
    const draft = slug(6001);
    await db.product.createMany({
      data: [...products, { slug: draft, name: draft, status: 'DRAFT' }],
    });
    const variants = products.map(({ id, slug: sku }) => ({
      id: randomUUID(),
      productId: id,
      sku,
    }));
    await db.productVariant.createMany({ data: variants.slice(0, 3000) });
    await db.productVariant.createMany({ data: variants.slice(3000) });
    const warehouse = await db.warehouse.create({
      data: { code: prefix, name: prefix, isDefault: true },
    });
    await db.inventory.createMany({
      data: variants
        .filter((_, index) => index % 2 === 0)
        .map(({ id }) => ({ warehouseId: warehouse.id, variantId: id, onHand: 1 })),
    });

    await db.$executeRaw`ANALYZE`;
    const startedAt = performance.now();
    const first = await campaigns.selectProducts({ q: prefix });
    const second = await campaigns.selectProducts({ q: prefix, page: 2 });
    const last = await campaigns.selectProducts({ q: prefix, page: 501 });
    expect(first.items.map((item) => item.slug)).toEqual(products.slice(0, 12).map((p) => p.slug));
    expect(first.hasMore).toBe(true);
    expect(second.items.map((item) => item.slug)).toEqual(
      products.slice(12, 24).map((p) => p.slug),
    );
    expect(last).toMatchObject({
      page: 501,
      hasMore: false,
      items: [{ slug: slug(6000), defaultPriceToman: 50_000, availableQuantity: 1 }],
    });

    const stockPage = await campaigns.selectProducts({
      q: prefix,
      stock: 'in-stock',
      page: 251,
    });
    expect(stockPage).toMatchObject({
      page: 251,
      hasMore: false,
      items: [{ slug: slug(6000), availableQuantity: 1 }],
    });
    const restored = await campaigns.selectProducts({
      selected: [slug(6000), draft, ...products.slice(0, 60).map((p) => p.slug), slug(6000)],
    });
    expect(restored.items.map((item) => item.slug)).toEqual([
      ...products.slice(0, 60).map((p) => p.slug),
      slug(6000),
    ]);
    expect(restored.hasMore).toBe(false);
    console.info(
      `MCR-T22 catalog selection, 6,001 products, five reads: ${Math.round(performance.now() - startedAt)} ms`,
    );
    const bundle = await db.product.create({
      data: {
        slug: `${prefix}-bundle`,
        name: 'Bundle stock fixture',
        status: 'ACTIVE',
        purchaseMode: 'COMPOSITE',
        variants: {
          create: [variants[0], variants[2]].map(({ id }, index) => ({
            sku: `${prefix}-bundle-${index}`,
            inventoryMode: 'COMPONENTS',
            bundleComponents: { create: { componentVariantId: id, quantity: 1 } },
          })),
        },
      },
    });
    const bundleQuery = { q: bundle.id };
    expect(await campaigns.selectProducts({ ...bundleQuery, stock: 'in-stock' })).toMatchObject({
      items: [{ id: bundle.id, availableQuantity: 1 }],
    });
    await db.product.updateMany({
      where: { id: { in: [products[0].id, products[2].id] } },
      data: { status: 'DRAFT' },
    });
    expect(await campaigns.selectProducts({ ...bundleQuery, stock: 'out-of-stock' })).toMatchObject(
      { items: [{ id: bundle.id, availableQuantity: 0 }] },
    );
  } finally {
    await close();
  }
});
