import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import { hasValidCampaignBase } from '../pricing/campaign-base-price';
import type { BasketOffer, BasketOfferLine } from '../promotions/promotion-combinations';
import {
  committedDiscount,
  discountBudget,
  offerCommitmentUsage,
} from '../promotions/promotion-budget';
import { matchesPromotionAudience } from '../promotions/promotion-engine';
import {
  isV2PromotionTarget,
  readV2PricingPolicy,
  resolveV2SpecialPrice,
  v2RemainingBudget,
} from '../promotions/promotion-v2-policy';
import { readQuotaConstraints, type QuotaReader } from './campaign-quota';
import { linkedFestivalMemberships, readFestivalMemberIds } from './festival-membership';

type Offer = Campaign & { promotion: CampaignPromotion | null };

export async function readBasketOffers(
  tx: QuotaReader &
    Pick<Prisma.TransactionClient, 'campaignOfferCommitment' | 'campaignLanding' | '$queryRaw'>,
  offers: readonly Offer[],
  lines: readonly BasketOfferLine[],
  context:
    | { catalog: true }
    | {
        catalog?: never;
        coupon: string | null;
        hasPaidOrder: boolean;
        customerId?: string;
        sampleCustomerUnderLimit?: boolean;
      },
) {
  const candidates: BasketOffer[] = [];
  let customerRequired = false;
  const owners = [
    ...new Set(offers.flatMap(({ salesFestivalId }) => (salesFestivalId ? [salesFestivalId] : []))),
  ];
  const memberships = await linkedFestivalMemberships(tx, lines.length ? owners : []);
  const productIds = [...new Set(lines.map(({ productId }) => productId))];
  const eligibleByFestival = new Map<string, Set<string>>();
  for (const [id, membership] of memberships) {
    eligibleByFestival.set(id, await readFestivalMemberIds(tx, membership, productIds));
  }
  for (const offer of offers) {
    const rule = offer.promotion;
    const policy = readV2PricingPolicy(rule?.v2PricingPolicy);
    if (
      !rule ||
      !policy ||
      (!context.catalog &&
        ((rule.couponCode !== null && rule.couponCode !== context.coupon) ||
          !matchesPromotionAudience(offer.audience, context.hasPaidOrder)))
    )
      continue;

    const { kind, bundleProductIds, value } = rule;
    const festival = offer.salesFestivalId
      ? eligibleByFestival.get(offer.salesFestivalId)
      : undefined;
    const eligible = lines.filter((line) => {
      if (festival && !festival.has(line.productId)) return false;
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
    });
    if (!eligible.length) continue;

    const usage = await offerCommitmentUsage(tx, offer.id);
    if (rule.maxUses !== null && usage._count._all >= rule.maxUses) continue;
    if (
      !context.catalog &&
      policy.maxUsesPerCustomer !== null &&
      !context.sampleCustomerUnderLimit
    ) {
      if (!context.customerId) {
        customerRequired = true;
        continue;
      }
      const customerUsage = await offerCommitmentUsage(tx, offer.id, {
        userId: context.customerId,
      });
      if (customerUsage._count._all >= policy.maxUsesPerCustomer) continue;
    }
    const quotas = await readQuotaConstraints(tx, offer.id, eligible, true, context.catalog);
    const budgetRemainingToman = discountBudget(offer) - committedDiscount(usage);
    candidates.push({
      ...rule,
      name: offer.name,
      policy,
      eligible: new Map(eligible.map(({ lineId }, index) => [lineId, quotas[index]])),
      remainingToman: v2RemainingBudget(budgetRemainingToman, policy),
      budgetRemainingToman: policy.limitBudget ? budgetRemainingToman : null,
    });
  }
  return { candidates, customerRequired };
}
