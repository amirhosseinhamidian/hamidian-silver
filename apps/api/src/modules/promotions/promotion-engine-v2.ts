import type { CampaignPromotion } from '../../generated/prisma/client';
import { hasValidCampaignBase } from '../pricing/campaign-base-price';
import type { PromotionLine } from './promotion-engine';
import { resolveV2SpecialPrice, type V2PricingPolicy } from './promotion-v2-policy';

export type V2PromotionLine = PromotionLine & {
  lineId?: string;
  campaignBasePriceToman: number | null;
  activeVariantCount?: number;
};

export type V2PromotionRule = Pick<
  CampaignPromotion,
  'kind' | 'value' | 'minSubtotalToman' | 'maxDiscountToman' | 'maxDiscountBps' | 'bundleProductIds'
>;

type BasedLine = V2PromotionLine & { campaignBasePriceToman: number };

export function percentagePriceFromBase(baseToman: number, rateBps: number) {
  return baseToman - Math.floor((baseToman * rateBps) / 10_000);
}

function ordinarySubtotal(lines: readonly V2PromotionLine[]) {
  return lines.reduce((sum, line) => sum + line.unitSalePriceToman * line.quantity, 0);
}

function lineKey(line: V2PromotionLine) {
  return line.lineId ?? `${line.productId}/${line.variantId ?? ''}`;
}

function allocateFixedDiscount(lines: readonly BasedLine[], discount: number) {
  const weights = lines.map((line) => BigInt(line.campaignBasePriceToman) * BigInt(line.quantity));
  const total = weights.reduce((sum, weight) => sum + weight, 0n);
  if (total === 0n) return [];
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
  return shares.map(({ line, base, share }) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return {
      line,
      discountToman: Math.max(0, line.unitSalePriceToman * line.quantity - (base - share - extra)),
    };
  });
}

type LineBenefit = { line: V2PromotionLine; discountToman: number };

function capLineBenefits(amount: number, benefit: number, parts: readonly LineBenefit[]) {
  if (amount === benefit) return parts;
  const apportioned = parts.map(({ line, discountToman }) => {
    const weighted = BigInt(amount) * BigInt(discountToman);
    return {
      line,
      discountToman: Number(weighted / BigInt(benefit)),
      remainder: weighted % BigInt(benefit),
    };
  });
  apportioned.sort((a, b) =>
    a.remainder === b.remainder
      ? lineKey(a.line).localeCompare(lineKey(b.line))
      : a.remainder > b.remainder
        ? -1
        : 1,
  );
  let remainder = amount - apportioned.reduce((sum, part) => sum + part.discountToman, 0);
  return apportioned.map(({ line, discountToman }) => {
    const extra = remainder > 0 ? 1 : 0;
    remainder -= extra;
    return { line, discountToman: discountToman + extra };
  });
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
  rule: V2PromotionRule,
  eligible: readonly V2PromotionLine[],
  shippingToman: number,
  remainingToman: number,
  policy?: V2PricingPolicy,
) {
  const result = calculateV2PromotionDetails(rule, eligible, shippingToman, remainingToman, policy);
  if (!result) return null;
  const { eligibleSubtotalToman, merchandiseDiscountToman, shippingDiscountToman } = result;
  return { eligibleSubtotalToman, merchandiseDiscountToman, shippingDiscountToman };
}

export function calculateV2PromotionDetails(
  rule: V2PromotionRule,
  eligible: readonly V2PromotionLine[],
  shippingToman: number,
  remainingToman: number,
  policy?: V2PricingPolicy,
) {
  const subtotal = ordinarySubtotal(eligible);
  if (!eligible.length || subtotal < rule.minSubtotalToman) return null;
  const capFor = (ordinary: number) =>
    Math.min(
      policy?.limitOrderAmount === false ? Number.MAX_SAFE_INTEGER : rule.maxDiscountToman,
      remainingToman,
      Math.floor(
        (ordinary *
          (policy?.limitOrderPercent === false ? 5_000 : Math.min(rule.maxDiscountBps, 5_000))) /
          10_000,
      ),
    );
  if (rule.kind === 'FREE_SHIPPING') {
    return shippingToman > 0 && shippingToman <= capFor(subtotal)
      ? {
          eligibleSubtotalToman: subtotal,
          merchandiseDiscountToman: 0,
          shippingDiscountToman: shippingToman,
          lines: [] as readonly LineBenefit[],
        }
      : null;
  }

  let parts: readonly LineBenefit[];
  let affectedSubtotal = subtotal;
  if (rule.kind === 'FIXED_PRICE') {
    if (!policy) return null;
    const priced = eligible.flatMap((line) => {
      const { status, priceToman } = resolveV2SpecialPrice(policy, line);
      return status === 'VALID' && priceToman !== null ? [{ line, priceToman }] : [];
    });
    affectedSubtotal = ordinarySubtotal(priced.map(({ line }) => line));
    if (affectedSubtotal < rule.minSubtotalToman) return null;
    parts = priced.map(({ line, priceToman }) => ({
      line,
      discountToman: (line.unitSalePriceToman - priceToman) * line.quantity,
    }));
  } else {
    const based = eligible.filter((line): line is BasedLine =>
      hasValidCampaignBase(line.unitSalePriceToman, line.campaignBasePriceToman),
    );
    affectedSubtotal = ordinarySubtotal(based);
    if (affectedSubtotal < rule.minSubtotalToman) return null;
    if (rule.kind === 'PERCENT') {
      parts = based.map((line) => {
        const { campaignBasePriceToman, unitSalePriceToman, quantity } = line;
        const offer = percentagePriceFromBase(campaignBasePriceToman, rule.value);
        return { line, discountToman: Math.max(0, unitSalePriceToman - offer) * quantity };
      });
    } else if (rule.kind === 'BUNDLE') {
      const bundle = bundleLines(based, rule.bundleProductIds);
      affectedSubtotal = ordinarySubtotal(bundle.lines);
      parts = allocateFixedDiscount(bundle.lines, rule.value * bundle.count);
    } else {
      parts = allocateFixedDiscount(based, rule.value);
    }
  }
  const benefit = parts.reduce((sum, part) => sum + part.discountToman, 0);
  if (rule.kind === 'FIXED_PRICE' && benefit > capFor(affectedSubtotal)) return null;
  const merchandiseDiscountToman = Math.min(benefit, capFor(affectedSubtotal));
  return merchandiseDiscountToman > 0
    ? {
        eligibleSubtotalToman: affectedSubtotal,
        merchandiseDiscountToman,
        shippingDiscountToman: 0,
        lines: capLineBenefits(merchandiseDiscountToman, benefit, parts),
      }
    : null;
}
