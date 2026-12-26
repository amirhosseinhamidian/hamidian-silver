import { TOMAN_INT_MAX } from '../../common/toman';
import type { Campaign, Prisma } from '../../generated/prisma/client';
import { hasValidCampaignBase } from '../pricing/campaign-base-price';
import type { PromotionScopeMode, V2PromotionPolicyDto } from './dto/promotion.dto';
import { isPromotionTarget } from './promotion-engine';

type SpecialPrice = { productId: string; variantId: string | null; priceToman: number | null };

export type V2PricingPolicy = {
  scopeMode: PromotionScopeMode;
  fixedProductIds: string[];
  salesScopeKey?: string;
  limitBudget: boolean;
  limitOrderAmount: boolean;
  limitOrderPercent: boolean;
  maxUsesPerCustomer: number | null;
  combineWithMerchandise?: boolean;
  allowWalletCredit?: boolean;
  allowPurchaseReward?: boolean;
  specialPrices: SpecialPrice[];
};

export function readV2PricingPolicy(value: Prisma.JsonValue | undefined): V2PricingPolicy | null {
  if (!value || Array.isArray(value) || typeof value !== 'object') return null;
  const {
    scopeMode,
    fixedProductIds,
    salesScopeKey,
    limitBudget,
    limitOrderAmount,
    limitOrderPercent,
    maxUsesPerCustomer,
    combineWithMerchandise,
    allowWalletCredit,
    allowPurchaseReward,
    specialPrices,
  } = value;
  if (
    (scopeMode !== 'FIXED' && scopeMode !== 'DYNAMIC') ||
    !Array.isArray(fixedProductIds) ||
    !fixedProductIds.every((id) => typeof id === 'string') ||
    (salesScopeKey !== undefined && typeof salesScopeKey !== 'string') ||
    typeof limitBudget !== 'boolean' ||
    typeof limitOrderAmount !== 'boolean' ||
    typeof limitOrderPercent !== 'boolean' ||
    (combineWithMerchandise !== undefined && typeof combineWithMerchandise !== 'boolean') ||
    (allowWalletCredit !== undefined && typeof allowWalletCredit !== 'boolean') ||
    (allowPurchaseReward !== undefined && typeof allowPurchaseReward !== 'boolean') ||
    (maxUsesPerCustomer !== null &&
      (typeof maxUsesPerCustomer !== 'number' ||
        !Number.isInteger(maxUsesPerCustomer) ||
        maxUsesPerCustomer < 1 ||
        maxUsesPerCustomer > 1_000_000)) ||
    !Array.isArray(specialPrices)
  )
    return null;
  const prices = specialPrices.flatMap((entry) => {
    if (!entry || Array.isArray(entry) || typeof entry !== 'object') return [];
    const { productId, variantId, priceToman } = entry;
    return typeof productId === 'string' &&
      (variantId === null || typeof variantId === 'string') &&
      (priceToman === null ||
        (typeof priceToman === 'number' &&
          Number.isInteger(priceToman) &&
          priceToman > 0 &&
          priceToman <= TOMAN_INT_MAX))
      ? [{ productId, variantId, priceToman }]
      : [];
  });
  if (prices.length !== specialPrices.length) return null;
  return {
    scopeMode,
    fixedProductIds,
    ...(salesScopeKey === undefined ? {} : { salesScopeKey }),
    limitBudget,
    limitOrderAmount,
    limitOrderPercent,
    maxUsesPerCustomer,
    combineWithMerchandise: combineWithMerchandise === true,
    allowWalletCredit: allowWalletCredit !== false,
    allowPurchaseReward: allowPurchaseReward !== false,
    specialPrices: prices,
  };
}

export function promotionPolicyDto(policy: V2PricingPolicy): V2PromotionPolicyDto {
  const {
    scopeMode,
    limitBudget,
    limitOrderAmount,
    limitOrderPercent,
    maxUsesPerCustomer,
    combineWithMerchandise,
    allowWalletCredit,
    allowPurchaseReward,
    specialPrices,
  } = policy;
  return {
    scopeMode,
    limitBudget,
    limitOrderAmount,
    limitOrderPercent,
    maxUsesPerCustomer,
    combineWithMerchandise,
    allowWalletCredit,
    allowPurchaseReward,
    specialPrices,
  };
}

type Target = Pick<Campaign, 'allProducts' | 'productIds' | 'categoryIds'>;

export function isV2PromotionTarget(
  campaign: Target,
  policy: V2PricingPolicy,
  line: { productId: string; categoryIds: readonly string[] },
) {
  return policy.scopeMode === 'FIXED'
    ? policy.fixedProductIds.includes(line.productId)
    : isPromotionTarget(campaign, line);
}

export function v2RemainingBudget(remaining: number, policy: V2PricingPolicy | null) {
  return policy?.limitBudget === false ? TOMAN_INT_MAX : remaining;
}

export type SpecialPriceStatus = 'MISSING' | 'EXCLUDED' | 'INVALID' | 'VALID';

export function resolveV2SpecialPrice(
  policy: V2PricingPolicy,
  line: {
    productId: string;
    variantId?: string | null;
    activeVariantCount?: number;
    unitSalePriceToman: number | null;
    campaignBasePriceToman: number | null;
  },
): { status: SpecialPriceStatus; priceToman: number | null } {
  const variantId = line.activeVariantCount === 1 ? null : (line.variantId ?? null);
  const price = policy.specialPrices.find(
    (item) => item.productId === line.productId && item.variantId === variantId,
  );
  if (!price) return { status: 'MISSING', priceToman: null };
  if (price.priceToman === null) return { status: 'EXCLUDED', priceToman: null };
  const ordinary = line.unitSalePriceToman;
  if (
    ordinary === null ||
    ordinary < price.priceToman ||
    (line.campaignBasePriceToman !== null &&
      !hasValidCampaignBase(ordinary, line.campaignBasePriceToman))
  )
    return { status: 'INVALID', priceToman: price.priceToman };
  return { status: 'VALID', priceToman: price.priceToman };
}
