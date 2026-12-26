import type { Prisma } from '../../generated/prisma/client';
import { OrderStatus } from '../../generated/prisma/enums';
import { verifiedCashAttempts } from '../finance/order-refund-queue';
import type { OrderInvoice } from './order-invoice';

export const ORDER_INVOICE_SELECT = {
  orderNumber: true,
  socialCustomerName: true,
  status: true,
  createdAt: true,
  grandTotalToman: true,
  discountTotalToman: true,
  shippingTotalToman: true,
  shippingPricingModeSnapshot: true,
  taxTotalToman: true,
  walletAppliedToman: true,
  manualBalanceRequired: true,
  user: { select: { phone: true, firstName: true, lastName: true } },
  shippingAddress: { select: { recipientName: true } },
  items: {
    where: { removedAt: null },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    select: {
      productNameSnapshot: true,
      variantNameSnapshot: true,
      sizeLabelSnapshot: true,
      quantity: true,
      unitWeightGrams: true,
      lineTotalToman: true,
      dedicatedStockRevision: true,
      dedicatedAllocations: {
        where: { state: { in: ['RESERVED', 'SOLD'] } },
        select: {
          revision: true,
          quantity: true,
          weightGrams: true,
          lot: { select: { purityPermille: true } },
        },
      },
    },
  },
  payment: {
    select: {
      amountToman: true,
      paidAt: true,
      verifiedReceivedToman: true,
      refundedAmountToman: true,
      refundAllocatedToman: true,
      attempts: {
        where: verifiedCashAttempts,
        orderBy: [{ verifiedAt: 'desc' }, { id: 'desc' }],
        select: { amountToman: true, provider: true },
      },
    },
  },
} satisfies Prisma.OrderSelect;

type InvoiceRecord = Prisma.OrderGetPayload<{ select: typeof ORDER_INVOICE_SELECT }>;

export function toOrderInvoice(order: InvoiceRecord): OrderInvoice {
  const { payment } = order;
  const receivedToman =
    payment?.verifiedReceivedToman ??
    (payment?.paidAt
      ? payment.amountToman
      : (payment?.attempts.reduce((sum, attempt) => sum + attempt.amountToman, 0) ?? 0));
  const allocatedRefundToman = order.manualBalanceRequired
    ? (payment?.refundAllocatedToman ?? 0)
    : 0;
  const inactive = order.status === OrderStatus.CANCELLED || order.status === OrderStatus.EXPIRED;
  const customerName = [order.user.firstName, order.user.lastName].filter(Boolean).join(' ');
  const cardToCard = payment?.attempts[0]?.provider.toLowerCase() === 'card_to_card';
  return {
    orderNumber: order.orderNumber,
    customerName:
      order.socialCustomerName || customerName || order.shippingAddress?.recipientName || '',
    phone: order.user.phone,
    createdAt: order.createdAt,
    status: order.status,
    items: order.items.map((item) => {
      const currentAllocations = item.dedicatedAllocations.filter(
        (allocation) => allocation.revision === item.dedicatedStockRevision,
      );
      const hasMeasuredWeight =
        currentAllocations.reduce((quantity, allocation) => quantity + allocation.quantity, 0) ===
        item.quantity;
      const purities = new Set(
        currentAllocations.map((allocation) => allocation.lot.purityPermille),
      );
      const purityPermille =
        hasMeasuredWeight && purities.size === 1 ? ([...purities][0] ?? null) : null;
      const weightGrams = hasMeasuredWeight
        ? currentAllocations.reduce(
            (grams, allocation) => grams + allocation.weightGrams.toNumber(),
            0,
          )
        : item.unitWeightGrams === null
          ? null
          : item.unitWeightGrams.toNumber() * item.quantity;
      return {
        description: [item.productNameSnapshot, item.variantNameSnapshot, item.sizeLabelSnapshot]
          .filter(Boolean)
          .join('، '),
        quantity: item.quantity,
        purityPermille,
        weightGrams,
        totalToman: item.lineTotalToman,
      };
    }),
    totalToman: order.grandTotalToman,
    shippingToman: order.shippingTotalToman,
    payOnDelivery: order.shippingPricingModeSnapshot === 'COLLECT',
    taxToman: order.taxTotalToman,
    discountToman: order.discountTotalToman,
    walletToman: order.walletAppliedToman,
    receivedToman,
    refundedToman: payment?.refundedAmountToman ?? 0,
    balanceToman: inactive
      ? 0
      : Math.max(0, order.grandTotalToman - receivedToman + allocatedRefundToman),
    paymentMethod: payment?.attempts.length ? (cardToCard ? 'کارت‌به‌کارت' : 'درگاه') : '—',
  };
}
