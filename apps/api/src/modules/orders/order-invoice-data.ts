import { Prisma } from '../../generated/prisma/client';
import { OrderStatus } from '../../generated/prisma/enums';
import { validSilverFineness } from '../catalog/catalog-silver-fineness';
import { verifiedCashAttempts } from '../finance/order-refund-queue';
import { isPaymentGatewayCode } from '../payments/payment-gateway.constants';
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
      stockSource: true,
      silverFinenessCaptured: true,
      silverFinenessPermilleSnapshot: true,
      dedicatedStockRevision: true,
      variant: {
        select: {
          id: true,
          productId: true,
          inventoryMode: true,
          bundleComponents: { select: { componentVariantId: true, quantity: true } },
        },
      },
      dedicatedAllocations: {
        where: { state: { in: ['RESERVED', 'SOLD'] } },
        select: {
          revision: true,
          quantity: true,
          weightGrams: true,
          lot: { select: { purityPermille: true, inventory: { select: { variantId: true } } } },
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

type InvoiceItem = InvoiceRecord['items'][number];

function currentDedicatedAllocations(item: InvoiceItem) {
  return item.dedicatedAllocations.filter(
    ({ revision }) => revision === item.dedicatedStockRevision,
  );
}

export function legacyInvoiceProductId(item: InvoiceItem): string | undefined {
  if (
    !item.silverFinenessCaptured &&
    item.stockSource !== 'DEDICATED' &&
    currentDedicatedAllocations(item).length === 0
  )
    return item.variant?.productId;
}

type InvoiceMeasurement = Pick<
  OrderInvoice['items'][number],
  'weightGrams' | 'purityPermille' | 'mixedFineness' | 'equivalentWeight925'
>;

const unknownMeasurement: InvoiceMeasurement = {
  weightGrams: null,
  purityPermille: null,
  mixedFineness: false,
  equivalentWeight925: null,
};

function measureDedicatedItem(
  item: InvoiceItem,
  allocations: InvoiceItem['dedicatedAllocations'],
): InvoiceMeasurement {
  const { variant } = item;
  if (!variant || !allocations.length) return unknownMeasurement;
  const components =
    variant.inventoryMode === 'COMPONENTS'
      ? variant.bundleComponents
      : [{ componentVariantId: variant.id, quantity: 1 }];
  const expected = new Map(
    components.map(({ componentVariantId, quantity }) => [
      componentVariantId,
      item.quantity * quantity,
    ]),
  );
  for (const { lot, quantity } of allocations) {
    const variantId = lot.inventory.variantId;
    const remaining = expected.get(variantId);
    if (
      remaining === undefined ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0 ||
      remaining < quantity
    )
      return unknownMeasurement;
    expected.set(variantId, remaining - quantity);
  }
  if ([...expected.values()].some((remaining) => remaining !== 0)) return unknownMeasurement;

  let totalWeight = new Prisma.Decimal(0);
  let weightedFineness = new Prisma.Decimal(0);
  let allWeightsValid = true;
  let allPuritiesValid = true;
  const purities = new Set<number>();
  for (const { weightGrams, lot } of allocations) {
    const weightValid = weightGrams.isFinite() && weightGrams.gt(0);
    const purity = lot.purityPermille;
    if (weightValid) totalWeight = totalWeight.plus(weightGrams);
    else allWeightsValid = false;
    if (validSilverFineness(purity)) {
      purities.add(purity);
      if (weightValid) weightedFineness = weightedFineness.plus(weightGrams.times(purity));
    } else allPuritiesValid = false;
  }
  return {
    weightGrams: allWeightsValid ? totalWeight.toNumber() : null,
    purityPermille: allPuritiesValid && purities.size === 1 ? [...purities][0] : null,
    mixedFineness: allWeightsValid && allPuritiesValid && purities.size > 1,
    equivalentWeight925:
      allWeightsValid && allPuritiesValid ? weightedFineness.div(925).toNumber() : null,
  };
}

function measureItem(
  item: InvoiceItem,
  legacyFineness: ReadonlyMap<string, number>,
): InvoiceMeasurement {
  const allocations = currentDedicatedAllocations(item);
  if (item.stockSource === 'DEDICATED' || allocations.length > 0) {
    return measureDedicatedItem(item, allocations);
  }
  const value = item.silverFinenessCaptured
    ? item.silverFinenessPermilleSnapshot
    : item.variant && legacyFineness.get(item.variant.productId);
  const purityPermille = validSilverFineness(value) ? value : null;
  const unitWeight = item.unitWeightGrams;
  const weight =
    unitWeight?.isFinite() && unitWeight.gt(0) ? unitWeight.times(item.quantity) : null;
  return {
    purityPermille,
    mixedFineness: false,
    weightGrams: weight?.toNumber() ?? null,
    equivalentWeight925:
      weight && purityPermille !== null ? weight.times(purityPermille).div(925).toNumber() : null,
  };
}

export function toOrderInvoice(
  order: InvoiceRecord,
  legacyFineness: ReadonlyMap<string, number>,
): OrderInvoice {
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
  const paymentMethods = new Set(
    payment?.attempts.map(({ provider }) => {
      const code = provider.trim().toLowerCase();
      if (code === 'card_to_card') return 'کارت‌به‌کارت';
      return isPaymentGatewayCode(code) ? 'پرداخت از طریق درگاه بانکی' : 'روش پرداخت نامشخص';
    }),
  );
  return {
    orderNumber: order.orderNumber,
    customerName:
      order.socialCustomerName || customerName || order.shippingAddress?.recipientName || '',
    phone: order.user.phone,
    createdAt: order.createdAt,
    status: order.status,
    items: order.items.map((item) => ({
      description: [item.productNameSnapshot, item.variantNameSnapshot, item.sizeLabelSnapshot]
        .filter(Boolean)
        .join('، '),
      quantity: item.quantity,
      ...measureItem(item, legacyFineness),
      totalToman: item.lineTotalToman,
    })),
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
    paymentMethods: [...paymentMethods],
  };
}
