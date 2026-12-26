import type { PublicCampaignQuotaDto } from '../campaigns/dto/campaign-quota.dto';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import type { CatalogCampaignOfferDto, CampaignCondition } from './dto/promotion.dto';
import { calculatePromotion, isPromotionTarget, type PromotionLine } from './promotion-engine';
import { calculateV2Promotion } from './promotion-engine-v2';
import {
  isV2PromotionTarget,
  resolveV2SpecialPrice,
  type V2PricingPolicy,
} from './promotion-v2-policy';

type ProductTarget = Pick<PromotionLine, 'productId' | 'categoryIds' | 'variantId'>;

export function catalogCampaignConditions(
  campaign: Pick<Campaign, 'audience'>,
  rule: Pick<CampaignPromotion, 'couponCode' | 'minSubtotalToman' | 'kind'>,
  policy?: V2PricingPolicy | null,
): CampaignCondition[] {
  const conditions: CampaignCondition[] = [];
  if (rule.couponCode) conditions.push('COUPON');
  if (campaign.audience !== 'ALL_CUSTOMERS' || policy?.maxUsesPerCustomer != null)
    conditions.push('CUSTOMER');
  if (rule.minSubtotalToman > 0) conditions.push('MINIMUM');
  if (rule.kind === 'FIXED' || rule.kind === 'THRESHOLD') conditions.push('ORDER_AMOUNT');
  if (rule.kind === 'BUNDLE') conditions.push('BUNDLE');
  if (rule.kind === 'FREE_SHIPPING') conditions.push('SHIPPING');
  return conditions;
}

export type CatalogPromotionCandidate = Pick<
  CampaignPromotion,
  | 'campaignId'
  | 'kind'
  | 'value'
  | 'minSubtotalToman'
  | 'maxDiscountToman'
  | 'maxDiscountBps'
  | 'bundleProductIds'
  | 'couponCode'
> & {
  campaign: Pick<
    Campaign,
    'name' | 'allProducts' | 'productIds' | 'categoryIds' | 'audience' | 'endsAt'
  >;
  remainingToman: number;
  percentageOverrides?: Prisma.JsonValue;
};

export function bestPublicCatalogOffer(
  legacy: CatalogCampaignOfferDto | null,
  current?: CatalogCampaignOfferDto,
) {
  if (!current?.price) return legacy ?? current ?? null;
  return legacy?.price && legacy.price.finalToman <= current.price.finalToman ? legacy : current;
}

export function catalogQuotaForOffer(
  offer: CatalogCampaignOfferDto | null | undefined,
  legacy: PublicCampaignQuotaDto | undefined,
  current: PublicCampaignQuotaDto | undefined,
) {
  if (offer) return [current, legacy].find((quota) => quota?.campaignId === offer.campaignId);
  return current ?? legacy;
}

export function selectCatalogPromotion(
  candidates: readonly CatalogPromotionCandidate[],
  target: ProductTarget,
  regularToman: number | null,
  blockedCampaignId?: string,
  previewV2?: {
    campaignBasePriceToman: number | null;
    activeVariantCount: number;
    policy: V2PricingPolicy;
  },
): CatalogCampaignOfferDto | null {
  if (regularToman === null || regularToman === 0 || !isNonNegativeTomanInt(regularToman))
    return null;

  const line = { ...target, unitSalePriceToman: regularToman, quantity: 1 };
  let conditional: CatalogCampaignOfferDto | null = null;
  for (const rule of candidates) {
    if (
      rule.campaignId === blockedCampaignId ||
      rule.remainingToman <= 0 ||
      !(previewV2
        ? isV2PromotionTarget(rule.campaign, previewV2.policy, target)
        : isPromotionTarget(rule.campaign, target)) ||
      (rule.kind === 'BUNDLE' && !rule.bundleProductIds.includes(target.productId))
    )
      continue;

    if (
      previewV2 &&
      rule.kind === 'FIXED_PRICE' &&
      resolveV2SpecialPrice(previewV2.policy, {
        ...line,
        campaignBasePriceToman: previewV2.campaignBasePriceToman,
        activeVariantCount: previewV2.activeVariantCount,
      }).status !== 'VALID'
    )
      continue;

    const conditions = catalogCampaignConditions(rule.campaign, rule, previewV2?.policy);

    const offer: CatalogCampaignOfferDto = {
      campaignId: rule.campaignId,
      name: rule.campaign.name,
      endsAt: rule.campaign.endsAt.toISOString(),
      conditions,
      minimumToman: rule.minSubtotalToman || null,
      price: null,
    };
    const automatic = !conditions.includes('COUPON') && !conditions.includes('CUSTOMER');
    const amounts = !automatic
      ? null
      : previewV2
        ? calculateV2Promotion(
            rule,
            [
              {
                ...line,
                campaignBasePriceToman: previewV2.campaignBasePriceToman,
                activeVariantCount: previewV2.activeVariantCount,
              },
            ],
            0,
            rule.remainingToman,
            previewV2.policy,
          )
        : calculatePromotion(rule, [line], 0, rule.remainingToman);
    if (conditions.length) {
      conditional ??= offer;
      // Match Checkout priority if this order-level rule already applies to one unit.
      if (amounts) return offer;
      continue;
    }
    if (!amounts) continue;

    const discountToman = amounts.merchandiseDiscountToman;
    const percentPrecision =
      Array.isArray(rule.percentageOverrides) && rule.percentageOverrides.length ? 100 : 1;
    return {
      ...offer,
      price: {
        regularToman,
        discountToman,
        discountPercent:
          Math.round((discountToman * 100 * percentPrecision) / regularToman) / percentPrecision,
        finalToman: regularToman - discountToman,
      },
    };
  }
  return conditional;
}
