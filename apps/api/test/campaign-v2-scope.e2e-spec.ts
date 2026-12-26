import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import type { CampaignSimulationInputDto } from '../src/modules/campaigns/dto/campaign-operations.dto';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('freezes product membership, checks each active price target and applies optional limits safely', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const owner = await db.user.create({ data: { phone: '+982100005480' } });
    const other = await db.user.create({ data: { phone: '+982100005481' } });
    const campaigns = new CampaignsService(db, new PublicMediaUrlService(new ConfigService()));
    const promotions = new PromotionsService(db);
    const now = new Date();
    const draft = {
      name: 'فروش آزمایشی',
      goal: 'قیمت اختصاصی',
      message: 'محصولات منتخب',
      managementPurpose: 'SALES' as const,
      activityVersion: 2 as const,
      allProducts: true,
      productSlugs: [],
      categorySlugs: [],
      budgetToman: 2_000_000,
      startsTehran: formatTehranDate(new Date(now.getTime() - 3_600_000)),
      endsTehran: formatTehranDate(new Date(now.getTime() + 3_600_000)),
      bannerEnabled: false,
      bannerPriority: 0,
    };
    const sample = async (
      id: string,
      slug: string,
      variantId?: string,
      options: Partial<CampaignSimulationInputDto> = {},
    ) => {
      const { revision } = await db.campaign.findUniqueOrThrow({
        where: { id },
        select: { revision: true },
      });
      return campaigns.simulate(id, {
        expectedRevision: revision,
        items: [{ slug, variantId, quantity: 1, unitSalePriceToman: 1 }],
        shippingToman: 0,
        hasPaidOrder: false,
        ...options,
      });
    };
    const rule = {
      kind: 'PERCENT' as const,
      value: 2_000,
      minSubtotalToman: 0,
      maxDiscountToman: 2_000_000,
      maxDiscountBps: 5_000,
      priority: 10,
      bundleProductSlugs: [],
      expectedVersion: 0,
    };
    const product = await db.product.create({
      data: {
        slug: 'scope-multi',
        name: 'انگشتر',
        status: 'ACTIVE',
        salePriceToman: 4_500_000,
        campaignBasePriceToman: 5_000_000,
        variants: {
          create: [
            { sku: 'SCOPE-ONE', salePriceToman: 4_500_000, campaignBasePriceToman: 5_000_000 },
            { sku: 'SCOPE-TWO', salePriceToman: 4_200_000, campaignBasePriceToman: 5_000_000 },
          ],
        },
      },
      include: { variants: { orderBy: { sku: 'asc' } } },
    });
    const [first, second] = product.variants;
    const pinned = await campaigns.create({ ...draft, slug: 'scope-fixed' }, owner.id);
    const fixed = {
      ...rule,
      kind: 'FIXED_PRICE' as const,
      value: 0,
      v2Policy: {
        scopeMode: 'FIXED' as const,
        specialPrices: [
          { productId: product.id, priceToman: 4_000_000 },
          { productId: product.id, variantId: first.id, priceToman: 3_900_000 },
        ],
      },
    };
    await expect(
      promotions.save(pinned.id, { ...rule, v2Policy: undefined }, owner.id),
    ).rejects.toMatchObject({ status: 400 });
    await promotions.save(pinned.id, fixed, owner.id);
    expect(await promotions.v2Readiness(pinned.id)).toMatchObject({
      ready: false,
      productsChecked: 1,
      blockedProducts: 1,
    });
    expect(await sample(pinned.id, product.slug, first.id)).toMatchObject({
      merchandiseDiscountToman: 600_000,
      payableToman: 3_900_000,
    });
    expect(await sample(pinned.id, product.slug, second.id)).toMatchObject({
      selectedCampaignId: null,
      payableToman: 4_200_000,
    });
    expect((await promotions.productPricePreview(pinned.id, product.slug)).prices).toMatchObject([
      { specialPriceStatus: 'VALID', offer: { price: { finalToman: 4_000_000 } } },
      { specialPriceStatus: 'VALID', offer: { price: { finalToman: 3_900_000 } } },
      { specialPriceStatus: 'MISSING', offer: null },
    ]);
    const explicit = [
      ...fixed.v2Policy.specialPrices,
      { productId: product.id, variantId: second.id, priceToman: null },
    ];
    await promotions.save(
      pinned.id,
      { ...fixed, expectedVersion: 1, v2Policy: { ...fixed.v2Policy, specialPrices: explicit } },
      owner.id,
    );
    expect(await promotions.v2Readiness(pinned.id)).toMatchObject({
      ready: true,
      blockedProducts: 0,
    });
    const third = await db.productVariant.create({
      data: {
        productId: product.id,
        sku: 'SCOPE-Z',
        salePriceToman: 4_300_000,
        campaignBasePriceToman: 5_000_000,
      },
    });
    expect(await promotions.v2Readiness(pinned.id)).toMatchObject({
      ready: false,
      blockedProducts: 1,
    });
    expect(await sample(pinned.id, product.slug, third.id)).toMatchObject({
      selectedCampaignId: null,
    });
    await expect(
      campaigns.transition(
        pinned.id,
        { action: 'APPROVE', expectedRevision: 3, requestId: randomUUID() },
        owner.id,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await db.productVariant.update({
      where: { id: first.id },
      data: { salePriceToman: 3_800_000 },
    });
    expect(await sample(pinned.id, product.slug, first.id)).toMatchObject({
      selectedCampaignId: null,
      payableToman: 3_800_000,
    });

    const newcomer = await db.product.create({
      data: {
        slug: 'scope-new',
        name: 'دستبند',
        status: 'ACTIVE',
        salePriceToman: 4_500_000,
        campaignBasePriceToman: 5_000_000,
        variants: { create: { sku: 'SCOPE-NEW', salePriceToman: 4_400_000 } },
      },
      include: { variants: true },
    });
    expect(await promotions.v2Readiness(pinned.id)).toMatchObject({ productsChecked: 1 });
    await expect(
      promotions.save(
        pinned.id,
        {
          ...fixed,
          expectedVersion: 2,
          v2Policy: {
            scopeMode: 'FIXED',
            specialPrices: [{ productId: newcomer.id, priceToman: 4_000_000 }],
          },
        },
        owner.id,
      ),
    ).rejects.toMatchObject({ status: 400 });
    await promotions.save(
      pinned.id,
      {
        ...fixed,
        expectedVersion: 2,
        v2Policy: {
          scopeMode: 'FIXED',
          refreshFixedScope: true,
          specialPrices: [{ productId: newcomer.id, priceToman: 4_000_000 }],
        },
      },
      owner.id,
    );
    const cardAndVariant = await promotions.productPricePreview(pinned.id, newcomer.slug);
    expect(cardAndVariant.prices.map((row) => row.regularToman)).toEqual([4_400_000, 4_400_000]);
    expect(cardAndVariant.prices.map((row) => row.offer?.price?.finalToman)).toEqual([
      4_000_000, 4_000_000,
    ]);
    expect(await sample(pinned.id, newcomer.slug)).toMatchObject({ payableToman: 4_000_000 });

    const dynamic = await campaigns.create(
      { ...draft, slug: 'scope-dynamic', budgetToman: 0, audience: 'RETURNING' },
      owner.id,
    );
    await promotions.save(dynamic.id, { ...rule, v2Policy: { scopeMode: 'DYNAMIC' } }, owner.id);
    expect(await promotions.v2Readiness(dynamic.id)).toMatchObject({
      ready: false,
      blockers: ['No discount budget remains for this campaign.'],
    });
    expect(
      await sample(dynamic.id, newcomer.slug, undefined, { hasPaidOrder: true }),
    ).toMatchObject({ selectedCampaignId: null });
    const warehouse = await db.warehouse.create({
      data: { code: 'MCR-T08', name: 'انبار آزمایش' },
    });
    for (const [user, orderNumber, withQuote] of [
      [owner, 'T08-OWNER', true],
      [other, 'T08-OTHER', false],
    ] as const) {
      await db.order.create({
        data: {
          orderNumber,
          userId: user.id,
          warehouseId: warehouse.id,
          status: 'PAID',
          createdAt: now,
          paidAt: now,
          reservationExpiresAt: new Date(now.getTime() + 30_000),
          merchandiseTotalToman: 5_000,
          grandTotalToman: 5_000,
          ...(withQuote
            ? {
                priceQuote: {
                  create: {
                    tokenHash: 'a'.repeat(64),
                    merchandiseDiscountToman: 500,
                    shippingDiscountToman: 0,
                    snapshot: { version: 2, offerPlan: { offers: [{ campaignId: dynamic.id }] } },
                    offerCommitments: {
                      create: {
                        campaignId: dynamic.id,
                        merchandiseDiscountToman: 500,
                        shippingDiscountToman: 0,
                        state: 'CAPTURED',
                      },
                    },
                  },
                },
              }
            : {}),
        },
      });
    }
    await promotions.save(
      dynamic.id,
      {
        ...rule,
        expectedVersion: 1,
        maxDiscountToman: 1,
        maxDiscountBps: 1,
        couponCode: 'SCOPE8',
        v2Policy: {
          scopeMode: 'DYNAMIC',
          limitBudget: false,
          limitOrderAmount: false,
          limitOrderPercent: false,
          maxUsesPerCustomer: 1,
        },
      },
      owner.id,
    );
    expect(
      await sample(dynamic.id, newcomer.slug, undefined, {
        hasPaidOrder: true,
        couponCode: 'SCOPE8',
      }),
    ).toMatchObject({ selectedCampaignId: null });
    expect(
      await sample(dynamic.id, newcomer.slug, undefined, {
        customerId: owner.id,
        couponCode: 'SCOPE8',
      }),
    ).toMatchObject({ selectedCampaignId: null });
    expect(
      await sample(dynamic.id, newcomer.slug, undefined, {
        customerId: other.id,
        couponCode: 'SCOPE8',
      }),
    ).toMatchObject({ merchandiseDiscountToman: 400_000 });
    const added = await db.productVariant.create({
      data: {
        productId: newcomer.id,
        sku: 'SCOPE-NEW-B',
        salePriceToman: 4_500_000,
        campaignBasePriceToman: 5_000_000,
      },
    });
    expect(
      await sample(dynamic.id, newcomer.slug, added.id, {
        customerId: other.id,
        couponCode: 'SCOPE8',
      }),
    ).toMatchObject({ merchandiseDiscountToman: 500_000 });
  } finally {
    await close();
  }
});
