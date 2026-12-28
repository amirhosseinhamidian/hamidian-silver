import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignOperationsCenterService } from '../src/modules/campaigns/campaign-operations-center.service';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import type { FestivalDesignDto } from '../src/modules/campaigns/dto/festival-design.dto';
import { FestivalDesignService } from '../src/modules/campaigns/festival-design.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { NotificationOutboxService } from '../src/modules/notifications/notification-outbox.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrderExpirationService } from '../src/modules/orders/order-expiration.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import type {
  PaymentGateway,
  VerifyGatewayPaymentResult,
} from '../src/modules/payments/payment-gateway.port';
import { PaymentReconciliationService } from '../src/modules/payments/payment-reconciliation.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { offerCommitmentUsage } from '../src/modules/promotions/promotion-budget';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { parseQuoteToken } from '../src/modules/promotions/promotion-quote';
import { startFestivalRestoreRehearsal } from './support/festival-restore-rehearsal';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reserves and settles a signed mixed plan once, while preserving the original prices', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({
      OTP_PEPPER: 'local-v2-quote-fixture',
      MANUAL_SHIPPING_COST_TOMAN: 100_000,
      CAMPAIGN_V2_CHECKOUT_ENABLED: true,
    });
    const promotions = new PromotionsService(db, config);
    const media = new PublicMediaUrlService(config);
    const catalog = new CatalogService(db, media, undefined, promotions);
    const design = new FestivalDesignService(db, catalog, media, config);
    const landings = new CampaignLandingsService(db, catalog, media, design, config);
    const campaigns = new CampaignsService(db, media, landings, config);
    const operations = new CampaignOperationsCenterService(db, catalog, landings, media);
    const quotas = new CampaignQuotasService(db, promotions);
    const orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      undefined,
      undefined,
      promotions,
    );
    const verification = jest.fn(
      async ({ authority }: { authority: string }): Promise<VerifyGatewayPaymentResult> => ({
        success: true,
        referenceId: `v2-${authority}`,
      }),
    );
    const gateway: PaymentGateway = {
      providerCode: 'irandargah',
      verify: verification,
      async initiate({ attemptId }) {
        return { authority: attemptId, paymentUrl: 'https://payments.example.test/stub' };
      },
    };
    const outbox = new NotificationOutboxService();
    const payments = new PaymentsService(db, config, gateway, outbox);
    const expiration = new OrderExpirationService(db);
    const buyer = await db.user.create({ data: { phone: '+982100005498' } });
    const other = await db.user.create({ data: { phone: '+982100005497' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'T11', name: 'انبار آزمون', isDefault: true },
    });
    const createProduct = (slug: string, salePriceToman: number, campaignBasePriceToman: number) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman,
          campaignBasePriceToman,
          variants: {
            create: {
              sku: slug,
              inventories: { create: { warehouseId: warehouse.id, onHand: 5 } },
            },
          },
        },
        include: { variants: true },
      });
    const ring = await createProduct('quote-ring', 4_500_000, 5_000_000);
    const chain = await createProduct('quote-chain', 2_000_000, 2_000_000);
    const draft = {
      goal: 'آزمون Quote',
      message: 'محصولات منتخب',
      managementPurpose: 'SALES' as const,
      activityVersion: 2 as const,
      allProducts: false,
      categorySlugs: [],
      budgetToman: 2_000_000,
      startsTehran: formatTehranDate(new Date(Date.now() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(Date.now() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const festival = await campaigns.create(
      {
        ...draft,
        managementPurpose: undefined,
        kind: 'FESTIVAL',
        slug: 'quote-festival',
        name: 'جشنوارهٔ آزمون',
        budgetToman: 0,
        productSlugs: [ring.slug],
      },
      buyer.id,
    );
    const landing = await landings.save(
      festival.id,
      {
        expectedRevision: festival.revision,
        slug: festival.slug,
        seoMode: 'RECURRING',
        title: festival.name,
        story: 'معرفی جشنواره',
        collectionMode: 'MANUAL',
        manualProductSlugs: [ring.slug],
        filters: {},
        placements: [],
      },
      buyer.id,
    );
    const designEditor = await design.editor(festival.id);
    const plannedDesign = {
      schemaVersion: 1,
      theme: designEditor.presets[0].theme,
      sections: [
        { kind: 'PRODUCTS', title: 'همهٔ محصولات', enabled: true, layout: 'GRID' },
        {
          kind: 'DISCOUNTS',
          title: 'تخفیف‌های بزرگ',
          enabled: true,
          layout: 'GRID',
          threshold: 10,
        },
        {
          kind: 'LOW_QUOTA',
          title: 'نزدیک پایان سهمیه',
          enabled: true,
          layout: 'GRID',
          threshold: 3,
        },
        { kind: 'OFFERS', title: 'پیشنهادها', enabled: true, layout: 'GRID', slugs: [ring.slug] },
      ],
    } satisfies FestivalDesignDto;
    const savedDesign = await design.save(
      festival.id,
      { ...plannedDesign, expectedRevision: landing.revision },
      buyer.id,
    );
    await campaigns.transition(
      festival.id,
      {
        action: 'APPROVE',
        expectedRevision: savedDesign.revision,
        requestId: randomUUID(),
      },
      buyer.id,
    );
    const first = await campaigns.create(
      {
        ...draft,
        slug: 'quote-automatic',
        name: 'پیشنهاد خودکار',
        productSlugs: [ring.slug],
        salesFestivalId: festival.id,
      },
      buyer.id,
    );
    const second = await campaigns.create(
      { ...draft, slug: 'quote-coupon', name: 'پیشنهاد با کد', productSlugs: [chain.slug] },
      buyer.id,
    );
    const shipping = await campaigns.create(
      { ...draft, slug: 'quote-shipping', name: 'ارسال رایگان', productSlugs: [chain.slug] },
      buyer.id,
    );
    const rule = {
      kind: 'PERCENT' as const,
      value: 2_000,
      minSubtotalToman: 0,
      maxDiscountToman: 2_000_000,
      maxDiscountBps: 5_000,
      priority: 10,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    await promotions.save(first.id, rule, buyer.id);
    await promotions.save(second.id, { ...rule, couponCode: 'QUOTE10' }, buyer.id);
    await promotions.save(
      shipping.id,
      {
        ...rule,
        kind: 'FREE_SHIPPING',
        value: 0,
        v2Policy: { scopeMode: 'DYNAMIC', combineWithMerchandise: true },
      },
      buyer.id,
    );
    const quota = {
      slug: ring.slug,
      limit: 1,
      manualSold: 0,
      expectedRevision: 0,
      requestId: randomUUID(),
      reason: 'ثبت سهمیه آزمون',
    };
    await quotas.save(first.id, quota, buyer.id);
    for (const offer of [first, second, shipping]) {
      const { revision } = await campaigns.detail(offer.id, 1);
      const approved = await campaigns.transition(
        offer.id,
        { action: 'APPROVE', expectedRevision: revision, requestId: randomUUID() },
        buyer.id,
      );
      await campaigns.transition(
        offer.id,
        {
          action: 'SCHEDULE',
          expectedRevision: approved.revision,
          requestId: randomUUID(),
        },
        buyer.id,
      );
    }
    expect(await campaigns.advance()).toBe(2);
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'SCHEDULED' });
    await campaigns.transition(
      festival.id,
      {
        action: 'PUBLISH_NOW',
        expectedRevision: savedDesign.revision + 1,
        requestId: randomUUID(),
      },
      buyer.id,
    );
    expect(await campaigns.advance()).toBe(1);
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'ACTIVE' });
    const qualifyingSections = (await landings.publicLanding(festival.slug, 1)).design?.sections;
    expect(qualifyingSections).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'DISCOUNTS',
          products: [
            expect.objectContaining({
              id: ring.id,
              campaignOffer: expect.objectContaining({ campaignId: first.id }),
            }),
          ],
        }),
        expect.objectContaining({
          kind: 'LOW_QUOTA',
          products: [
            expect.objectContaining({
              id: ring.id,
              campaignQuota: expect.objectContaining({ campaignId: first.id, remaining: 1 }),
            }),
          ],
        }),
        expect.objectContaining({
          kind: 'OFFERS',
          products: [expect.objectContaining({ id: ring.id })],
        }),
      ]),
    );
    const activePreview = await landings.previewDesign(festival.id, {
      ...plannedDesign,
      timing: 'ACTIVE',
    });
    for (const kind of ['DISCOUNTS', 'LOW_QUOTA', 'OFFERS'] as const) {
      expect(
        activePreview.design.sections.find((section) => section.kind === kind)?.products,
      ).toMatchObject([{ id: ring.id }]);
    }
    await expect(
      landings.publicLanding(festival.slug, 1, new Date(), { maxPriceToman: 5_000_000 }),
    ).resolves.toMatchObject({
      products: {
        items: [
          expect.objectContaining({
            id: ring.id,
            campaignOffer: expect.objectContaining({
              price: expect.objectContaining({ finalToman: 4_000_000 }),
            }),
          }),
        ],
      },
    });
    expect(await promotions.publicPromotions()).toMatchObject({ available: true, items: [] });
    const basket = {
      couponCode: 'QUOTE10',
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: '09121234567',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
      items: [
        { variantId: ring.variants[0].id, quantity: 2 },
        { variantId: chain.variants[0].id, quantity: 1 },
      ],
    } satisfies CreateOrderDto;

    const estimate = await orders.estimatePromotions(basket.items);
    expect(estimate).toMatchObject({
      merchandiseTotalToman: 11_000_000,
      discountTotalToman: 500_000,
      payableToman: 10_500_000,
      pricingLines: [
        {
          quantity: 2,
          unitBaseToman: 5_000_000,
          unitRegularToman: 4_500_000,
          campaignDiscountToman: 500_000,
          lineTotalToman: 8_500_000,
          quotaLimitedQuantity: 1,
        },
        {
          quantity: 1,
          campaignDiscountToman: 0,
          lineTotalToman: 2_000_000,
          conditionalOffers: expect.arrayContaining([
            { name: 'پیشنهاد با کد', conditions: ['COUPON'], minimumToman: null },
            { name: 'ارسال رایگان', conditions: ['SHIPPING'], minimumToman: null },
          ]),
        },
      ],
    });
    expect(JSON.stringify(estimate)).not.toContain('QUOTE10');

    const signed = await orders.quotePrice(buyer.id, basket);
    expect(parseQuoteToken(signed.quoteToken)?.version).toBe(2);
    expect(signed).toMatchObject({
      quoteVersion: 2,
      couponStatus: 'APPLIED',
      discountTotalToman: 900_000,
      payableToman: 10_100_000,
      pricingLines: [
        { unitBaseToman: 5_000_000, lineTotalToman: 8_500_000, quotaLimitedQuantity: 1 },
        { campaignDiscountToman: 400_000, lineTotalToman: 1_600_000, quotaLimitedQuantity: 0 },
      ],
      offerPlan: {
        quotaLimited: true,
        ordinaryItems: [
          { variantId: ring.variants[0].id, quantity: 1, unitRegularToman: 4_500_000 },
        ],
      },
    });
    expect(signed.offerPlan?.offers.map(({ campaignId }) => campaignId)).toEqual(
      expect.arrayContaining([first.id, second.id, shipping.id]),
    );
    expect(signed.offerPlan?.offers[0]).not.toHaveProperty('budgetRemainingToman');
    const submit = { ...basket, quoteToken: signed.quoteToken, confirmOrdinaryPrice: true };
    await expect(
      orders.createOrder(buyer.id, { ...submit, confirmOrdinaryPrice: false }),
    ).rejects.toMatchObject({ code: 'ORDER_PRICE_QUOTE_CHANGED' });
    await expect(orders.createOrder(other.id, submit)).rejects.toMatchObject({
      code: 'ORDER_PRICE_QUOTE_CHANGED',
    });
    await expect(
      orders.createOrder(buyer.id, { ...submit, quoteToken: signed.quoteToken.slice(3) }),
    ).rejects.toMatchObject({ code: 'ORDER_PRICE_QUOTE_CHANGED' });
    const lockCampaigns = promotions.lockCheckoutOfferCampaigns.bind(promotions);
    const incompleteLock = jest.spyOn(promotions, 'lockCheckoutOfferCampaigns');
    incompleteLock.mockImplementationOnce(async (...args) =>
      (await lockCampaigns(...args)).filter(({ id }) => id !== shipping.id),
    );
    await expect(orders.createOrder(buyer.id, submit)).rejects.toMatchObject({
      code: 'ORDER_PRICE_QUOTE_CHANGED',
    });
    incompleteLock.mockRestore();
    await db.product.update({ where: { id: ring.id }, data: { salePriceToman: 4_600_000 } });
    await expect(orders.createOrder(buyer.id, submit)).rejects.toMatchObject({
      code: 'ORDER_PRICE_QUOTE_CHANGED',
    });
    expect(await db.order.count()).toBe(0);
    expect(await db.campaignQuotaAllocation.count()).toBe(0);
    expect(await db.campaignOfferCommitment.count()).toBe(0);

    const users = [buyer, other];
    const competingQuotes = await Promise.all(users.map(({ id }) => orders.quotePrice(id, basket)));
    expect(competingQuotes.map(({ payableToman }) => payableToman)).toEqual([
      10_200_000, 10_200_000,
    ]);
    const placed = await Promise.allSettled(
      users.map(({ id }, index) =>
        orders.createOrder(id, {
          ...basket,
          quoteToken: competingQuotes[index].quoteToken,
          confirmOrdinaryPrice: true,
        }),
      ),
    );
    const winnerIndex = placed.findIndex((result) => result.status === 'fulfilled');
    const completed = placed[winnerIndex];
    if (completed?.status !== 'fulfilled')
      throw new Error(
        `Could not reserve the final quota: ${placed.map((result) => (result.status === 'rejected' ? String(result.reason) : 'fulfilled')).join(', ')}`,
      );
    expect(placed[1 - winnerIndex]).toMatchObject({
      status: 'rejected',
      reason: { code: 'ORDER_PRICE_QUOTE_CHANGED' },
    });
    const winner = users[winnerIndex];
    const orderId = completed.value.id;
    const registered = await db.order.findUniqueOrThrow({
      where: { id: orderId },
      include: {
        items: true,
        priceQuote: { include: { offerCommitments: true } },
        campaignQuotaAllocations: true,
      },
    });
    expect(registered).toMatchObject({
      status: 'PENDING_PAYMENT',
      discountTotalToman: 1_000_000,
      grandTotalToman: 10_200_000,
      campaignQuotaAllocations: [{ quantity: 1, state: 'RESERVED' }],
      priceQuote: {
        campaignId: null,
        merchandiseDiscountToman: 1_000_000,
        shippingDiscountToman: 100_000,
        offerCommitments: expect.arrayContaining([
          expect.objectContaining({
            campaignId: first.id,
            merchandiseDiscountToman: 600_000,
            state: 'RESERVED',
          }),
          expect.objectContaining({
            campaignId: second.id,
            merchandiseDiscountToman: 400_000,
            state: 'RESERVED',
          }),
          expect.objectContaining({
            campaignId: shipping.id,
            shippingDiscountToman: 100_000,
            state: 'RESERVED',
          }),
        ]),
        snapshot: {
          version: 2,
          offerPlan: {
            offers: expect.arrayContaining([
              expect.objectContaining({
                campaignId: first.id,
                items: [
                  expect.objectContaining({
                    orderItemId: registered.items.find(
                      ({ variantId }) => variantId === ring.variants[0].id,
                    )!.id,
                  }),
                ],
              }),
            ]),
          },
        },
      },
    });
    const snapshot = registered.priceQuote!.snapshot;
    await expect(operations.read(festival.id, {}, false)).resolves.toMatchObject({
      orders: { registered: 1 },
      orderItems: [{ id: orderId, discountApplied: true }],
    });
    const health = await operations.readHealth(
      festival.id,
      { quotaPercent: 20, budgetPercent: 80 },
      false,
    );
    expect(health.alerts).toEqual(
      expect.arrayContaining([
        { code: 'QUOTA_EXHAUSTED', severity: 'CRITICAL', count: 1, offerId: first.id },
      ]),
    );
    const active = await campaigns.detail(first.id, 1);
    const changes = {
      expectedRevision: active.revision,
      name: 'عنوان تازهٔ پیشنهاد فروش',
      goal: active.goal,
      message: active.message,
    };
    const proof = await campaigns.previewLiveEdit(first.id, changes);
    await expect(
      campaigns.publishLiveEdit(
        first.id,
        {
          ...changes,
          previewFingerprint: proof.previewFingerprint,
          requestId: randomUUID(),
          reason: 'آزمون ثبات سفارش رزروشده',
        },
        buyer.id,
      ),
    ).resolves.toMatchObject({ name: changes.name });
    await expect(
      db.orderPriceQuote.findUniqueOrThrow({ where: { orderId } }),
    ).resolves.toMatchObject({ snapshot });
    const attempt = await payments.initiateOrderPayment(winner.id, orderId, {
      idempotencyKey: randomUUID(),
    });
    verification.mockResolvedValueOnce({ success: false, code: 'IRANDARGAH_UNCONFIRMED' });
    await expect(
      payments.verifyCallback(attempt.attemptId, attempt.attemptId),
    ).rejects.toMatchObject({ status: 503 });
    await expect(expiration.expireOrder(orderId, new Date(Date.now() + 60 * 60_000))).resolves.toBe(
      false,
    );
    expect(await db.campaignOfferCommitment.count({ where: { orderId, state: 'RESERVED' } })).toBe(
      3,
    );
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'RESERVED' } })).toBe(
      1,
    );
    await campaigns.transition(
      festival.id,
      {
        action: 'PAUSE',
        expectedRevision: savedDesign.revision + 2,
        requestId: randomUUID(),
      },
      buyer.id,
    );
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'PAUSED' });
    await expect(orders.estimatePromotions(basket.items)).resolves.toMatchObject({
      discountTotalToman: 0,
      pricingLines: [
        { campaignDiscountToman: 0, quotaLimitedQuantity: 0 },
        { campaignDiscountToman: 0 },
      ],
    });
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'RESERVED' } })).toBe(
      1,
    );
    await campaigns.transition(
      festival.id,
      {
        action: 'RESUME',
        expectedRevision: savedDesign.revision + 3,
        requestId: randomUUID(),
      },
      buyer.id,
    );
    await campaigns.advance();
    const resumed = await campaigns.detail(festival.id, 1);
    expect(resumed.status).toBe('ACTIVE');
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'SCHEDULED' });
    await campaigns.advance();
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'ACTIVE' });
    expect(
      (await landings.publicLanding(festival.slug, 1)).design?.sections.some(
        ({ kind }) => kind === 'LOW_QUOTA',
      ),
    ).toBe(false);
    await campaigns.transition(
      festival.id,
      {
        action: 'END',
        expectedRevision: resumed.revision,
        requestId: randomUUID(),
      },
      buyer.id,
    );
    await expect(campaigns.detail(first.id, 1)).resolves.toMatchObject({ status: 'ENDED' });
    await db.campaign.updateMany({
      where: { id: { in: [second.id, shipping.id] } },
      data: { endsAt: new Date(Date.now() - 1_000) },
    });
    expect(await campaigns.advance()).toBe(2);
    const after = await orders.estimatePromotions(basket.items);
    expect(after.campaignName).toBeNull();
    expect(after.pricingLines.every(({ conditionalOffers }) => !conditionalOffers)).toBe(true);
    const callbacks = await Promise.all(
      [0, 1].map(() => payments.verifyCallback(attempt.attemptId, attempt.attemptId)),
    );
    expect(callbacks.every(({ success }) => success)).toBe(true);
    expect(
      callbacks.filter((result) => 'alreadyVerified' in result && result.alreadyVerified),
    ).toHaveLength(1);
    expect(await db.campaignOfferCommitment.count({ where: { orderId, state: 'CAPTURED' } })).toBe(
      3,
    );
    expect(await db.campaignQuotaAllocation.count({ where: { orderId, state: 'CAPTURED' } })).toBe(
      1,
    );
    expect(await db.orderPriceQuote.findUniqueOrThrow({ where: { orderId } })).toMatchObject({
      snapshot,
    });
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: orderId, type: 'PAYMENT_VERIFIED' },
      }),
    ).toBe(1);
    expect(await offerCommitmentUsage(db, first.id)).toMatchObject({
      _count: { _all: 1 },
      _sum: { merchandiseDiscountToman: 600_000 },
    });
    for (const [campaign, merchandise, shippingCost] of [
      [first, 600_000, 0],
      [second, 400_000, 0],
      [shipping, 0, 100_000],
    ] as const) {
      await expect(operations.read(campaign.id, {}, true)).resolves.toMatchObject({
        orders: { registered: 1, confirmed: 1 },
        orderItems: [{ id: orderId, discountApplied: true }],
        finance: {
          confirmedMerchandiseDiscountToman: merchandise,
          confirmedShippingDiscountToman: shippingCost,
        },
      });
    }
    await expect(
      orders.createOrder(winner.id, {
        ...basket,
        quoteToken: competingQuotes[winnerIndex].quoteToken,
        confirmOrdinaryPrice: true,
      }),
    ).resolves.toMatchObject({ id: orderId, grandTotalToman: 10_200_000 });

    // Keep the second half of the T10 regression on an active fixture whose quota is consumed.
    await db.campaign.update({
      where: { id: first.id },
      data: { status: 'ACTIVE', salesFestivalId: null, endsAt: new Date(Date.now() + 3_600_000) },
    });
    const ordinary = { ...basket, items: basket.items.slice(0, 1), couponCode: undefined };
    const fallback = await orders.quotePrice(buyer.id, ordinary);
    expect(fallback).toMatchObject({
      payableToman: 9_300_000,
      offerPlan: { offers: [], quotaLimited: true },
    });
    await expect(
      orders.createOrder(buyer.id, { ...ordinary, quoteToken: fallback.quoteToken }),
    ).rejects.toMatchObject({ code: 'ORDER_PRICE_QUOTE_CHANGED' });
    const confirmed = { ...ordinary, quoteToken: fallback.quoteToken, confirmOrdinaryPrice: true };
    const [order, replay] = await Promise.all([
      orders.createOrder(buyer.id, confirmed),
      orders.createOrder(buyer.id, confirmed),
    ]);
    expect(replay.id).toBe(order.id);
    expect(
      await db.orderPriceQuote.findUniqueOrThrow({ where: { orderId: order.id } }),
    ).toMatchObject({
      snapshot: {
        version: 2,
        payableToman: 9_300_000,
        offerPlan: { offers: [], quotaLimited: true },
      },
    });
    expect(await db.order.count()).toBe(2);
    expect(await db.campaignQuotaAllocation.count()).toBe(1);
  } finally {
    await close();
  }
});

