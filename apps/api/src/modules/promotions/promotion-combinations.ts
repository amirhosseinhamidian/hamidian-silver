import { UnprocessableEntityException } from '@nestjs/common';
import type { CampaignPromotion } from '../../generated/prisma/client';
import type { QuotaConstraint } from '../campaigns/campaign-quota';
import type { BasketOfferPlanDto, OfferCouponStatus } from './dto/promotion.dto';
import {
  calculateV2PromotionDetails,
  type V2PromotionLine,
  type V2PromotionRule,
} from './promotion-engine-v2';
import type { V2PricingPolicy } from './promotion-v2-policy';

export const maxOfferCandidates = 10;
const workLimit = 50_000;
export const offerCombinationLimitMessage =
  'Try fewer products or remove the coupon to price this basket.';

export type BasketOfferLine = V2PromotionLine & { lineId: string; variantId: string };

export type BasketOffer = V2PromotionRule &
  Pick<CampaignPromotion, 'campaignId' | 'couponCode' | 'priority'> & {
    name: string;
    version: number;
    remainingToman: number;
    policy?: V2PricingPolicy;
    budgetRemainingToman: number | null;
    eligible: ReadonlyMap<string, QuotaConstraint>;
  };

type LineAllocation = {
  lineId: string;
  variantId: string;
  quantity: number;
  unitRegularToman: number;
  unitBaseToman: number | null;
  discountToman: number;
  quotaId: string | null;
};

type OfferAllocation = {
  campaignId: string;
  name: string;
  ruleVersion: number;
  priority: number;
  budgetRemainingToman: number | null;
  couponApplied: boolean;
  allowWalletCredit?: false;
  allowPurchaseReward?: false;
  eligibleSubtotalToman: number;
  merchandiseDiscountToman: number;
  shippingDiscountToman: number;
  items: LineAllocation[];
  shippingQualifiers?: Omit<LineAllocation, 'discountToman'>[];
};

type Choice = {
  quantities: number[];
  offers: OfferAllocation[];
  benefit: number;
  rank: number;
};

function offerAllocation(
  rule: BasketOffer,
  amounts: NonNullable<ReturnType<typeof calculateV2PromotionDetails>>,
  shippingLines?: readonly BasketOfferLine[],
) {
  return {
    campaignId: rule.campaignId,
    name: rule.name,
    ruleVersion: rule.version,
    priority: rule.priority,
    budgetRemainingToman: rule.budgetRemainingToman,
    couponApplied: rule.couponCode !== null,
    ...(rule.policy?.allowWalletCredit === false ? { allowWalletCredit: false as const } : {}),
    ...(rule.policy?.allowPurchaseReward === false ? { allowPurchaseReward: false as const } : {}),
    eligibleSubtotalToman: amounts.eligibleSubtotalToman,
    merchandiseDiscountToman: amounts.merchandiseDiscountToman,
    shippingDiscountToman: amounts.shippingDiscountToman,
    items: amounts.lines
      .map(({ line, discountToman }) => ({
        lineId: line.lineId!,
        variantId: line.variantId!,
        quantity: line.quantity,
        unitRegularToman: line.unitSalePriceToman,
        unitBaseToman: line.campaignBasePriceToman,
        discountToman,
        quotaId: rule.eligible.get(line.lineId!)?.quotaId ?? null,
      }))
      .sort((a, b) => a.lineId.localeCompare(b.lineId)),
    ...(shippingLines
      ? {
          shippingQualifiers: shippingLines.map((line) => ({
            lineId: line.lineId,
            variantId: line.variantId,
            quantity: line.quantity,
            unitRegularToman: line.unitSalePriceToman,
            unitBaseToman: line.campaignBasePriceToman,
            quotaId: rule.eligible.get(line.lineId)?.quotaId ?? null,
          })),
        }
      : {}),
  } satisfies OfferAllocation;
}

