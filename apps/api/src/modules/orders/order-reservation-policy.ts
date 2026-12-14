const MINUTE_MS = 60_000;

export const STANDARD_ORDER_RESERVATION_MS = 25 * MINUTE_MS;
export const FUNDED_ORDER_RESERVATION_MS = 15 * MINUTE_MS;
export const IRANDARGAH_RESERVATION_WINDOW_MS = 22 * MINUTE_MS;
export const MAX_STANDARD_ORDER_RESERVATION_MS = 50 * MINUTE_MS;

export function hasRestrictedOrderFunding(order: {
  campaignQuotaRestricted?: boolean;
  walletAppliedToman?: number | null;
  referralCheckoutAttributionId?: string | null;
}): boolean {
  return Boolean(
    order.campaignQuotaRestricted ||
    order.walletAppliedToman ||
    order.referralCheckoutAttributionId,
  );
}
