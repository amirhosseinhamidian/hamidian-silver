import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { PaymentRefundsService } from '../src/modules/finance/payment-refunds.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrderReturnsService } from '../src/modules/orders/order-returns.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { offerCommitmentUsage } from '../src/modules/promotions/promotion-budget';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('returns only the funded units once, and publishes only purchasable V2 prices', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({
      OTP_PEPPER: 'local-t12-return-fixture',
      CAMPAIGN_V2_CHECKOUT_ENABLED: true,
      MANUAL_SHIPPING_COST_TOMAN: 1_000,
    });
    const media = new PublicMediaUrlService(config);
    const promotions = new PromotionsService(db, config);
    const campaigns = new CampaignsService(db, media, undefined, config);
    const quotas = new CampaignQuotasService(db, promotions);
    const catalog = new CatalogService(db, media, undefined, promotions);
    const orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      undefined,
      undefined,
      promotions,
    );
    const payments = new PaymentsService(
      db,
      config,
      {
        providerCode: 'irandargah',
        async initiate({ attemptId }) {
          return { authority: attemptId, paymentUrl: 'https://payments.example.test/stub' };
        },
        async verify({ authority }) {
          return { success: true, referenceId: authority };
        },
      },
      undefined,
      new OrderFinanceService(db),
    );
    const returns = new OrderReturnsService(db);
    const refunds = new PaymentRefundsService(db);
    const buyer = await db.user.create({ data: { phone: '+982100004812' } });
    const warehouse = await db.warehouse.create({
      data: { isDefault: true, name: 'انبار آزمون', code: 'T12' },
    });
    const product = await db.product.create({
      data: {
        slug: 'return-test-ring',
        name: 'انگشتر آزمون',
        status: 'ACTIVE',
        salePriceToman: 100_000,
        campaignBasePriceToman: 100_000,
        variants: {
          create: {
            sku: 'return-test',
            inventories: { create: { warehouseId: warehouse.id, onHand: 5 } },
          },
        },
      },
      include: { variants: true },
    });
    const multiple = await db.product.create({
      data: {
        slug: 'return-test-sizes',
        name: 'آزمون چند واریانت',
        status: 'ACTIVE',
        salePriceToman: 75_000,
        campaignBasePriceToman: 75_000,
        variants: {
          create: [
            {
              sku: 'multi-no-stock',
              salePriceToman: 90_000,
              campaignBasePriceToman: 90_000,
              inventories: { create: { warehouseId: warehouse.id, onHand: 2 } },
            },
            {
              sku: 'multi-outside-quota',
              salePriceToman: 92_000,
              campaignBasePriceToman: 92_000,
              inventories: { create: { warehouseId: warehouse.id, onHand: 2 } },
            },
            {
              sku: 'multi-no-base',
              salePriceToman: 95_000,
              inventories: { create: { warehouseId: warehouse.id, onHand: 2 } },
            },
            {
              sku: 'multi-eligible',
              salePriceToman: 100_000,
              campaignBasePriceToman: 100_000,
              inventories: { create: { warehouseId: warehouse.id, onHand: 2 } },
            },
            {
              sku: 'multi-eligible-higher',
              salePriceToman: 110_000,
              campaignBasePriceToman: 110_000,
              inventories: { create: { warehouseId: warehouse.id, onHand: 2 } },
            },
          ],
        },
      },
      include: { variants: true },
    });
    const draft = {
      goal: 'آزمون بودجه و مرجوعی',
      message: 'محصولات آزمون',
      managementPurpose: 'SALES' as const,
      activityVersion: 2 as const,
      allProducts: false,
      productSlugs: [product.slug, multiple.slug],
      categorySlugs: [],
      startsTehran: formatTehranDate(new Date(Date.now() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(Date.now() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const campaign = await campaigns.create(
      { ...draft, slug: 't12-return', name: 'تخفیف آزمون', budgetToman: 40_000 },
      buyer.id,
    );
    const ship = await campaigns.create(
      {
        ...draft,
        productSlugs: [product.slug],
        slug: 't12-ship',
        name: 'ارسال آزمون',
        budgetToman: 1_000,
      },
      buyer.id,
    );
    const rule = {
      kind: 'PERCENT' as const,
      value: 2_000,
      minSubtotalToman: 0,
      maxDiscountToman: 40_000,
      maxDiscountBps: 5_000,
      priority: 10,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    await promotions.save(campaign.id, rule, buyer.id);
    await promotions.save(
      ship.id,
      {
        ...rule,
        kind: 'FREE_SHIPPING',
        value: 0,
        v2Policy: { scopeMode: 'DYNAMIC', combineWithMerchandise: true },
      },
      buyer.id,
    );
    await quotas.save(
      campaign.id,
      {
        slug: product.slug,
        limit: 2,
        manualSold: 0,
        expectedRevision: 0,
        requestId: randomUUID(),
        reason: 'آزمون سهمیه',
      },
      buyer.id,
    );
    for (const variant of multiple.variants.filter(({ sku }) => sku !== 'multi-outside-quota')) {
      await quotas.save(
        campaign.id,
        {
          slug: multiple.slug,
          variantId: variant.id,
          limit: 2,
          manualSold: 0,
          expectedRevision: 0,
          requestId: randomUUID(),
          reason: 'آزمون سهمیهٔ واریانت',
        },
        buyer.id,
      );
    }
    await db.inventory.updateMany({
      where: {
        warehouseId: warehouse.id,
        variant: { productId: multiple.id, sku: 'multi-no-stock' },
      },
      data: { onHand: 0 },
    });
    await db.campaign.updateMany({
      where: { id: { in: [campaign.id, ship.id] } },
      data: { status: 'ACTIVE' },
    });
    const basket = {
      items: [{ variantId: product.variants[0].id, quantity: 2 }],
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: '09121234567',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
    } satisfies CreateOrderDto;
    const readPublic = () => catalog.getPublicProduct(product.slug);
    const offer = { campaignOffer: { campaignId: campaign.id, price: { finalToman: 80_000 } } };
    await expect(readPublic()).resolves.toMatchObject({ ...offer, variants: [offer] });
    await expect(catalog.listPublicProducts({})).resolves.toMatchObject({
      items: expect.arrayContaining([
        expect.objectContaining({
          slug: product.slug,
          campaignOffer: expect.objectContaining({ campaignId: campaign.id }),
        }),
        expect.objectContaining({
          slug: multiple.slug,
          campaignOffer: null,
          variantCampaignOffer: expect.objectContaining({
            campaignId: campaign.id,
            price: {
              regularToman: 100_000,
              discountToman: 20_000,
              discountPercent: 20,
              finalToman: 80_000,
            },
          }),
        }),
      ]),
    });
    await expect(catalog.getPublicProduct(multiple.slug)).resolves.toMatchObject({
      campaignOffer: null,
      salePriceToman: 75_000,
      variants: expect.arrayContaining(
        [
          {
            sku: 'multi-eligible',
            campaignOffer: expect.objectContaining({
              campaignId: campaign.id,
              price: expect.objectContaining({ finalToman: 80_000 }),
            }),
          },
          { sku: 'multi-no-base', campaignOffer: null },
          { sku: 'multi-no-stock', campaignOffer: null },
          { sku: 'multi-outside-quota', campaignOffer: null },
        ].map((entry) => expect.objectContaining(entry)),
      ),
    });
    const register = async () => {
      const quote = await orders.quotePrice(buyer.id, basket);
      expect(quote.payableToman).toBe(160_000);
      return orders.createOrder(buyer.id, { ...basket, quoteToken: quote.quoteToken });
    };
    const cancelled = await register();
    await expect(readPublic()).resolves.toMatchObject({
      campaignOffer: null,
      salePriceToman: 100_000,
    });
    await orders.cancelOrder(cancelled.id, { reason: 'لغو آزمایشی' }, buyer.id);
    await expect(
      orders.cancelOrder(cancelled.id, { reason: 'لغو آزمایشی' }, buyer.id),
    ).resolves.toMatchObject({
      status: 'CANCELLED',
    });
    await expect(readPublic()).resolves.toMatchObject(offer);
    expect(await db.campaignReturnAdjustment.count()).toBe(0);

    const order = await register();
    const online = await payments.initiateOrderPayment(buyer.id, order.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(online.attemptId, online.authority!);
    const shipped = await db.order.update({
      where: { id: order.id },
      data: { status: 'SHIPPED' },
      include: { items: true, priceQuote: true },
    });
    const requestRefund = (amountToman: number, orderReturnId?: string) =>
      refunds.create(buyer.id, {
        orderId: order.id,
        orderReturnId,
        amountToman,
        idempotencyKey: randomUUID(),
      });
    const total = (campaignId = campaign.id) => offerCommitmentUsage(db, campaignId);
    const unallocated = await requestRefund(1);
    await refunds.confirm(unallocated.id, buyer.id, { externalReference: randomUUID() });
    await expect(total()).resolves.toMatchObject({ _sum: { merchandiseDiscountToman: 40_000 } });
    await expect(readPublic()).resolves.toMatchObject({ campaignOffer: null });
    const returnOne = () =>
      returns.create(order.id, buyer.id, {
        items: [{ orderItemId: shipped.items[0].id, quantity: 1 }],
      });
    const first = await returnOne();
    const linked = await requestRefund(80_000, first.id);
    await expect(requestRefund(1, first.id)).rejects.toMatchObject({ status: 409 });
    await expect(returns.cancel(first.id, buyer.id, {})).rejects.toMatchObject({ status: 409 });
    const firstReference = { externalReference: randomUUID() };
    const receive = (entry: typeof first) =>
      returns.receive(entry.id, buyer.id, {
        items: [{ returnItemId: entry.items[0].id, disposition: 'RESTOCK' }],
      });
    await Promise.all([refunds.confirm(linked.id, buyer.id, firstReference), receive(first)]);
    await refunds.confirm(linked.id, buyer.id, firstReference);
    await receive(first);
    await expect(total()).resolves.toMatchObject({ _sum: { merchandiseDiscountToman: 20_000 } });
    await expect(total(ship.id)).resolves.toMatchObject({ _sum: { shippingDiscountToman: 1_000 } });
    await expect(quotas.get(campaign.id, product.slug)).resolves.toMatchObject({
      siteSold: 1,
      remaining: 1,
    });
    await expect(readPublic()).resolves.toMatchObject(offer);
    expect(await db.campaignReturnAdjustment.count()).toBe(1);

    await db.campaign.updateMany({
      where: { id: { in: [campaign.id, ship.id] } },
      data: { endsAt: new Date(Date.now() - 1_000) },
    });
    const second = await returnOne();
    const final = await requestRefund(79_999, second.id);
    await refunds.confirm(final.id, buyer.id, { externalReference: randomUUID() });
    await receive(second);
    expect(await db.campaignReturnAdjustment.count()).toBe(2);
    await expect(total()).resolves.toMatchObject({
      _count: { _all: 0 },
      _sum: { merchandiseDiscountToman: 0 },
    });
    await expect(total(ship.id)).resolves.toMatchObject({ _sum: { shippingDiscountToman: 0 } });
    await expect(
      db.payment.findUniqueOrThrow({ where: { orderId: order.id } }),
    ).resolves.toMatchObject({ status: 'REFUNDED' });
    await expect(
      db.orderPriceQuote.findUniqueOrThrow({ where: { orderId: order.id } }),
    ).resolves.toMatchObject({
      snapshot: shipped.priceQuote!.snapshot,
      merchandiseDiscountToman: 40_000,
      shippingDiscountToman: 1_000,
    });
    await expect(quotas.get(campaign.id, product.slug)).resolves.toMatchObject({ siteSold: 0 });
    await expect(readPublic()).resolves.toMatchObject({
      campaignOffer: null,
      salePriceToman: 100_000,
    });
  } finally {
    await close();
  }
});
