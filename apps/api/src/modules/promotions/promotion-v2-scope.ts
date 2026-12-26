import { BadRequestException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import {
  campaignBasePriceSelect,
  effectiveCampaignPrice,
  hasValidCampaignBase,
} from '../pricing/campaign-base-price';
import type { V2PromotionPolicyDto, V2PromotionReadinessDto } from './dto/promotion.dto';
import { linkedFestivalMemberships, readFestivalMemberIds } from '../campaigns/festival-membership';
import { committedDiscount, discountBudget, offerCommitmentUsage } from './promotion-budget';
import {
  readV2PricingPolicy,
  resolveV2SpecialPrice,
  v2RemainingBudget,
  type V2PricingPolicy,
} from './promotion-v2-policy';

const activeProduct = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.ProductWhereInput;
const fixedScopeLimit = 5_000;

export function hasV2SalesScope(campaign: Campaign) {
  return campaign.allProducts || campaign.productIds.length > 0 || campaign.categoryIds.length > 0;
}

function salesScopeKey(campaign: Campaign) {
  return createHash('sha256')
    .update(
      JSON.stringify([
        campaign.allProducts,
        [...campaign.productIds].sort(),
        [...campaign.categoryIds].sort(),
      ]),
    )
    .digest('hex');
}

export function matchesSalesScope(campaign: Campaign, policy: V2PricingPolicy) {
  if (!campaign.salesScopeMode) return true;
  return (
    policy.scopeMode === campaign.salesScopeMode &&
    (policy.scopeMode !== 'FIXED' || policy.salesScopeKey === salesScopeKey(campaign))
  );
}

export function eligibleProducts(
  campaign: Campaign,
  fixedProductIds?: string[],
): Prisma.ProductWhereInput {
  if (fixedProductIds) return { ...activeProduct, id: { in: fixedProductIds } };
  if (campaign.allProducts) return activeProduct;
  return {
    ...activeProduct,
    OR: [
      { id: { in: campaign.productIds } },
      {
        categories: {
          some: {
            categoryId: { in: campaign.categoryIds },
            category: { isActive: true, deletedAt: null },
          },
        },
      },
    ],
  };
}

type PriceProduct = Prisma.ProductGetPayload<{ select: typeof campaignBasePriceSelect }>;

function pricingTargets(product: PriceProduct) {
  const count = product.variants.length;
  const card = effectiveCampaignPrice(product, undefined, count);
  const variant = product.variants[0];
  if (count === 1) {
    return [{ variantId: null, ...effectiveCampaignPrice(product, variant, count) }];
  }
  return [
    { variantId: null, ...card },
    ...product.variants.map((item) => ({
      variantId: item.id,
      ...effectiveCampaignPrice(product, item, count),
    })),
  ];
}

export async function prepareV2PricingPolicy(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  input: V2PromotionPolicyDto,
  kind: CampaignPromotion['kind'],
  previous: V2PricingPolicy | null,
): Promise<V2PricingPolicy> {
  if (campaign.salesScopeMode && input.scopeMode !== campaign.salesScopeMode)
    throw new BadRequestException('Use the scope mode saved in the sales offer.');
  if (input.refreshFixedScope && input.scopeMode !== 'FIXED')
    throw new BadRequestException('Only a fixed product scope can be refreshed.');
  const key =
    input.scopeMode === 'FIXED' && campaign.salesScopeMode ? salesScopeKey(campaign) : undefined;
  const matchingProducts =
    input.scopeMode === 'FIXED' &&
    (previous?.scopeMode !== 'FIXED' ||
      input.refreshFixedScope ||
      (key && key !== previous.salesScopeKey))
      ? await tx.product.findMany({
          where: eligibleProducts(campaign),
          orderBy: { id: 'asc' },
          take: fixedScopeLimit + 1,
          select: { id: true },
        })
      : null;
  const fixedProductIds =
    input.scopeMode === 'FIXED'
      ? (matchingProducts?.map(({ id }) => id) ?? previous?.fixedProductIds ?? [])
      : [];
  if (fixedProductIds.length > fixedScopeLimit)
    throw new BadRequestException('Choose a smaller fixed scope or a dynamic product scope.');
  const specialPrices = (input.specialPrices ?? []).map(({ productId, variantId, priceToman }) => ({
    productId: productId.toLowerCase(),
    variantId: variantId?.toLowerCase() ?? null,
    priceToman,
  }));
  if (specialPrices.length && kind !== 'FIXED_PRICE')
    throw new BadRequestException('Special price targets require the fixed offer price rule.');
  if (
    new Set(specialPrices.map(({ productId, variantId }) => `${productId}/${variantId ?? ''}`))
      .size !== specialPrices.length
  )
    throw new BadRequestException('Each product or variant can have only one special price entry.');

  if (specialPrices.length) {
    const products = await tx.product.findMany({
      where: {
        AND: [
          eligibleProducts(campaign, input.scopeMode === 'FIXED' ? fixedProductIds : undefined),
          { id: { in: [...new Set(specialPrices.map(({ productId }) => productId))] } },
        ],
      },
      select: campaignBasePriceSelect,
    });
    const targets = new Map(products.map((product) => [product.id, pricingTargets(product)]));
    for (const price of specialPrices) {
      const target = targets
        .get(price.productId)
        ?.find(({ variantId }) => variantId === price.variantId);
      if (!target)
        throw new BadRequestException(
          'Choose a price target in the product scope. Use the product entry for a single variant.',
        );
      if (
        price.priceToman !== null &&
        (!isNonNegativeTomanInt(price.priceToman) ||
          price.priceToman === 0 ||
          target.ordinaryToman === null ||
          price.priceToman > target.ordinaryToman)
      )
        throw new BadRequestException(
          'The special price cannot exceed the current ordinary sale price.',
        );
    }
  }
  return {
    scopeMode: input.scopeMode,
    fixedProductIds,
    ...(key === undefined ? {} : { salesScopeKey: key }),
    limitBudget: input.limitBudget ?? true,
    limitOrderAmount: input.limitOrderAmount ?? true,
    limitOrderPercent: input.limitOrderPercent ?? true,
    maxUsesPerCustomer: input.maxUsesPerCustomer ?? null,
    combineWithMerchandise: kind === 'FREE_SHIPPING' && input.combineWithMerchandise === true,
    allowWalletCredit: input.allowWalletCredit ?? previous?.allowWalletCredit ?? true,
    allowPurchaseReward: input.allowPurchaseReward ?? previous?.allowPurchaseReward ?? true,
    specialPrices,
  };
}

export async function v2PromotionReadiness(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion | null,
): Promise<V2PromotionReadinessDto> {
  const policy = readV2PricingPolicy(rule?.v2PricingPolicy);
  if (!rule || !policy || !hasV2SalesScope(campaign))
    return {
      ready: false,
      productsChecked: 0,
      blockedProducts: 0,
      blockers: ['Configure an explicit scope for the version 2 sales offer.'],
    };
  if (!matchesSalesScope(campaign, policy))
    return {
      ready: false,
      productsChecked: 0,
      blockedProducts: 0,
      blockers: ['Save the promotion again to apply the updated sales scope.'],
    };
  const blockers: string[] = [];
  const usage = await offerCommitmentUsage(tx, campaign.id);
  if (v2RemainingBudget(discountBudget(campaign) - committedDiscount(usage), policy) <= 0)
    blockers.push('No discount budget remains for this campaign.');
  if (rule.maxUses !== null && usage._count._all >= rule.maxUses)
    blockers.push('The promotion has reached its redemption limit.');
  const where: Prisma.ProductWhereInput = eligibleProducts(
    campaign,
    policy.scopeMode === 'FIXED' ? policy.fixedProductIds : undefined,
  );
  const batchSize = 200;
  let after: string | undefined;
  let productsChecked = 0;
  let blockedProducts = 0;
  const bundleProducts = new Set(rule.bundleProductIds);
  const membership = campaign.salesFestivalId
    ? (await linkedFestivalMemberships(tx, [campaign.salesFestivalId])).get(
        campaign.salesFestivalId,
      )
    : undefined;
  while (true) {
    const products: PriceProduct[] = await tx.product.findMany({
      where: {
        AND: [
          where,
          ...(after ? [{ id: { gt: after } }] : []),
          ...(rule.kind === 'BUNDLE' ? [{ id: { in: rule.bundleProductIds } }] : []),
        ],
      },
      orderBy: { id: 'asc' },
      take: batchSize,
      select: campaignBasePriceSelect,
    });
    const allowed = membership
      ? await readFestivalMemberIds(
          tx,
          membership,
          products.map(({ id }) => id),
        )
      : undefined;
    for (const product of products) {
      if (allowed && !allowed.has(product.id)) continue;
      productsChecked += 1;
      bundleProducts.delete(product.id);
      if (rule.kind === 'FREE_SHIPPING') continue;
      const targets = pricingTargets(product);
      const blocked = targets.some(({ variantId, ordinaryToman, baseToman }) => {
        if (rule.kind !== 'FIXED_PRICE') return !hasValidCampaignBase(ordinaryToman, baseToman);
        const { status } = resolveV2SpecialPrice(policy, {
          productId: product.id,
          variantId,
          activeVariantCount: product.variants.length,
          unitSalePriceToman: ordinaryToman,
          campaignBasePriceToman: baseToman,
        });
        return status === 'MISSING' || status === 'INVALID';
      });
      if (blocked || !product.variants.length) blockedProducts += 1;
    }
    if (products.length < batchSize) break;
    after = products.at(-1)?.id;
  }
  if (!productsChecked || bundleProducts.size > 0)
    blockers.push('Choose available products for this sales offer.');
  if (blockedProducts)
    blockers.push(
      rule.kind === 'FIXED_PRICE'
        ? 'Set a valid special price or explicitly exclude every affected price target.'
        : 'Confirm a valid campaign base price for every affected price target.',
    );
  return { ready: blockers.length === 0, productsChecked, blockedProducts, blockers };
}
