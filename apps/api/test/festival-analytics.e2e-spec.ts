import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignOperationsCenterService } from '../src/modules/campaigns/campaign-operations-center.service';
import { FestivalAnalyticsService } from '../src/modules/campaigns/festival-analytics.service';
import {
  defaultFestivalMembership,
  festivalMembershipJson,
} from '../src/modules/campaigns/festival-membership';
import { festivalPublication } from '../src/modules/campaigns/festival-publication';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reports distinct item scopes, one order, and a later partial refund without restating the sale', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({});
    const media = new PublicMediaUrlService(config);
    const catalog = new CatalogService(db, media);
    const landingService = new CampaignLandingsService(db, catalog, media);
    const operations = new CampaignOperationsCenterService(db, catalog, landingService, media);
    const analytics = new FestivalAnalyticsService(db, operations);
    const starts = new Date('2026-12-10T08:00:00Z');
    const registered = new Date('2026-12-10T09:00:00Z');
    const paid = new Date('2026-12-10T09:05:00Z');
    const ends = new Date('2026-12-10T18:00:00Z');
    const refundTime = new Date('2026-12-12T10:00:00Z');
    const owner = await db.user.create({ data: { phone: '+982100003939' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'mcr-report', name: 'انبار گزارش' },
    });
    const firstCategory = await db.category.create({
      data: { slug: 'report-rings', name: 'انگشتر' },
    });
    const secondCategory = await db.category.create({
      data: { slug: 'report-gifts', name: 'هدیه' },
    });
    const item = (slug: string, salePriceToman: number) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman,
          variants: { create: { sku: slug, name: 'واریانت آزمون', salePriceToman } },
        },
        include: { variants: true },
      });
    const member = await item('report-member', 1_500_000);
    const outside = await item('report-outside', 2_000_000);
    await db.productCategory.createMany({
      data: [
        { productId: member.id, categoryId: firstCategory.id, assignedAt: starts },
        { productId: member.id, categoryId: secondCategory.id, assignedAt: paid },
      ],
    });
    const activity = async (slug: string, festivalId?: string) => {
      await db.campaignLinkIdentity.create({ data: { id: slug, campaign: slug } });
      return db.campaign.create({
        data: {
          slug,
          name: slug,
          trackingId: slug,
          ownerId: owner.id,
          activityVersion: 2,
          goal: 'آزمون گزارش جشنواره',
          message: 'گزارش اقلام خرید',
          channel: festivalId ? 'sales' : 'email',
          kind: festivalId ? 'LEGACY' : 'FESTIVAL',
          ...(festivalId ? { managementPurpose: 'SALES', salesFestivalId: festivalId } : {}),
          status: 'ENDED',
          startsAt: starts,
          endsAt: ends,
          budgetToman: festivalId ? 1_000_000 : 0,
          allProducts: true,
        },
      });
    };
    const festival = await activity('report-festival');
    const first = await activity('report-offer-a', festival.id);
    const second = await activity('report-offer-b', festival.id);
    await db.campaignPromotion.createMany({
      data: [first, second].map(({ id: campaignId }) => ({
        campaignId,
        actorUserId: owner.id,
        kind: 'PERCENT',
        value: 1000,
        minSubtotalToman: 0,
        maxDiscountToman: 500_000,
        maxDiscountBps: 5000,
        priority: 1,
      })),
    });
    const landing = await db.campaignLanding.create({
      data: {
        campaignId: festival.id,
        slug: festival.slug,
        title: festival.name,
        story: 'جشنوارهٔ گزارش',
        seoMode: 'RECURRING',
        collectionMode: 'MANUAL',
        manualProductIds: [member.id],
        filters: festivalMembershipJson({ ...defaultFestivalMembership, fixedIds: [member.id] }),
      },
    });
    await db.campaignRevision.createMany({
      data: [
        {
          campaignId: festival.id,
          version: 1,
          action: 'PUBLISH',
          recordedAt: starts,
          snapshot: {
            status: 'ACTIVE',
            endsAt: ends.toISOString(),
            publishedLanding: festivalPublication(festival, { ...landing, placements: [] }),
          },
        },
        {
          campaignId: festival.id,
          version: 2,
          action: 'END',
          recordedAt: ends,
          snapshot: { status: 'ENDED' },
        },
      ],
    });
    await db.campaignQuota.create({
      data: { campaignId: first.id, productId: member.id, limit: 10, manualSold: 3 },
    });
    const createOrder = async (
      name: string,
      flags: {
        member?: boolean;
        attributed?: boolean;
        offer?: boolean;
        failed?: boolean;
        wallet?: number;
      },
    ) => {
      const memberLine = randomUUID();
      const wallet = flags.wallet ?? 0;
      const merchandise = flags.member ? 5_000_000 : 2_000_000;
      const discount = flags.offer ? 300_000 : 0;
      const total = merchandise - discount - wallet;
      const offers = [first, second].map((offer, index) => {
        const allocation = {
          orderItemId: memberLine,
          quantity: 1,
          unitRegularToman: 1_500_000,
          unitBaseToman: 1_600_000,
        };
        return {
          campaignId: offer.id,
          name: offer.name,
          ruleVersion: 1,
          items: [{ ...allocation, discountToman: 100_000 * (index + 1) }],
          ...(index === 0 ? { shippingQualifiers: [allocation] } : {}),
        };
      });
      return db.order.create({
        data: {
          orderNumber: name,
          userId: owner.id,
          warehouseId: warehouse.id,
          createdAt: registered,
          ...(flags.failed ? {} : { paidAt: paid, status: 'PAID' }),
          merchandiseTotalToman: merchandise,
          grandTotalToman: total,
          discountTotalToman: discount,
          walletAppliedToman: wallet,
          reservationExpiresAt: ends,
          items: {
            create: [
              {
                variantId: outside.variants[0].id,
                quantity: 1,
                productNameSnapshot: outside.name,
                skuSnapshot: outside.slug,
                unitSalePriceToman: 2_000_000,
                lineTotalToman: 2_000_000,
              },
              ...(flags.member
                ? [
                    {
                      id: memberLine,
                      variantId: member.variants[0].id,
                      quantity: 2,
                      productNameSnapshot: member.name,
                      skuSnapshot: member.slug,
                      unitSalePriceToman: 1_500_000,
                      lineTotalToman: 3_000_000,
                    },
                  ]
                : []),
            ],
          },
          payment: {
            create: {
              amountToman: total,
              ...(flags.failed ? {} : { status: 'PAID', paidAt: paid }),
            },
          },
          ...(flags.attributed
            ? {
                attribution: {
                  create: {
                    campaignId: festival.trackingId,
                    policyVersion: 1,
                    model: 'LAST_NON_DIRECT',
                    windowDays: 7,
                    firstTouch: {},
                    lastTouch: {},
                    source: 'email',
                    medium: 'crm',
                    attributedAt: registered,
                  },
                },
              }
            : {}),
          ...(flags.offer
            ? {
                priceQuote: {
                  create: {
                    tokenHash: '0'.repeat(64),
                    snapshot: { version: 2, offerPlan: { offers } },
                    merchandiseDiscountToman: 300_000,
                    shippingDiscountToman: 50_000,
                    offerCommitments: {
                      create: [first, second].map((offer, index) => ({
                        campaignId: offer.id,
                        merchandiseDiscountToman: 100_000 * (index + 1),
                        shippingDiscountToman: index === 0 ? 50_000 : 0,
                        state: 'CAPTURED',
                      })),
                    },
                  },
                },
              }
            : {}),
        },
        include: { items: true, payment: true },
      });
    };
    await createOrder('REPORT-MEMBER', { member: true });
    const discounted = await createOrder('REPORT-OFFER', {
      member: true,
      offer: true,
      wallet: 100_000,
    });
    await createOrder('REPORT-SOURCE', { attributed: true });
    await createOrder('REPORT-OVERLAP', { member: true, offer: true, attributed: true });
    await createOrder('REPORT-PENDING', { attributed: true, failed: true });
    const period = { from: '2026-12-10', to: '2026-12-10' };
    const original = await analytics.read(festival.id, period);
    expect(original).toMatchObject({
      totals: { orders: 5, confirmedOrders: 4, collectedToman: 16_300_000 },
      breakdown: {
        membershipBasis: 'FIXED',
        memberOrders: 3,
        memberUnits: 6,
        memberMerchandiseToman: 9_000_000,
        offerOrders: 2,
        offerUnits: 4,
        offerMerchandiseToman: 6_000_000,
        attributedOrders: 2,
        attributedMerchandiseToman: 7_000_000,
        relatedMerchandiseToman: 13_000_000,
        wholeOrderMerchandiseToman: 17_000_000,
      },
      finance: {
        ordinaryDiscountToman: 400_000,
        extraMerchandiseDiscountToman: 600_000,
        shippingDiscountToman: 100_000,
        walletAppliedToman: 100_000,
        refundedToman: 0,
        netCollectedToman: 16_300_000,
        advertisingCostToman: null,
        grossMarginBeforeServiceCostsToman: null,
      },
      quota: { manualSold: 3 },
      budget: { discountBudgetToman: 2_000_000, committedDiscountToman: 700_000, usedOrders: 2 },
    });
    expect(original.topCategories.filter(({ slug }) => slug !== null)).toMatchObject([
      { slug: firstCategory.slug, amountToman: 9_000_000, units: 6 },
    ]);
    await expect(
      analytics.read(festival.id, {
        ...period,
        section: 'variants',
        category: secondCategory.slug,
      }),
    ).resolves.toMatchObject({
      breakdown: { relatedMerchandiseToman: 9_000_000, wholeOrderMerchandiseToman: 15_000_000 },
      groups: [{ key: member.variants[0].id, units: 6, amountToman: 9_000_000 }],
    });
    await db.growthCampaignCost.create({
      data: {
        id: randomUUID(),
        campaignId: festival.trackingId,
        source: 'email',
        medium: 'crm',
        day: new Date('2026-12-10'),
        amountToman: 0,
      },
    });
    const returnLine = discounted.items.find(
      ({ variantId }) => variantId === member.variants[0].id,
    )!;
    const returned = await db.orderReturn.create({
      data: {
        orderId: discounted.id,
        status: 'RECEIVED',
        receivedAt: refundTime,
        receivedByUserId: owner.id,
        items: { create: { orderItemId: returnLine.id, quantity: 1, disposition: 'RESTOCK' } },
      },
    });
    await db.payment.update({
      where: { id: discounted.payment!.id },
      data: {
        status: 'PARTIALLY_REFUNDED',
        refundedAmountToman: 1_400_000,
        refundAllocatedToman: 1_400_000,
        refunds: {
          create: {
            orderReturnId: returned.id,
            idempotencyKey: 'report-refund',
            status: 'CONFIRMED',
            amountToman: 1_400_000,
            confirmedByUserId: owner.id,
            confirmedAt: refundTime,
            externalReference: 'report-refund-reference',
            resolutionNote: 'آزمون بازپرداخت جزئی',
          },
        },
      },
    });
    await expect(analytics.read(festival.id, period)).resolves.toMatchObject({
      totals: original.totals,
      breakdown: original.breakdown,
      finance: { refundedToman: 0, advertisingCostToman: 0, netCollectedToman: 16_300_000 },
    });
    await expect(
      analytics.read(festival.id, {
        from: '2026-12-12',
        to: '2026-12-12',
        section: 'adjustments',
        product: member.slug,
      }),
    ).resolves.toMatchObject({
      totals: { confirmedOrders: 0, collectedToman: 0 },
      finance: { refundedToman: 1_400_000, netCollectedToman: -1_400_000, returnedUnits: 1 },
      daily: [{ day: '2026-12-12', confirmedOrders: 0, refundedToman: 1_400_000 }],
      adjustments: expect.arrayContaining([
        expect.objectContaining({ kind: 'RETURN', units: 1, orderId: discounted.id }),
        expect.objectContaining({ kind: 'REFUND', amountToman: 1_400_000, orderId: discounted.id }),
      ]),
    });
  } finally {
    await close();
  }
});
