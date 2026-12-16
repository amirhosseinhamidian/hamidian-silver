import { ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';
import request from 'supertest';
import { configureApiRouting } from '../src/app.setup';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PricingController } from '../src/modules/pricing/pricing.controller';
import { PricingService } from '../src/modules/pricing/pricing.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { PromotionsController } from '../src/modules/promotions/promotions.controller';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('previews group discounts, special prices and conditions without saving a draft rule', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService();
  const promotions = new PromotionsService(db, config);
  const campaigns = new CampaignsService(db, new PublicMediaUrlService(config));
  const module = await Test.createTestingModule({
    controllers: [PromotionsController],
    providers: [
      { provide: PromotionsService, useValue: promotions },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = module.createNestApplication();
  try {
    const owner = await db.user.create({ data: { phone: '+982100002323' } });
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      req.auth = {
        userId: owner.id,
        permissionCodes:
          req.headers.authorization === 'editor'
            ? ['settings.read', 'settings.write']
            : req.headers.authorization === 'reader'
              ? ['settings.read']
              : [],
      };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({ whitelist: true, forbidNonWhitelisted: true, transform: true }),
    );
    await app.listen(0, '127.0.0.1');
    const http = request(await app.getUrl());
    const makeProduct = (
      slug: string,
      variants: { sku: string; salePriceToman: number; campaignBasePriceToman?: number }[],
    ) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman: 4_500_000,
          campaignBasePriceToman: 5_000_000,
          variants: { create: variants },
        },
        include: { variants: { orderBy: { sku: 'asc' } } },
      });
    const single = await makeProduct('batch-single', [{ sku: 'T23-S', salePriceToman: 4_400_000 }]);
    const multi = await makeProduct('batch-multi', [
      { sku: 'T23-A', salePriceToman: 4_400_000, campaignBasePriceToman: 4_800_000 },
      { sku: 'T23-B', salePriceToman: 5_000_000, campaignBasePriceToman: 5_500_000 },
    ]);
    const outside = await makeProduct('batch-outside', [
      { sku: 'T23-OUT', salePriceToman: 4_400_000 },
    ]);
    const now = Date.now();
    const offer = await campaigns.create(
      {
        slug: 'mcr-t23-batch',
        name: 'قیمت گروهی',
        goal: 'آزمون',
        message: 'آزمون',
        managementPurpose: 'SALES',
        activityVersion: 2,
        salesScopeMode: 'DYNAMIC',
        allProducts: false,
        productSlugs: [single.slug, multi.slug],
        categorySlugs: [],
        budgetToman: 2_000_000,
        startsTehran: formatTehranDate(new Date(now - 3_600_000)),
        endsTehran: formatTehranDate(new Date(now + 3_600_000)),
        bannerEnabled: false,
        bannerPriority: 0,
      },
      owner.id,
    );
    const path = `/api/v1/promotions/${offer.id}`;
    const productSlugs = [single.slug, multi.slug];
    const draft = {
      kind: 'FIXED_PRICE',
      value: 0,
      minSubtotalToman: 0,
      maxDiscountToman: 2_000_000,
      maxDiscountBps: 5_000,
      priority: 0,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: {
        scopeMode: 'DYNAMIC',
        specialPrices: [{ productId: multi.id, variantId: multi.variants[1].id, priceToman: null }],
      },
    };
    const preview = (input: Record<string, unknown>) =>
      http.post(`${path}/price-preview`).set('authorization', 'reader').send(input);
    await http.post(`${path}/price-preview`).send({ productSlugs }).expect(403);
    await http.put(path).set('authorization', 'reader').send(draft).expect(403);
    await preview({ productSlugs: Array(13).fill(single.slug) }).expect(400);
    await preview({ productSlugs: [single.slug, single.slug] }).expect(400);
    await preview({
      productSlugs: [outside.slug],
      draft,
      adjustment: { kind: 'PERCENT', value: 2000 },
    }).expect(400);
    await preview({ productSlugs, draft, adjustment: { kind: 'PERCENT', value: 5001 } }).expect(
      400,
    );
    await preview({ productSlugs, draft, adjustment: { kind: 'FIXED', value: 100_000 } }).expect(
      400,
    );
    await preview({ productSlugs, draft, adjustment: { kind: 'FIXED', value: 5_000_000 } }).expect(
      400,
    );
    await preview({ productSlugs, draft: { ...draft, expectedVersion: 1 } }).expect(409);
    const { body: proposed } = await preview({
      productSlugs,
      draft,
      adjustment: { kind: 'PERCENT', value: 2_000 },
    })
      .expect('Cache-Control', 'private, no-store')
      .expect(200);
    expect(proposed.specialPrices).toHaveLength(4);
    expect(proposed.specialPrices).toEqual(
      expect.arrayContaining([
        { productId: single.id, variantId: null, priceToman: 4_000_000 },
        { productId: multi.id, variantId: null, priceToman: 4_000_000 },
        { productId: multi.id, variantId: multi.variants[0].id, priceToman: 3_840_000 },
        { productId: multi.id, variantId: multi.variants[1].id, priceToman: null },
      ]),
    );
    expect(proposed.items[0].prices[0]).toMatchObject({
      variantId: null,
      regularToman: 4_400_000,
      campaignBasePriceToman: 5_000_000,
      offer: { price: { finalToman: 4_000_000 } },
    });
    expect(proposed.items[1].prices[2]).toMatchObject({
      offer: null,
      specialPriceStatus: 'EXCLUDED',
    });
    const { body: fixed } = await preview({
      productSlugs,
      draft,
      adjustment: { kind: 'FIXED', value: 1_000_000 },
    }).expect(200);
    expect(fixed.specialPrices).toContainEqual({
      productId: multi.id,
      variantId: multi.variants[0].id,
      priceToman: 3_800_000,
    });
    const manual = proposed.specialPrices.map(
      (price: { productId: string; variantId: string | null; priceToman: number | null }) =>
        price.productId === single.id ? { ...price, priceToman: 3_900_000 } : price,
    );
    const manualDraft = { ...draft, v2Policy: { ...draft.v2Policy, specialPrices: manual } };
    const { body: conditional } = await preview({
      productSlugs,
      draft: { ...manualDraft, couponCode: 'T23-CODE', minSubtotalToman: 8_000_000 },
    }).expect(200);
    expect(conditional.items[0].prices[0]).toMatchObject({
      specialPriceToman: 3_900_000,
      offer: { conditions: ['COUPON', 'MINIMUM'], minimumToman: 8_000_000, price: null },
    });
    const { body: capped } = await preview({
      productSlugs,
      draft: { ...manualDraft, maxDiscountToman: 100_000 },
    }).expect(200);
    expect(capped.items[0].prices[0]).toMatchObject({ specialPriceToman: 3_900_000, offer: null });
    const { body: percent } = await preview({
      productSlugs,
      draft: { ...draft, kind: 'PERCENT', value: 2_000, v2Policy: { scopeMode: 'DYNAMIC' } },
    }).expect(200);
    expect(percent.items[1].prices[1]).toMatchObject({
      offer: { price: { finalToman: 3_840_000 } },
    });
    for (const [kind, condition, value, minimum, bundle] of [
      ['FIXED', 'ORDER_AMOUNT', 1_000_000, 0, []],
      ['THRESHOLD', 'MINIMUM', 1_000_000, 5_000_000, []],
      ['BUNDLE', 'BUNDLE', 1_000_000, 0, productSlugs],
      ['FREE_SHIPPING', 'SHIPPING', 0, 0, []],
    ] as const) {
      const { body } = await preview({
        productSlugs,
        draft: {
          ...draft,
          kind,
          value,
          minSubtotalToman: minimum,
          bundleProductSlugs: bundle,
          v2Policy: { scopeMode: 'DYNAMIC' },
        },
      }).expect(200);
      expect(body.items[0].prices[0]).toMatchObject({
        offer: { conditions: expect.arrayContaining([condition]), price: null },
      });
    }
    expect(await db.campaignPromotion.count({ where: { campaignId: offer.id } })).toBe(0);
    expect(await db.campaignRevision.count({ where: { campaignId: offer.id } })).toBe(1);
    await http.put(path).set('authorization', 'editor').send(manualDraft).expect(200);
    const { body: saved } = await preview({ productSlugs }).expect(200);
    expect(saved.items[0].prices[0]).toMatchObject({
      specialPriceToman: 3_900_000,
      offer: { price: { finalToman: 3_900_000 } },
    });
    const { body: existing } = await http
      .get(`${path}/product-preview`)
      .set('authorization', 'reader')
      .query({ slug: single.slug })
      .expect(200);
    expect(existing.prices).toEqual(saved.items[0].prices);
  } finally {
    await app.close();
    await close();
  }
});

