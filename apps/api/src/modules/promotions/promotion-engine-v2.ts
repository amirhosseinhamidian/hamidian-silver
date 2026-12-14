import type { Campaign, CampaignPromotion } from '../../generated/prisma/client';
import { hasValidCampaignBase } from '../pricing/campaign-base-price';
import {
  isPromotionTarget,
  matchesPromotionAudience,
  type PromotionLine,
} from './promotion-engine';

export type V2PromotionLine = PromotionLine & { campaignBasePriceToman: number | null };

type Rule = Pick<
  CampaignPromotion,
  'kind' | 'value' | 'minSubtotalToman' | 'maxDiscountToman' | 'maxDiscountBps' | 'bundleProductIds'
>;

export type V2PromotionCandidate = Rule &
  Pick<CampaignPromotion, 'campaignId' | 'couponCode' | 'priority'> & {
    campaign: Pick<Campaign, 'allProducts' | 'productIds' | 'categoryIds' | 'audience'>;
    remainingToman: number;
  };

type BasedLine = V2PromotionLine & { campaignBasePriceToman: number };

function ordinarySubtotal(lines: readonly V2PromotionLine[]) {
  return lines.reduce((sum, line) => sum + line.unitSalePriceToman * line.quantity, 0);
}

function lineKey(line: V2PromotionLine) {
  return `${line.productId}/${line.variantId ?? ''}`;
}

function allocateFixedDiscount(lines: readonly BasedLine[], discount: number) {
  const weights = lines.map((line) => BigInt(line.campaignBasePriceToman) * BigInt(line.quantity));
  const total = weights.reduce((sum, weight) => sum + weight, 0n);
  if (total === 0n) return 0;
  const amount = BigInt(discount) < total ? BigInt(discount) : total;
  const shares = lines
    .map((line, index) => {
      const weighted = amount * weights[index];
      return {
        line,
        base: Number(weights[index]),
        share: Number(weighted / total),
        remainder: weighted % total,
      };
    })
    .sort((left, right) =>
      left.remainder === right.remainder
        ? lineKey(left.line).localeCompare(lineKey(right.line))
        : left.remainder > right.remainder
          ? -1
          : 1,
    );
  let remainder = Number(amount) - shares.reduce((sum, part) => sum + part.share, 0);
  return shares.reduce((sum, { line, base, share }) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return sum + Math.max(0, line.unitSalePriceToman * line.quantity - (base - share - extra));
  }, 0);
}

function bundleLines(lines: BasedLine[], requiredProducts: readonly string[]) {
  if (requiredProducts.length < 2) return { count: 0, lines: [] };
  const groups = requiredProducts.map((id) => lines.filter(({ productId }) => productId === id));
  const count = Math.min(
    ...groups.map((group) => group.reduce((sum, line) => sum + line.quantity, 0)),
  );
  if (count === 0) return { count, lines: [] };
  return {
    count,
    lines: groups.flatMap((group) => {
      let remaining = count;
      return group
        .sort(
          (a, b) =>
            a.unitSalePriceToman - b.unitSalePriceToman || lineKey(a).localeCompare(lineKey(b)),
        )
        .flatMap((line) => {
          const quantity = Math.min(remaining, line.quantity);
          remaining -= quantity;
          return quantity ? [{ ...line, quantity }] : [];
        });
    }),
  };
}

export function calculateV2Promotion(
  rule: Rule,
  eligible: readonly V2PromotionLine[],
  shippingToman: number,
  remainingToman: number,
) {
  const subtotal = ordinarySubtotal(eligible);
  if (!eligible.length || subtotal < rule.minSubtotalToman) return null;
  const capFor = (ordinary: number) =>
    Math.min(
      rule.maxDiscountToman,
      remainingToman,
      Math.floor((ordinary * Math.min(rule.maxDiscountBps, 5_000)) / 10_000),
    );
  if (rule.kind === 'FREE_SHIPPING') {
    return shippingToman > 0 && shippingToman <= capFor(subtotal)
      ? {
          eligibleSubtotalToman: subtotal,
          merchandiseDiscountToman: 0,
          shippingDiscountToman: shippingToman,
        }
      : null;
  }

  let benefit: number;
  let affectedSubtotal = subtotal;
  if (rule.kind === 'FIXED_PRICE') {
    if (rule.value < 1) return null;
    benefit = eligible.reduce(
      (sum, { unitSalePriceToman, quantity }) =>
        sum + Math.max(0, unitSalePriceToman - rule.value) * quantity,
      0,
    );
    if (benefit > capFor(subtotal)) return null;
  } else {
    const based = eligible.filter((line): line is BasedLine =>
      hasValidCampaignBase(line.unitSalePriceToman, line.campaignBasePriceToman),
    );
    affectedSubtotal = ordinarySubtotal(based);
    if (affectedSubtotal < rule.minSubtotalToman) return null;
    if (rule.kind === 'PERCENT') {
      benefit = based.reduce((sum, { campaignBasePriceToman, unitSalePriceToman, quantity }) => {
        const offer =
          campaignBasePriceToman - Math.floor((campaignBasePriceToman * rule.value) / 10_000);
        return sum + Math.max(0, unitSalePriceToman - offer) * quantity;
      }, 0);
    } else if (rule.kind === 'BUNDLE') {
      const bundle = bundleLines(based, rule.bundleProductIds);
      affectedSubtotal = ordinarySubtotal(bundle.lines);
      benefit = allocateFixedDiscount(bundle.lines, rule.value * bundle.count);
    } else {
      benefit = allocateFixedDiscount(based, rule.value);
    }
  }
  const merchandiseDiscountToman = Math.min(benefit, capFor(affectedSubtotal));
  return merchandiseDiscountToman > 0
    ? {
        eligibleSubtotalToman: affectedSubtotal,
        merchandiseDiscountToman,
        shippingDiscountToman: 0,
      }
    : null;
}

export function chooseV2Promotion(
  candidates: readonly V2PromotionCandidate[],
  lines: readonly V2PromotionLine[],
  context: { shippingToman: number; hasPaidOrder: boolean; coupon: string | null },
) {
  const offers = candidates.flatMap((rule) => {
    if (rule.couponCode !== null && rule.couponCode !== context.coupon) return [];
    if (!matchesPromotionAudience(rule.campaign.audience, context.hasPaidOrder)) return [];
    const amounts = calculateV2Promotion(
      rule,
      lines.filter((line) => isPromotionTarget(rule.campaign, line)),
      context.shippingToman,
      rule.remainingToman,
    );
    return amounts ? [{ ...amounts, campaignId: rule.campaignId, priority: rule.priority }] : [];
  });
  const benefit = ({ merchandiseDiscountToman, shippingDiscountToman }: (typeof offers)[number]) =>
    merchandiseDiscountToman + shippingDiscountToman;
  return (
    offers.sort(
      (a, b) =>
        benefit(b) - benefit(a) ||
        b.priority - a.priority ||
        a.campaignId.localeCompare(b.campaignId),
    )[0] ?? null
  );
}
