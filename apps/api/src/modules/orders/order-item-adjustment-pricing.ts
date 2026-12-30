import { ConflictException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Order, OrderItem, OrderPriceQuote } from '../../generated/prisma/client';
import type { PurchaseRewardBasis } from '../wallet/purchase-reward-basis';
import { isSocialOrderChannel } from './order-channel';

type Quote = {
  rule?: {
    kind: string;
    minSubtotalToman: number;
    maxDiscountToman: number;
    maxDiscountBps: number;
    eligibleProductIds: string[];
    coupon?: boolean;
  } | null;
  offerPlan?: {
    offers: {
      items: { orderItemId?: string }[];
      shippingQualifiers?: { orderItemId?: string }[];
    }[];
  };
  items?: PurchaseRewardBasis['items'];
};

function needsReview(): never {
  throw new ConflictException(
    'اثر تغییر قلم بر تخفیف، سهمیه، اعتبار یا مالیات از دادهٔ ثبت‌شده قابل تعیین نیست. بررسی مالی لازم است.',
  );
}

function lineKey(line: { variantId: string | null; platingType?: string | null }) {
  return `${line.variantId}/${line.platingType ?? ''}`;
}

type AdjustmentLine = Pick<
  OrderItem,
  | 'id'
  | 'variantId'
  | 'quantity'
  | 'platingType'
  | 'unitSalePriceToman'
  | 'unitPlatingPriceToman'
  | 'lineTotalToman'
  | 'walletAppliedToman'
  | 'campaignIdSnapshot'
>;
type AdjustmentOrder = Pick<
  Order,
  | 'status'
  | 'channel'
  | 'taxTotalToman'
  | 'referralCheckoutAttributionId'
  | 'referralDiscountToman'
  | 'discountTotalToman'
  | 'walletAppliedToman'
  | 'campaignQuotaRestricted'
  | 'purchaseRewardBasis'
  | 'grandTotalToman'
  | 'merchandiseTotalToman'
  | 'platingTotalToman'
> & {
  items: AdjustmentLine[];
  priceQuote: Pick<OrderPriceQuote, 'snapshot' | 'shippingDiscountToman'> | null;
};

export function priceOrderItemAdjustment(
  order: AdjustmentOrder,
  old: AdjustmentLine,
  replacement:
    | (PurchaseRewardBasis['items'][number] & { lineTotalToman: number })
    | { lineTotalToman: number }
    | null,
) {
  if (order.taxTotalToman || order.referralCheckoutAttributionId || order.referralDiscountToman) {
    needsReview();
  }

  const quote = order.priceQuote?.snapshot as Quote | null;
  const hasOrderLevelSocialDiscount = isSocialOrderChannel(order.channel) && !order.priceQuote;
  const benefits = Boolean(
    (order.discountTotalToman && !hasOrderLevelSocialDiscount) ||
    order.campaignQuotaRestricted ||
    order.walletAppliedToman ||
    order.priceQuote?.shippingDiscountToman ||
    old.campaignIdSnapshot,
  );
  if (benefits && (!quote || order.status === 'CANCELLED')) needsReview();

  if (order.campaignQuotaRestricted) {
    // V2 identifies every unit or shipping qualifier committed to an offer by order item ID.
    // Older quotes cannot prove the effect of replacing quota-funded units.
    if (
      !quote?.offerPlan?.offers?.length ||
      quote.offerPlan.offers.some((offer) =>
        [...offer.items, ...(offer.shippingQualifiers ?? [])].some(
          (line) => !line.orderItemId || line.orderItemId === old.id,
        ),
      )
    )
      needsReview();
  } else if (
    order.priceQuote?.shippingDiscountToman ||
    (order.discountTotalToman > 0 && !hasOrderLevelSocialDiscount && !quote?.rule) ||
    (quote?.rule && quote.rule.kind !== 'PERCENT')
  ) {
    needsReview();
  }

  const basis =
    (order.purchaseRewardBasis as PurchaseRewardBasis | null) ??
    (quote?.items
      ? {
          items: quote.items,
          couponApplied: quote.rule?.coupon ?? false,
          shippingDiscountToman: order.priceQuote?.shippingDiscountToman ?? 0,
        }
      : null);
  const recorded = new Map(basis?.items.map((line) => [lineKey(line), line]));
  if (benefits) {
    const catalog = order.items.filter(({ variantId }) => variantId);
    if (
      !basis ||
      recorded.size !== basis.items.length ||
      catalog.length !== recorded.size ||
      catalog.some((line) => !recorded.has(lineKey(line))) ||
      basis.items.some((line) => !isNonNegativeTomanInt(line.directDiscountToman)) ||
      basis.items.reduce((sum, line) => sum + line.directDiscountToman, 0) !==
        order.discountTotalToman ||
      order.items.reduce((sum, line) => sum + line.walletAppliedToman, 0) !==
        order.walletAppliedToman
    ) {
      needsReview();
    }
  }

  const removedDiscountToman = recorded.get(lineKey(old))?.directDiscountToman ?? 0;
  if (order.campaignQuotaRestricted && removedDiscountToman) needsReview();
  const discountTotalToman = order.discountTotalToman - removedDiscountToman;
  const rule = quote?.rule;
  if (!order.campaignQuotaRestricted && rule && discountTotalToman > 0) {
    if (
      !Array.isArray(rule.eligibleProductIds) ||
      ![rule.minSubtotalToman, rule.maxDiscountToman, rule.maxDiscountBps].every(
        isNonNegativeTomanInt,
      )
    ) {
      needsReview();
    }
    const eligible = new Set(rule.eligibleProductIds);
    const subtotal = order.items.reduce((sum, line) => {
      const evidence = recorded.get(lineKey(line));
      return line.id !== old.id && evidence && eligible.has(evidence.productId)
        ? sum + line.quantity * line.unitSalePriceToman
        : sum;
    }, 0);
    if (
      subtotal < rule.minSubtotalToman ||
      discountTotalToman >
        Math.min(rule.maxDiscountToman, Math.floor((subtotal * rule.maxDiscountBps) / 10_000))
    ) {
      needsReview();
    }
  }
  if (removedDiscountToman + old.walletAppliedToman > old.lineTotalToman) needsReview();

  const remaining = basis?.items.filter((line) => lineKey(line) !== lineKey(old)) ?? [];
  if (replacement && 'variantId' in replacement) {
    if (basis && remaining.some((line) => lineKey(line) === lineKey(replacement))) {
      needsReview();
    }
    const { lineTotalToman: _, ...rewardLine } = replacement;
    remaining.push(rewardLine);
  }

  const grandTotalToman =
    order.grandTotalToman -
    old.lineTotalToman +
    removedDiscountToman +
    old.walletAppliedToman +
    (replacement?.lineTotalToman ?? 0);
  return {
    grandTotalToman,
    merchandiseTotalToman:
      order.merchandiseTotalToman -
      old.quantity * old.unitSalePriceToman +
      (replacement?.lineTotalToman ?? 0),
    platingTotalToman: order.platingTotalToman - old.quantity * old.unitPlatingPriceToman,
    discountTotalToman,
    walletAppliedToman: order.walletAppliedToman - old.walletAppliedToman,
    basis: basis ? { ...basis, items: remaining } : null,
    removedDiscountToman,
  };
}
