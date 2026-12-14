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
import { createIsolatedTestDatabase } from './support/isolated-test-database';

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