it('releases the last budget on definitive failure, preserves ambiguous payments and reconciles a late callback once', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  let checkpoint: Awaited<ReturnType<typeof startFestivalRestoreRehearsal>>;
  try {
    const checkoutConfig = {
      OTP_PEPPER: 'local-v2-payment-fixture',
      MANUAL_SHIPPING_COST_TOMAN: 10_000,
      CAMPAIGN_V2_CHECKOUT_ENABLED: true,
    };
    const config = new ConfigService(checkoutConfig);
    const promotions = new PromotionsService(db, config);
    const campaigns = new CampaignsService(
      db,
      new PublicMediaUrlService(config),
      undefined,
      config,
    );
    const orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      undefined,
      undefined,
      promotions,
    );
    const expiration = new OrderExpirationService(db);
    const reconciliation = new PaymentReconciliationService(db);
    const verification = jest.fn(
      async ({ authority }: { authority: string }): Promise<VerifyGatewayPaymentResult> => ({
        success: true,
        referenceId: `v2-late-${authority}`,
      }),
    );
    const payments = new PaymentsService(
      db,
      config,
      {
        providerCode: 'irandargah',
        verify: verification,
        async initiate({ attemptId }) {
          return { authority: attemptId, paymentUrl: 'https://payments.example.test/stub' };
        },
      },
      new NotificationOutboxService(),
    );
    const [buyer, other] = await Promise.all(
      ['+982100005495', '+982100005496'].map((phone) => db.user.create({ data: { phone } })),
    );
    const warehouse = await db.warehouse.create({
      data: { code: 'T11-SHIP', name: 'انبار آزمون', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 't11-shipping-stock',
        name: 'کالای آزمایشی',
        status: 'ACTIVE',
        salePriceToman: 40_000,
        variants: {
          create: {
            sku: 't11-shipping-stock',
            inventories: { create: { warehouseId: warehouse.id, onHand: 5 } },
          },
        },
      },
      include: { variants: true },
    });
    const variantId = product.variants[0].id;
    const offer = await campaigns.create(
      {
        name: 'ارسال رایگان آزمون',
        slug: 't11-free-shipping',
        goal: 'آزمون آخرین بودجه',
        message: 'آزمایشی',
        managementPurpose: 'SALES',
        activityVersion: 2,
        allProducts: true,
        productSlugs: [],
        categorySlugs: [],
        budgetToman: 10_000,
        startsTehran: formatTehranDate(new Date(Date.now() - 3_600_000)),
        endsTehran: formatTehranDate(new Date(Date.now() + 3_600_000)),
        bannerEnabled: false,
        bannerPriority: 0,
      },
      buyer.id,
    );
    await promotions.save(
      offer.id,
      {
        kind: 'FREE_SHIPPING',
        value: 0,
        minSubtotalToman: 0,
        maxDiscountToman: 20_000,
        maxDiscountBps: 5_000,
        priority: 10,
        bundleProductSlugs: [],
        expectedVersion: 0,
        v2Policy: { scopeMode: 'DYNAMIC' },
      },
      buyer.id,
    );
    await db.campaign.update({ where: { id: offer.id }, data: { status: 'ACTIVE' } });
    const basket = {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: '09121234567',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
    } satisfies CreateOrderDto;
    const contenders = [buyer, other];
    const quotes = await Promise.all(contenders.map(({ id }) => orders.quotePrice(id, basket)));
    const registrations = await Promise.allSettled(
      contenders.map(({ id }, index) =>
        orders.createOrder(id, { ...basket, quoteToken: quotes[index].quoteToken }),
      ),
    );
    const winner = registrations.findIndex((entry) => entry.status === 'fulfilled');
    const first = registrations[winner];
    if (first?.status !== 'fulfilled')
      throw new Error(
        `Could not reserve the final budget: ${registrations.map((result) => (result.status === 'rejected' ? String(result.reason) : 'fulfilled')).join(', ')}`,
      );
    expect(registrations[1 - winner]).toMatchObject({
      status: 'rejected',
      reason: { code: 'ORDER_PRICE_QUOTE_CHANGED' },
    });
    const orderId = first.value.id;
    const userId = contenders[winner].id;
    const otherId = contenders[1 - winner].id;
    const status = () =>
      db.campaignOfferCommitment.findUniqueOrThrow({
        where: { orderId_campaignId: { orderId, campaignId: offer.id } },
      });
    expect(await status()).toMatchObject({ shippingDiscountToman: 10_000, state: 'RESERVED' });
    expect(await db.campaignQuotaAllocation.count()).toBe(0);
    checkpoint = await startFestivalRestoreRehearsal(db, product.id);

    await db.cardToCardAccount.create({
      data: {
        cardNumber: '1234567890123456',
        ibanNumber: '000000001234567890123456',
        holderName: 'آزمون',
        bankName: 'آزمون',
        isActive: true,
      },
    });
    const receiptBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const receipt = {
      buffer: receiptBytes,
      mimetype: 'image/png',
      originalname: 'receipt.png',
      size: receiptBytes.length,
    };
    const uploaded = await payments.submitCardToCardReceipt(userId, orderId, randomUUID(), receipt);
    await payments.rejectCardToCardReceipt(uploaded.attemptId, buyer.id, 'رد رسید آزمایشی');
    await expect(
      payments.rejectCardToCardReceipt(uploaded.attemptId, buyer.id, 'رد رسید آزمایشی'),
    ).resolves.toMatchObject({ alreadyRejected: true });
    expect(await status()).toMatchObject({ state: 'RELEASED' });
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: orderId, type: 'PAYMENT_RECEIPT_REJECTED' },
      }),
    ).toBe(1);

    const retry = () =>
      payments.initiateOrderPayment(userId, orderId, { idempotencyKey: randomUUID() });
    const competing = await orders.quotePrice(otherId, basket);
    const ordinary = await orders.createOrder(otherId, {
      ...basket,
      quoteToken: competing.quoteToken,
    });
    await expect(retry()).rejects.toMatchObject({ code: 'CAMPAIGN_QUOTA_UNAVAILABLE' });
    await expect(
      expiration.expireOrder(ordinary.id, new Date(Date.now() + 60 * 60_000)),
    ).resolves.toBe(true);
    expect(
      await db.campaignOfferCommitment.findUniqueOrThrow({
        where: { orderId_campaignId: { orderId: ordinary.id, campaignId: offer.id } },
      }),
    ).toMatchObject({ state: 'RELEASED' });
    const failed = await retry();
    verification.mockResolvedValueOnce({
      success: false,
      definitiveFailure: true,
      code: 'IRANDARGAH_FAILED',
    });
    await expect(payments.verifyCallback(failed.attemptId, failed.attemptId)).rejects.toMatchObject(
      { code: 'PAYMENT_FAILED' },
    );
    expect(await status()).toMatchObject({ state: 'RELEASED' });

    const late = await retry();
    const expiredAt = new Date(Date.now() - 1_000);
    await db.order.update({
      where: { id: orderId },
      data: { createdAt: new Date(expiredAt.getTime() - 60_000), reservationExpiresAt: expiredAt },
    });
    await expect(expiration.expireOrder(orderId)).resolves.toBe(false);
    const reconciliationPayments = new PaymentsService(
      db,
      new ConfigService({ ...checkoutConfig, CAMPAIGN_V2_CHECKOUT_ENABLED: false }),
      {
        providerCode: 'irandargah',
        verify: verification,
        async initiate() {
          throw new Error('The rehearsal reuses the already initialized attempt.');
        },
      },
      new NotificationOutboxService(),
    );
    const callbacks = await Promise.all(
      [0, 1].map(() => reconciliationPayments.verifyCallback(late.attemptId, late.attemptId)),
    );
    expect(
      callbacks.every(
        (result) => 'reconciliationRequired' in result && result.reconciliationRequired,
      ),
    ).toBe(true);
    const pending = await db.paymentReconciliation.findUniqueOrThrow({
      where: { paymentAttemptId: late.attemptId },
    });
    expect(pending.status).toBe('OPEN');
    expect(await db.paymentReconciliation.count()).toBe(1);
    expect(
      await db.notificationOutboxEvent.count({
        where: { deduplicationKey: `payment-attempt:${late.attemptId}:reconciliation-required` },
      }),
    ).toBe(1);
    expect(await status()).toMatchObject({ state: 'RESERVED' });
    expect(
      await db.inventoryMovement.count({ where: { referenceId: orderId, type: 'SALE' } }),
    ).toBe(0);
    await reconciliation.resolveExternalRefund(
      pending.id,
      buyer.id,
      'T11-EXTERNAL-REFUND',
      'استرداد آزمایشی پرداخت تأیید شد.',
    );
    await reconciliation.resolveExternalRefund(
      pending.id,
      buyer.id,
      'T11-EXTERNAL-REFUND',
      'استرداد آزمایشی پرداخت تأیید شد.',
    );
    expect(await status()).toMatchObject({ state: 'RELEASED' });
    await expect(expiration.expireOrder(orderId)).resolves.toBe(true);
    await expect(expiration.expireOrder(orderId)).resolves.toBe(false);
    expect(
      await db.inventory.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId } },
      }),
    ).toMatchObject({ onHand: 5, reserved: 0 });

    const cardQuote = await orders.quotePrice(userId, basket);
    const cardOrder = await orders.createOrder(userId, {
      ...basket,
      quoteToken: cardQuote.quoteToken,
    });
    const cardAttempt = await payments.submitCardToCardReceipt(
      userId,
      cardOrder.id,
      randomUUID(),
      receipt,
    );
    await expect(
      payments.confirmCardToCardReceipt(cardAttempt.attemptId, buyer.id),
    ).resolves.toMatchObject({
      success: true,
    });
    await expect(
      payments.confirmCardToCardReceipt(cardAttempt.attemptId, buyer.id),
    ).resolves.toMatchObject({
      success: true,
      alreadyVerified: true,
    });
    expect(await db.order.findUniqueOrThrow({ where: { id: cardOrder.id } })).toMatchObject({
      status: 'PAID',
    });
    expect(
      await db.campaignOfferCommitment.findUniqueOrThrow({
        where: { orderId_campaignId: { orderId: cardOrder.id, campaignId: offer.id } },
      }),
    ).toMatchObject({ state: 'CAPTURED', shippingDiscountToman: 10_000 });
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: cardOrder.id, type: 'PAYMENT_VERIFIED' },
      }),
    ).toBe(1);
    expect(
      await db.inventory.findUniqueOrThrow({
        where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId } },
      }),
    ).toMatchObject({ onHand: 4, reserved: 0 });
    if (checkpoint) {
      await checkpoint.restore(async (restored) => {
        expect(await restored.orderPriceQuote.findUnique({ where: { orderId } })).not.toBeNull();
        expect(
          await restored.campaignOfferCommitment.findUnique({
            where: { orderId_campaignId: { orderId, campaignId: offer.id } },
          }),
        ).toMatchObject({ state: 'RESERVED', shippingDiscountToman: 10_000 });
        expect(await restored.order.findUnique({ where: { id: cardOrder.id } })).toBeNull();
        expect(
          await restored.inventory.findUnique({
            where: { warehouseId_variantId: { warehouseId: warehouse.id, variantId } },
          }),
        ).toMatchObject({ onHand: 5, reserved: 1 });
      });
      expect(await status()).toMatchObject({ state: 'RELEASED' });
      expect(await db.order.findUnique({ where: { id: cardOrder.id } })).toMatchObject({
        status: 'PAID',
      });
    }
  } finally {
    try {
      await checkpoint?.close();
    } finally {
      await close();
    }
  }
});
