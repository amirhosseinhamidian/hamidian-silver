import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignOperationsCenterService } from '../src/modules/campaigns/campaign-operations-center.service';
import { festivalAnalyticsQuery } from '../src/modules/campaigns/festival-analytics-query';
import { festivalReportPeriod } from '../src/modules/campaigns/festival-report-period';
import { festivalReportMembership } from '../src/modules/campaigns/festival-report-membership';
import { FestivalAnalyticsService } from '../src/modules/campaigns/festival-analytics.service';
import {
  defaultFestivalMembership,
  festivalMembershipJson,
} from '../src/modules/campaigns/festival-membership';
import { festivalPublication } from '../src/modules/campaigns/festival-publication';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('uses Tehran civil days, caps long activity defaults, and keeps future ranges valid', () => {
  const startsAt = new Date('2026-09-01T22:00:00Z');
  const endsAt = new Date('2026-12-09T20:30:00Z');
  const activity = { startsAt, endsAt };
  expect(festivalReportPeriod(activity, new Date('2026-12-19'))).toEqual({
    period: { from: '2026-09-09', to: '2026-12-09', timezone: 'Asia/Tehran' },
    defaultPeriodCapped: true,
  });
  expect(festivalReportPeriod(activity, new Date('2026-08-30')).period).toMatchObject({
    from: '2026-09-02',
    to: '2026-09-02',
  });
  expect(() => festivalReportPeriod(activity, endsAt, { from: '2026-11-31' })).toThrow();
});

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
    await db.campaignQuota.createMany({
      data: [
        { campaignId: first.id, productId: member.id, limit: 10, manualSold: 3 },
        { campaignId: second.id, productId: outside.id, limit: 5, manualSold: 0 },
      ],
    });
    const createOrder = async (
      name: string,
      flags: {
        member?: boolean;
        attributed?: boolean;
        offer?: boolean;
        failed?: boolean;
        wallet?: number;
        buyer?: string;
        purchasedAt?: Date;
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
          userId: flags.buyer ?? owner.id,
          warehouseId: warehouse.id,
          createdAt: flags.purchasedAt ?? registered,
          ...(flags.failed ? {} : { paidAt: flags.purchasedAt ?? paid, status: 'PAID' }),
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
              ...(flags.failed ? {} : { status: 'PAID', paidAt: flags.purchasedAt ?? paid }),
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
    await createOrder('REPORT-OLDER', { purchasedAt: new Date('2026-12-09T10:00:00Z') });
    const newBuyer = await db.user.create({ data: { phone: '+982100004040' } });
    await createOrder('REPORT-MEMBER', { member: true });
    const discounted = await createOrder('REPORT-OFFER', {
      member: true,
      offer: true,
      wallet: 100_000,
    });
    await createOrder('REPORT-SOURCE', { attributed: true, buyer: newBuyer.id });
    const overlap = await createOrder('REPORT-OVERLAP', {
      member: true,
      offer: true,
      attributed: true,
    });
    await createOrder('REPORT-PENDING', { attributed: true, failed: true });
    const period = { from: '2026-12-10', to: '2026-12-10' };
    const original = await analytics.read(festival.id, {});
    expect(original).toMatchObject({
      period: { ...period, timezone: 'Asia/Tehran' },
      audience: { newCustomers: 1, returningCustomers: 1, cacToman: null, roas: null },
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
    await expect(
      analytics.read(festival.id, {
        ...period,
        section: 'variants',
        sortBy: 'amount',
        sort: 'asc',
        limit: 1,
        compare: first.id,
      }),
    ).resolves.toMatchObject({
      hasMore: true,
      groups: [{ key: outside.variants[0].id, amountToman: 4_000_000 }],
      comparison: {
        id: first.id,
        activityType: 'SALES',
        period,
        confirmedOrders: 2,
        collectedToman: 9_300_000,
        discountToman: 300_000,
        daily: [{ day: period.from, collectedToman: 9_300_000 }],
      },
    });
    await expect(
      analytics.read(festival.id, {
        ...period,
        section: 'products',
        sortBy: 'discount',
        sort: 'desc',
      }),
    ).resolves.toMatchObject({
      groups: [
        { slug: member.slug, extraDiscountToman: 600_000 },
        { slug: outside.slug, extraDiscountToman: 0 },
      ],
    });
    await expect(
      analytics.read(festival.id, {
        ...period,
        section: 'quotas',
        sortBy: 'remaining',
        sort: 'asc',
      }),
    ).resolves.toMatchObject({
      quotaItems: [
        { name: outside.name, remaining: 5 },
        { name: member.name, remaining: 7 },
      ],
    });
    await expect(
      analytics.read(festival.id, {
        ...period,
        section: 'quotas',
        sortBy: 'remaining',
        product: member.slug,
      }),
    ).resolves.toMatchObject({ quotaItems: [{ name: member.name }], quota: { products: 2 } });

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
      audience: { cacToman: null, roas: null },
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
    await db.growthCampaignCost.updateMany({
      where: { campaignId: festival.trackingId },
      data: { amountToman: 100_000 },
    });
    await expect(analytics.read(festival.id, period)).resolves.toMatchObject({
      audience: { newCustomers: 1, returningCustomers: 1, cacToman: 100_000, roas: 67 },
    });
    await expect(
      analytics.read(festival.id, { ...period, product: outside.slug }),
    ).resolves.toMatchObject({
      audience: { cacToman: null, roas: null },
    });
    await db.orderAttribution.update({
      where: { orderId: overlap.id },
      data: { medium: 'unmatched' },
    });
    await expect(analytics.read(festival.id, period)).resolves.toMatchObject({
      audience: { cacToman: null, roas: null },
    });

    if (process.env.MCR_REPORT_EXPLAIN === '1') {
      const start = Date.now();
      const concurrent = await Promise.all(
        Array.from({ length: 4 }, () =>
          analytics.read(festival.id, {
            from: '2026-10-01',
            to: '2026-12-31',
            section: 'variants',
            sortBy: 'amount',
          }),
        ),
      );
      expect(concurrent.every((report) => report.daily.length === 92)).toBe(true);
      process.stdout.write(
        `Festival report load (four concurrent 92-day reads): ${Date.now() - start} ms\n`,
      );
      const membership = await festivalReportMembership(db, festival, landing);
      const query = festivalAnalyticsQuery(
        festival,
        {
          from: '2026-10-01',
          to: '2026-12-31',
          section: 'variants',
          sortBy: 'amount',
        },
        1,
        25,
        membership.sql,
      );
      const [explain] = await db.$queryRaw<{ 'QUERY PLAN': Record<string, unknown>[] }[]>`
        EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${query}
      `;
      const [plan] = explain['QUERY PLAN'];
      const root = plan.Plan as Record<string, unknown>;
      process.stdout.write(
        `Festival report plan (92 days): ${JSON.stringify({
          executionMs: plan['Execution Time'],
          root: root['Node Type'],
          sharedHitBlocks: root['Shared Hit Blocks'],
          temporaryWrittenBlocks: root['Temp Written Blocks'],
        })}\n`,
      );
    }
  } finally {
    await close();
  }
});
