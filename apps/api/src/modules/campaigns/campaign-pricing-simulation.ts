import { BadRequestException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import {
  campaignBasePriceSelect,
  effectiveCampaignPrice,
  hasValidCampaignBase,
} from '../pricing/campaign-base-price';
import { committedDiscount, discountBudget, promotionUsage } from '../promotions/promotion-budget';
import { isPromotionTarget, matchesPromotionAudience } from '../promotions/promotion-engine';
import { chooseV2Promotion, type V2PromotionCandidate } from '../promotions/promotion-engine-v2';
import {
  isV2PromotionTarget,
  readV2PricingPolicy,
  resolveV2SpecialPrice,
  v2RemainingBudget,
} from '../promotions/promotion-v2-policy';
import { normalizeCoupon } from '../promotions/promotions.service';
import { planQuotaCapacity } from './campaign-quota';
import type {
  CampaignSimulationDto,
  CampaignSimulationInputDto,
} from './dto/campaign-operations.dto';

export async function simulateV2Campaign(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion | null,
  input: CampaignSimulationInputDto,
): Promise<CampaignSimulationDto> {
  if (campaign.managementPurpose !== 'SALES')
    throw new BadRequestException('Choose a version 2 sales offer to simulate campaign pricing.');

  const slugs = [...new Set(input.items.map(({ slug }) => slug))];
  const products = await tx.product.findMany({
    where: { slug: { in: slugs }, status: 'ACTIVE', deletedAt: null },
    select: {
      ...campaignBasePriceSelect,
      slug: true,
      categories: {
        where: { category: { isActive: true, deletedAt: null } },
        select: { categoryId: true },
      },
    },
  });
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const lines = input.items.map(({ slug, variantId, quantity }) => {
    const product = bySlug.get(slug);
    if (!product) throw new BadRequestException('Choose available products for the sample basket.');
    const variant = variantId
      ? product.variants.find(({ id }) => id === variantId.toLowerCase())
      : product.variants[0];
    if (!variant || (!variantId && product.variants.length !== 1))
      throw new BadRequestException('Choose the active variant for each version 2 sample line.');
    const { ordinaryToman, baseToman } = effectiveCampaignPrice(
      product,
      variant,
      product.variants.length,
    );
    if (ordinaryToman === null || ordinaryToman <= 0)
      throw new BadRequestException('The variant has no valid ordinary sale price.');
    return {
      productId: product.id,
      variantId: variant.id,
      categoryIds: product.categories.map(({ categoryId }) => categoryId),
      quantity,
      unitSalePriceToman: ordinaryToman,
      campaignBasePriceToman: baseToman,
      activeVariantCount: product.variants.length,
    };
  });
  if (new Set(lines.map(({ variantId }) => variantId)).size !== lines.length)
    throw new BadRequestException('Include each sample variant only once.');

  const merchandiseToman = lines.reduce(
    (sum, line) => sum + line.quantity * line.unitSalePriceToman,
    0,
  );
  if (!isNonNegativeTomanInt(merchandiseToman + input.shippingToman))
    throw new BadRequestException('The sample basket total exceeds the allowed amount.');

  const extraIds = [
    ...new Set((input.candidateCampaignIds ?? []).map((id) => id.toLowerCase())),
  ].filter((id) => id !== campaign.id);
  const others = extraIds.length
    ? await tx.campaign.findMany({
        where: {
          id: { in: extraIds },
          activityVersion: 2,
          managementPurpose: 'SALES',
          status: { not: 'ENDED' },
          archivedAt: null,
        },
        include: { promotion: true },
      })
    : [];
  if (extraIds.length !== others.length)
    throw new BadRequestException('Choose available version 2 sales offers for the sample basket.');
  const customerId = input.customerId?.toLowerCase();
  let hasPaidOrder = input.hasPaidOrder;
  if (customerId) {
    const user = await tx.user.findFirst({
      where: { id: customerId, deletedAt: null, isActive: true },
      select: { id: true },
    });
    if (!user) throw new BadRequestException('Choose an active customer for the sample basket.');
    hasPaidOrder = Boolean(
      await tx.order.findFirst({
        where: { userId: customerId, paidAt: { not: null } },
        select: { id: true },
      }),
    );
  }
  const candidates: V2PromotionCandidate[] = [];
  const limitedCampaigns = new Set<string>();
  const coupon = normalizeCoupon(input.couponCode);
  let customerRequired = false;
  for (const offer of [{ ...campaign, promotion: rule }, ...others]) {
    if (!offer.promotion) continue;
    if (
      (offer.promotion.couponCode !== null && offer.promotion.couponCode !== coupon) ||
      !matchesPromotionAudience(offer.audience, hasPaidOrder)
    )
      continue;
    const policy = readV2PricingPolicy(offer.promotion.v2PricingPolicy);
    if (!policy) continue;
    const usage = await promotionUsage(tx, offer.id);
    if (offer.promotion.maxUses !== null && usage._count._all >= offer.promotion.maxUses) continue;
    if (policy.maxUsesPerCustomer !== null) {
      if (!customerId) {
        customerRequired = true;
        continue;
      }
      const customerUsage = await promotionUsage(tx, offer.id, { userId: customerId });
      if (customerUsage._count._all >= policy.maxUsesPerCustomer) continue;
    }
    const { kind, bundleProductIds, value } = offer.promotion;
    const eligible = lines
      .filter((line) => {
        if (!isV2PromotionTarget(offer, policy, line)) return false;
        if (kind === 'FREE_SHIPPING') return true;
        if (kind === 'FIXED_PRICE') {
          const price = resolveV2SpecialPrice(policy, line);
          return (
            price.status === 'VALID' &&
            price.priceToman !== null &&
            price.priceToman < line.unitSalePriceToman
          );
        }
        const base = line.campaignBasePriceToman;
        if (base === null || !hasValidCampaignBase(line.unitSalePriceToman, base)) return false;
        if (kind === 'PERCENT')
          return base - Math.floor((base * value) / 10_000) < line.unitSalePriceToman;
        return kind !== 'BUNDLE' || bundleProductIds.includes(line.productId);
      })
      .sort((a, b) => a.variantId.localeCompare(b.variantId));
    const capacity = await planQuotaCapacity(tx, offer.id, eligible, true);
    const quotaLimited = capacity.some(
      ({ quantity }, index) => quantity < eligible[index].quantity,
    );
    if (quotaLimited) limitedCampaigns.add(offer.id);
    const quotaEligibleLines = eligible.flatMap((line, index) => {
      const { quantity } = capacity[index];
      return quantity ? [{ ...line, quantity }] : [];
    });
    candidates.push({
      ...offer.promotion,
      campaign: offer,
      policy,
      ...(quotaLimited ? { quotaEligibleLines } : {}),
      remainingToman: v2RemainingBudget(discountBudget(offer) - committedDiscount(usage), policy),
    });
  }
  const selected = chooseV2Promotion(candidates, lines, {
    shippingToman: input.shippingToman,
    hasPaidOrder,
    coupon,
  });
  const merchandiseDiscountToman = selected?.merchandiseDiscountToman ?? 0;
  const shippingDiscountToman = selected?.shippingDiscountToman ?? 0;
  const primaryPolicy = readV2PricingPolicy(rule?.v2PricingPolicy);
  return {
    quotaLimited: limitedCampaigns.has(selected?.campaignId ?? campaign.id),
    selectedCampaignId: selected?.campaignId ?? null,
    merchandiseToman,
    eligibleSubtotalToman:
      selected?.eligibleSubtotalToman ??
      lines
        .filter((line) =>
          primaryPolicy
            ? isV2PromotionTarget(campaign, primaryPolicy, line)
            : isPromotionTarget(campaign, line),
        )
        .reduce((sum, line) => sum + line.unitSalePriceToman * line.quantity, 0),
    shippingToman: input.shippingToman,
    merchandiseDiscountToman,
    shippingDiscountToman,
    payableToman:
      merchandiseToman + input.shippingToman - merchandiseDiscountToman - shippingDiscountToman,
    reason: selected
      ? null
      : customerRequired
        ? 'Choose a customer to evaluate the per-customer redemption limit.'
        : 'No eligible offer improves the ordinary price for the sample basket.',
  };
}