function feasibleQuantities(lines: readonly BasketOfferLine[], rule: BasketOffer) {
  const remaining = new Map<string, number>();
  return lines.map((line) => {
    const capacity = rule.eligible.get(line.lineId);
    if (!capacity) return 0;
    const quantity = Math.min(
      capacity.quantity,
      ...capacity.limits.map(({ key, limit }) => remaining.get(key) ?? limit),
    );
    for (const { key, limit } of capacity.limits)
      remaining.set(key, (remaining.get(key) ?? limit) - quantity);
    return quantity;
  });
}

function better(candidate: Choice, current?: Choice) {
  return (
    !current ||
    candidate.benefit > current.benefit ||
    (candidate.benefit === current.benefit && candidate.rank > current.rank)
  );
}

export function chooseOfferCombination(
  candidates: readonly BasketOffer[],
  basket: readonly BasketOfferLine[],
  shippingToman: number,
  coupon: string | null,
) {
  if (candidates.length > maxOfferCandidates)
    throw new UnprocessableEntityException(offerCombinationLimitMessage);
  const lines = [...basket].sort((a, b) => a.lineId.localeCompare(b.lineId));
  const ranked = candidates
    .filter(({ couponCode }) => couponCode === null || couponCode === coupon)
    .sort((a, b) => b.priority - a.priority || a.campaignId.localeCompare(b.campaignId));
  const merchandise = ranked.filter(({ kind }) => kind !== 'FREE_SHIPPING');
  const ordinary: Choice = { quantities: lines.map(() => 0), offers: [], benefit: 0, rank: 0 };
  let choices = new Map([[ordinary.quantities.join(','), ordinary]]);
  const shipping: { offer: OfferAllocation; rank: number; combines: boolean }[] = [];
  const quotaLimitedLines = new Set<string>();
  let eligibleCoupon = false;
  let work = 0;
  const visit = () => {
    if (++work > workLimit) throw new UnprocessableEntityException(offerCombinationLimitMessage);
  };

  for (const [rankIndex, rule] of ranked.entries()) {
    const rank = 1 << (ranked.length - rankIndex - 1);
    const indices = lines.flatMap(({ lineId }, index) =>
      rule.eligible.has(lineId) ? [index] : [],
    );
    if (!indices.length || rule.remainingToman <= 0) continue;
    if (rule.kind === 'FREE_SHIPPING') {
      const byPrice = indices
        .map((index) => lines[index])
        .sort(
          (a, b) => b.unitSalePriceToman - a.unitSalePriceToman || a.lineId.localeCompare(b.lineId),
        );
      const quantities = feasibleQuantities(byPrice, rule);
      const eligible = byPrice.flatMap((line, index) =>
        quantities[index] ? [{ ...line, quantity: quantities[index] }] : [],
      );
      const amounts = calculateV2PromotionDetails(
        rule,
        eligible,
        shippingToman,
        rule.remainingToman,
        rule.policy,
      );
      if (amounts) {
        eligibleCoupon ||= rule.couponCode !== null;
        shipping.push({
          offer: offerAllocation(rule, amounts, eligible),
          rank,
          combines: rule.policy?.combineWithMerchandise === true,
        });
      }
      continue;
    }

    // Detect depleted independent and shared buckets even when the affected units fall back to ordinary price.
    const maximum = feasibleQuantities(lines, rule);
    const demand = new Map<string, number>();
    for (const index of indices) {
      for (const { key } of rule.eligible.get(lines[index].lineId)!.limits)
        demand.set(key, (demand.get(key) ?? 0) + lines[index].quantity);
    }
    for (const index of indices) {
      const { lineId, quantity } = lines[index];
      const capacity = rule.eligible.get(lineId)!;
      if (
        capacity.quantity < quantity ||
        capacity.limits.some(({ key, limit }) => demand.get(key)! > limit)
      )
        quotaLimitedLines.add(lineId);
    }
    const next = new Map(choices);
    const quantities = lines.map(() => 0);
    const evaluate = () => {
      const selected = indices.flatMap((i) =>
        quantities[i] ? [{ ...lines[i], quantity: quantities[i] }] : [],
      );
      const amounts = calculateV2PromotionDetails(
        rule,
        selected,
        0,
        rule.remainingToman,
        rule.policy,
      );
      if (!amounts) return false;
      const allocation = offerAllocation(rule, amounts);
      // The calculator can discard units that do not complete a bundle. Count only the units it priced.
      const assigned = new Map(allocation.items.map((item) => [item.lineId, item.quantity]));
      eligibleCoupon ||= rule.couponCode !== null;
      for (const choice of choices.values()) {
        visit();
        const total = choice.quantities.map(
          (quantity, i) => quantity + (assigned.get(lines[i].lineId) ?? 0),
        );
        if (total.some((quantity, i) => quantity > lines[i].quantity)) continue;
        const key = total.join(',');
        const candidate = {
          quantities: total,
          offers: [...choice.offers, allocation],
          benefit: choice.benefit + allocation.merchandiseDiscountToman,
          rank: choice.rank + rank,
        };
        if (better(candidate, next.get(key))) next.set(key, candidate);
      }
      return true;
    };
    const disjoint = merchandise.every(
      (other) =>
        other === rule || indices.every((index) => !other.eligible.has(lines[index].lineId)),
    );
    const full = indices.every((index) => maximum[index] === lines[index].quantity);
    if (disjoint && full && (rule.kind === 'PERCENT' || rule.kind === 'FIXED_PRICE')) {
      indices.forEach((index) => {
        quantities[index] = maximum[index];
      });
      // A fixed-price offer with an exceeded cap can still qualify for a subset at the exact promised price.
      if (evaluate() || rule.kind === 'PERCENT') {
        choices = next;
        continue;
      }
    }
    const remaining = new Map<string, number>();
    const enumerate = (position: number) => {
      visit();
      if (position === indices.length) {
        evaluate();
        return;
      }
      const index = indices[position];
      const { quantity, limits } = rule.eligible.get(lines[index].lineId)!;
      const unused = limits.map(({ key, limit }) => remaining.get(key) ?? limit);
      const maximumQuantity = Math.min(quantity, ...unused);
      for (let count = maximumQuantity; count >= 0; count--) {
        quantities[index] = count;
        limits.forEach(({ key }, i) => remaining.set(key, unused[i] - count));
        enumerate(position + 1);
      }
      limits.forEach(({ key }, i) => remaining.set(key, unused[i]));
    };
    enumerate(0);
    choices = next;
  }

  let best = ordinary;
  for (const choice of choices.values()) {
    if (better(choice, best)) best = choice;
    for (const { offer, rank, combines } of shipping) {
      if (choice.offers.length && !combines) continue;
      const combined = {
        ...choice,
        offers: [...choice.offers, offer],
        benefit: choice.benefit + offer.shippingDiscountToman,
        rank: choice.rank + rank,
      };
      if (better(combined, best)) best = combined;
    }
  }
  const ordinaryItems = lines.flatMap((line, index) => {
    const quantity = line.quantity - best.quantities[index];
    return quantity
      ? [
          {
            lineId: line.lineId,
            variantId: line.variantId,
            quantity,
            unitRegularToman: line.unitSalePriceToman,
            quotaLimited: quotaLimitedLines.has(line.lineId),
          },
        ]
      : [];
  });
  const quotaLimited = ordinaryItems.some((item) => item.quotaLimited);
  const couponStatus: OfferCouponStatus = !coupon
    ? 'NONE'
    : best.offers.some((offer) => offer.couponApplied)
      ? 'APPLIED'
      : eligibleCoupon
        ? 'BETTER_OFFER'
        : 'UNAVAILABLE';
  return {
    offers: best.offers,
    ordinaryItems,
    quotaLimited,
    couponStatus,
    merchandiseDiscountToman: best.offers.reduce(
      (sum, offer) => sum + offer.merchandiseDiscountToman,
      0,
    ),
    shippingDiscountToman: best.offers.reduce((sum, offer) => sum + offer.shippingDiscountToman, 0),
  } satisfies BasketOfferPlanDto;
}
