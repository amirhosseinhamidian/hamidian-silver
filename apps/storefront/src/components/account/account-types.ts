import type { components } from '@hamidian/contracts';

import type { PublicCatalogMedia } from '@/lib/catalog/public-catalog';

export type CustomerProfile = Readonly<{
  id: string;
  phone: string;
  firstName: string | null;
  lastName: string | null;
  phoneVerifiedAt: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type CustomerAddress = Readonly<{
  id: string;
  title: string;
  recipientName: string;
  phone: string;
  province: string;
  city: string;
  addressLine: string;
  postalCode: string;
  isDefault: boolean;
  createdAt: string;
  updatedAt: string;
}>;

export type CustomerOrderItem = Readonly<{
  id: string;
  variantId: string | null;
  source?: components['schemas']['CustomerOrderItemDto']['source'];
  quantity: number;
  productNameSnapshot: string;
  campaignIdSnapshot?: string | null;
  campaignNameSnapshot?: string | null;
  productSlug: string;
  primaryMedia: PublicCatalogMedia | null;
  fallbackSrc: string | null;
  variantNameSnapshot: string | null;
  skuSnapshot: string;
  sizeLabelSnapshot: string | null;
  platingType: string | null;
  platingWeightGrams: string | null;
  platingRateToman: number | null;
  platingLeadTimeDays: number | null;
  unitWeightGrams: string | null;
  unitSalePriceToman: number;
  unitPlatingPriceToman: number;
  lineTotalToman: number;
  returnableQuantity: number;
  createdAt: string;
}>;

export type CustomerPaymentMethod = 'CARD_TO_CARD' | 'PAYMENT_GATEWAY';

export type CustomerOrderPayment = Readonly<{
  status: string;
  latestAttemptFailed?: boolean;
  method: CustomerPaymentMethod | null;
  receiptAvailable: boolean;
  receiptOriginalName: string | null;
  receiptUploadedAt: string | null;
  rejectionReason: string | null;
}>;

export type CustomerOrder = Readonly<{
  manualBalanceRequired?: boolean;
  channel?: components['schemas']['CustomerOrderSummaryDto']['channel'];
  id: string;
  orderNumber: string;
  status: string;
  merchandiseTotalToman: number;
  platingTotalToman: number;
  discountTotalToman: number;
  referralDiscountToman?: number;
  walletAppliedToman?: number;
  shippingTotalToman: number;
  taxTotalToman: number;
  grandTotalToman: number;
  returnAuthorized: boolean;
  trackingCode: string | null;
  shippingMethodName: string | null;
  shippingTrackingUrl: string | null;
  shippingCarrierLogoUrl: string | null;
  shippingPayOnDelivery?: boolean;
  shippingDeliveryType?: 'POST' | 'COURIER';
  reservationExpiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  deliveredAt: string | null;
  createdAt: string;
  updatedAt: string;
  payment: CustomerOrderPayment | null;
  items: CustomerOrderItem[];
}>;

export type CustomerOrderStatusHistory = Readonly<{
  fromStatus: string | null;
  toStatus: string;
  createdAt: string;
}>;

export type CustomerOrderShippingAddress = Readonly<{
  recipientName: string;
  phone: string;
  province: string;
  city: string;
  addressLine: string;
  postalCode: string;
}>;

export type CustomerOrderDetail = CustomerOrder &
  Readonly<{
    customerNote: string | null;
    shippingAddress: CustomerOrderShippingAddress;
    statusHistory: CustomerOrderStatusHistory[];
    cancellationReason: string | null;
    purchaseReward?: components['schemas']['CustomerPurchaseRewardDto'];
    confirmedRefunds?: readonly components['schemas']['CustomerOrderConfirmedRefundDto'][];
  }>;

export type CustomerOrderReturnItem = Readonly<{
  id: string;
  orderItemId: string;
  quantity: number;
  disposition: string | null;
  createdAt: string;
  updatedAt: string;
}>;

export type CustomerOrderReturn = Readonly<{
  id: string;
  orderId: string;
  status: string;
  reason: string | null;
  receivedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: CustomerOrderReturnItem[];
}>;

export type CustomerOrderList = Readonly<{
  items: CustomerOrder[];
  total: number;
}>;

const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

export function toPersianDigits(value: string | number): string {
  return String(value).replace(/\d/g, (digit) => PERSIAN_DIGITS[Number(digit)] ?? digit);
}

export async function readResponseError(response: Response): Promise<string> {
  try {
    const payload = (await response.json()) as {
      message?: string | string[];
      error?: { message?: string | string[] };
    };
    const message = payload.error?.message ?? payload.message;
    if (Array.isArray(message)) return message.join('، ');
    if (typeof message === 'string' && message) return message;
  } catch {
    // Fall through to the user-facing fallback.
  }

  return 'امکان انجام درخواست وجود ندارد. دوباره تلاش کنید.';
}
