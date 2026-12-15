import { BadRequestException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import { campaignBasePriceSelect, effectiveCampaignPrice } from '../pricing/campaign-base-price';
import { isPromotionTarget } from '../promotions/promotion-engine';
import { chooseOfferCombination } from '../promotions/promotion-combinations';
import { isV2PromotionTarget, readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import { normalizeCoupon } from '../promotions/promotions.service';
import { readBasketOffers } from './campaign-offer-pricing';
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
      variants: {
        ...campaignBasePriceSelect.variants,
        select: { ...campaignBasePriceSelect.variants.select, name: true, sku: true },
      },
      slug: true,
      categories: {
        where: { category: { isActive: true, deletedAt: null } },
        select: { categoryId: true },
      },
    },
  });
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const variantLabels: Record<string, string> = {};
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
    variantLabels[variant.id] = `${product.name} · ${variant.name ?? variant.sku}`;
    return {
      productId: product.id,
      variantId: variant.id,
      lineId: variant.id,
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
  const coupon = normalizeCoupon(input.couponCode);
  const { candidates, customerRequired } = await readBasketOffers(
    tx,
    [{ ...campaign, promotion: rule }, ...others],
    lines,
    { hasPaidOrder, coupon, customerId },
  );
  const combination = chooseOfferCombination(candidates, lines, input.shippingToman, coupon);
  const { offers, merchandiseDiscountToman, shippingDiscountToman, quotaLimited } = combination;
  const primaryPolicy = readV2PricingPolicy(rule?.v2PricingPolicy);
  const assigned = new Map<string, number>();
  for (const offer of offers)
    for (const { lineId, quantity } of offer.items)
      assigned.set(lineId, (assigned.get(lineId) ?? 0) + quantity);
  const eligibleSubtotalToman = assigned.size
    ? lines.reduce(
        (sum, line) => sum + line.unitSalePriceToman * (assigned.get(line.lineId) ?? 0),
        0,
      )
    : offers[0]?.eligibleSubtotalToman;
  return {
    quotaLimited,
    offerPlan: combination,
    variantLabels,
    selectedCampaignId: offers[0]?.campaignId ?? null,
    merchandiseToman,
    eligibleSubtotalToman:
      eligibleSubtotalToman ??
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
    reason: offers.length
      ? null
      : customerRequired
        ? 'Choose a customer to evaluate the per-customer redemption limit.'
        : 'No eligible offer improves the ordinary price for the sample basket.',
  };
}