it('audits real campaign bases and previews the best single V2 offer without creating checkout effects', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const pricing = new PricingService(db);
  const promotions = new PromotionsService(db);
  const campaigns = new CampaignsService(db, new PublicMediaUrlService(new ConfigService()));
  const testing = await Test.createTestingModule({
    controllers: [PricingController],
    providers: [
      { provide: PricingService, useValue: pricing },
      { provide: APP_GUARD, useClass: PermissionsGuard },
    ],
  }).compile();
  const app = testing.createNestApplication();
  try {
    const owner = await db.user.create({ data: { phone: '+982100005470' } });
    app.use((req: IncomingMessage & { auth?: unknown }, _res: unknown, next: () => void) => {
      if (req.headers.authorization)
        req.auth = {
          userId: owner.id,
          permissionCodes:
            req.headers.authorization === 'writer'
              ? ['pricing.read', 'pricing.write']
              : ['pricing.read'],
        };
      next();
    });
    configureApiRouting(app);
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    await app.init();
    const http = request(app.getHttpServer());
    const product = await db.product.create({
      data: {
        name: 'انگشتر آزمایشی',
        slug: 'mcr-v2-ring',
        status: 'ACTIVE',
        salePriceToman: 4_500_000,
        compareAtPriceToman: 7_000_000,
        variants: { create: { sku: 'MCR-V2-RING' } },
      },
      include: { variants: true },
    });
    const path = `/api/v1/pricing/products/${product.id}/campaign-base-price`;
    await http.get(path).expect(401);
    await http
      .patch(path)
      .set('authorization', 'reader')
      .send({ baseToman: 5_000_000, expectedBaseToman: null, reason: 'شاهد قیمت' })
      .expect(403);
    const initial = await http.get(path).set('authorization', 'reader').expect(200);
    expect(initial.body.product).toMatchObject({
      ordinaryToman: 4_500_000,
      baseToman: null,
      valid: false,
    });
    const put = (body: object) => http.patch(path).set('authorization', 'writer').send(body);
    const update = {
      baseToman: 5_000_000,
      expectedBaseToman: null,
      reason: '  تأیید مبنای کمپین  ',
    };
    await put({ ...update, baseToman: 4_499_999 }).expect(400);
    await put({ ...update, variantId: product.variants[0].id }).expect(400);
    const replacements = await Promise.all([put(update), put(update)]);
    expect(replacements.map(({ status }) => status).sort()).toEqual([200, 409]);
    expect(
      await db.campaignBasePriceHistory.findMany({ where: { productId: product.id } }),
    ).toMatchObject([
      {
        previousToman: null,
        newToman: 5_000_000,
        ordinaryToman: 4_500_000,
        actorUserId: owner.id,
        reason: 'تأیید مبنای کمپین',
      },
    ]);
    expect((await pricing.getCampaignBasePrices(product.id)).variants[0]).toMatchObject({
      baseToman: 5_000_000,
    });

    const multi = await db.product.create({
      data: {
        name: 'دستبند آزمایشی',
        slug: 'mcr-v2-bracelet',
        status: 'ACTIVE',
        salePriceToman: 3_000_000,
        variants: {
          create: [
            { sku: 'MCR-V2-B1', salePriceToman: 3_000_000 },
            { sku: 'MCR-V2-B2', salePriceToman: 2_500_000 },
          ],
        },
      },
      include: { variants: { orderBy: { sku: 'asc' } } },
    });
    await pricing.setCampaignBasePrice(
      multi.id,
      { baseToman: 4_000_000, expectedBaseToman: null, reason: 'پایهٔ کارت' },
      owner.id,
    );
    await pricing.setCampaignBasePrice(
      multi.id,
      {
        variantId: multi.variants[0].id,
        baseToman: 3_500_000,
        expectedBaseToman: null,
        reason: 'پایهٔ واریانت',
      },
      owner.id,
    );
    expect(await pricing.getCampaignBasePrices(multi.id)).toMatchObject({
      product: { baseToman: 4_000_000 },
      variants: [{ baseToman: 3_500_000 }, { baseToman: null, valid: false }],
    });

    const now = new Date();
    const draft = {
      name: 'فروش آزمایشی',
      goal: 'پیشنهاد',
      message: 'محصولات منتخب',
      managementPurpose: 'SALES' as const,
      allProducts: false,
      productSlugs: [product.slug],
      categorySlugs: [],
      budgetToman: 2_000_000,
      startsTehran: formatTehranDate(new Date(now.getTime() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(now.getTime() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const auto = await campaigns.create(
      { ...draft, slug: 'mcr-v2-auto', activityVersion: 2 },
      owner.id,
    );
    const coupon = await campaigns.create(
      { ...draft, slug: 'mcr-v2-coupon', activityVersion: 2 },
      owner.id,
    );
    const legacy = await campaigns.create({ ...draft, slug: 'mcr-v1-offer' }, owner.id);
    const rule = {
      kind: 'PERCENT' as const,
      value: 2_000,
      minSubtotalToman: 0,
      maxDiscountToman: 2_000_000,
      maxDiscountBps: 5_000,
      priority: 100,
      bundleProductSlugs: [],
      expectedVersion: 0,
      v2Policy: { scopeMode: 'DYNAMIC' as const },
    };
    await promotions.save(auto.id, rule, owner.id);
    await expect(
      promotions.save(legacy.id, { ...rule, kind: 'FIXED_PRICE', value: 3_900_000 }, owner.id),
    ).rejects.toMatchObject({ status: 400 });
    await promotions.save(
      coupon.id,
      {
        ...rule,
        kind: 'FIXED_PRICE',
        value: 3_900_000,
        couponCode: 'MCR-V2',
        maxUses: 5,
        priority: 0,
        v2Policy: {
          scopeMode: 'DYNAMIC',
          specialPrices: [{ productId: product.id, priceToman: 3_900_000 }],
        },
      },
      owner.id,
    );
    expect((await promotions.productPricePreview(auto.id, product.slug)).prices[0]).toMatchObject({
      campaignBasePriceToman: 5_000_000,
      offer: { price: { regularToman: 4_500_000, discountToman: 500_000, finalToman: 4_000_000 } },
    });
    const input = {
      expectedRevision: 2,
      candidateCampaignIds: [coupon.id],
      items: [{ slug: product.slug, quantity: 1, unitSalePriceToman: 1 }],
      shippingToman: 100_000,
      hasPaidOrder: false,
    };
    const automatic = await campaigns.simulate(auto.id, input);
    expect(automatic).toMatchObject({
      selectedCampaignId: auto.id,
      merchandiseToman: 4_500_000,
      merchandiseDiscountToman: 500_000,
      payableToman: 4_100_000,
    });
    expect(await campaigns.simulate(auto.id, { ...input, couponCode: 'mcr-v2' })).toMatchObject({
      selectedCampaignId: coupon.id,
      merchandiseDiscountToman: 600_000,
      payableToman: 4_000_000,
    });
    await expect(
      campaigns.transition(
        auto.id,
        { expectedRevision: 2, action: 'APPROVE', requestId: randomUUID() },
        owner.id,
      ),
    ).rejects.toMatchObject({ status: 409 });
    await db.campaign.update({ where: { id: auto.id }, data: { status: 'ACTIVE' } });
    expect(await promotions.catalogPromotions(db, now)).toEqual([]);
    await expect(
      db.$transaction((tx) =>
        promotions.apply(
          tx,
          [{ productId: product.id, quantity: 1, categoryIds: [], unitSalePriceToman: 4_500_000 }],
          100_000,
          now,
          null,
        ),
      ),
    ).resolves.toBeNull();
    await db.product.update({ where: { id: product.id }, data: { salePriceToman: 5_100_000 } });
    expect(await campaigns.simulate(auto.id, input)).toMatchObject({
      selectedCampaignId: null,
      merchandiseDiscountToman: 0,
      payableToman: 5_200_000,
    });
    expect(await db.orderPriceQuote.count()).toBe(0);
    expect(await db.campaignQuotaAllocation.count()).toBe(0);
  } finally {
    try {
      await app.close();
    } finally {
      await close();
    }
  }
});
