import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { parseQuoteToken } from '../src/modules/promotions/promotion-quote';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('signs the mixed plan, reprices a stale basket and replays a confirmed ordinary-price fallback once', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({
      OTP_PEPPER: 'local-v2-quote-fixture',
      MANUAL_SHIPPING_COST_TOMAN: 100_000,
    });
    const promotions = new PromotionsService(db, config);
    const campaigns = new CampaignsService(db, new PublicMediaUrlService(config));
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
    const buyer = await db.user.create({ data: { phone: '+982100005498' } });
    const other = await db.user.create({ data: { phone: '+982100005497' } });
    const warehouse = await db.warehouse.create({
      data: { code: 'T10', name: 'انبار آزمون', isDefault: true },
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
    const first = await campaigns.create(
      { ...draft, slug: 'quote-automatic', name: 'پیشنهاد خودکار', productSlugs: [ring.slug] },
      buyer.id,
    );
    const second = await campaigns.create(
      { ...draft, slug: 'quote-coupon', name: 'پیشنهاد با کد', productSlugs: [chain.slug] },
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
    const quota = {
      slug: ring.slug,
      limit: 1,
      manualSold: 0,
      expectedRevision: 0,
      requestId: randomUUID(),
      reason: 'ثبت سهمیه آزمون',
    };
    await quotas.save(first.id, quota, buyer.id);
    // Keep publication closed, while exercising the checkout quote from an isolated active fixture.
    await db.campaign.updateMany({
      where: { id: { in: [first.id, second.id] } },
      data: { status: 'ACTIVE' },
    });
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

    const signed = await orders.quotePrice(buyer.id, basket);
    expect(parseQuoteToken(signed.quoteToken)?.version).toBe(2);
    expect(signed).toMatchObject({
      quoteVersion: 2,
      couponStatus: 'APPLIED',
      discountTotalToman: 900_000,
      payableToman: 10_200_000,
      offerPlan: {
        quotaLimited: true,
        ordinaryItems: [
          { variantId: ring.variants[0].id, quantity: 1, unitRegularToman: 4_500_000 },
        ],
      },
    });
    expect(signed.offerPlan?.offers.map(({ campaignId }) => campaignId)).toEqual(
      expect.arrayContaining([first.id, second.id]),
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
    await expect(orders.createOrder(buyer.id, submit)).rejects.toMatchObject({
      status: 409,
      message: 'Version 2 campaign orders cannot be placed yet.',
    });
    await db.product.update({ where: { id: ring.id }, data: { salePriceToman: 4_600_000 } });
    await expect(orders.createOrder(buyer.id, submit)).rejects.toMatchObject({
      code: 'ORDER_PRICE_QUOTE_CHANGED',
    });
    expect(await orders.quotePrice(buyer.id, basket)).toMatchObject({ payableToman: 10_300_000 });
    expect(await db.order.count()).toBe(0);
    expect(await db.campaignQuotaAllocation.count()).toBe(0);

    await quotas.save(
      first.id,
      { ...quota, manualSold: 1, expectedRevision: 1, requestId: randomUUID() },
      buyer.id,
    );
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
    expect(await db.order.count()).toBe(1);
    expect(await db.campaignQuotaAllocation.count()).toBe(0);
  } finally {
    await close();
  }
});
