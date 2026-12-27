import { describe, expect, it } from 'vitest';

import {
  orderCardCustomer,
  orderItemCount,
  orderRequiresAttention,
  parseAdminOrders,
} from '@/lib/orders/orders-model';

const payload = [
  {
    id: 'order-1',
    orderNumber: 'HS-1234',
    customerNote: 'لطفاً پیش از تحویل تماس بگیرید.',
    status: 'PAID',
    merchandiseTotalToman: 1_200_000,
    platingTotalToman: 100_000,
    discountTotalToman: 50_000,
    shippingTotalToman: 80_000,
    shippingCarrierIdSnapshot: '40000000-0000-4000-8000-000000000001',
    shippingCarrierNameSnapshot: 'پست پیشتاز',
    shippingPricingModeSnapshot: 'FIXED',
    shippingServiceAreaSnapshot: 'NATIONWIDE',
    taxTotalToman: 0,
    grandTotalToman: 1_330_000,
    reservationExpiresAt: '2026-09-07T12:15:00.000Z',
    paidAt: '2026-09-07T12:05:00.000Z',
    cancelledAt: null,
    deliveredAt: null,
    returnAuthorizedAt: '2026-09-07T15:00:00.000Z',
    returnAuthorizationReason: 'ارسال کالای اشتباه تأیید شد.',
    returnAuthorizedBy: {
      firstName: 'مدیر',
      lastName: 'فروش',
    },
    createdAt: '2026-09-07T12:00:00.000Z',
    updatedAt: '2026-09-07T12:05:00.000Z',
    user: {
      id: 'user-1',
      phone: '09121234567',
      firstName: 'علی',
      lastName: 'رضایی',
    },
    items: [
      {
        id: 'item-1',
        productNameSnapshot: 'انگشتر آذر',
        productSlug: 'angoshtar-azar',
        primaryMedia: {
          url: 'https://media.hamidian.shop/media/products/angoshtar-azar.webp',
          mimeType: 'image/webp',
          altText: 'انگشتر آذر',
          width: 1200,
          height: 1200,
        },
        variantNameSnapshot: 'سایز ۵۲',
        skuSnapshot: 'RING-52',
        sizeLabelSnapshot: '52',
        quantity: 2,
        unitSalePriceToman: 600_000,
        unitSupplierPriceToman: 400_000,
        supplierNameSnapshot: 'نقره‌سازی پارس',
        platingType: 'GOLD',
        unitPlatingPriceToman: 50_000,
        platingLeadTimeDays: 2,
        unitWeightGrams: '4.250',
        lineTotalToman: 1_300_000,
      },
    ],
    shippingAddress: {
      recipientName: 'علی رضایی',
      phone: '09121234567',
      province: 'تهران',
      city: 'تهران',
      addressLine: 'خیابان نمونه، پلاک ۱۲',
      postalCode: '1234567890',
    },
    payment: {
      id: 'payment-1',
      status: 'PAID',
      amountToman: 1_330_000,
      refundedAmountToman: 0,
      paidAt: '2026-09-07T12:05:00.000Z',
      updatedAt: '2026-09-07T12:05:00.000Z',
      attempts: [
        {
          id: 'attempt-1',
          provider: 'ZARINPAL',
          status: 'VERIFIED',
          amountToman: 1_330_000,
          providerReference: 'REF-123',
          failureCode: null,
          failureMessage: null,
          verifiedAt: '2026-09-07T12:05:00.000Z',
          createdAt: '2026-09-07T12:02:00.000Z',
        },
      ],
    },
    shipment: null,
    statusHistory: [
      {
        id: 'history-1',
        fromStatus: 'PENDING_PAYMENT',
        toStatus: 'PAID',
        reason: 'Payment verified',
        createdAt: '2026-09-07T12:05:00.000Z',
        actor: { firstName: 'مدیر', lastName: 'فروش' },
      },
    ],
  },
];

describe('admin orders model', () => {
  it('parses the complete operational order projection', () => {
    const orders = parseAdminOrders(payload);
    expect(orders).not.toBeNull();
    expect(orders?.[0]).toEqual(
      expect.objectContaining({
        orderNumber: 'HS-1234',
        customerNote: 'لطفاً پیش از تحویل تماس بگیرید.',
        customer: expect.objectContaining({ name: 'علی رضایی' }),
        address: expect.objectContaining({ postalCode: '1234567890' }),
        payment: expect.objectContaining({ status: 'PAID' }),
        shippingSelection: {
          carrierId: '40000000-0000-4000-8000-000000000001',
          carrierName: 'پست پیشتاز',
          pricingMode: 'FIXED',
          serviceArea: 'NATIONWIDE',
          deliveryType: 'POST',
        },
        returnAuthorization: {
          authorizedAt: '2026-09-07T15:00:00.000Z',
          reason: 'ارسال کالای اشتباه تأیید شد.',
          actor: 'مدیر فروش',
        },
      }),
    );
    expect(orders?.[0]?.items[0]).toEqual(
      expect.objectContaining({
        productSlug: 'angoshtar-azar',
        primaryMedia: {
          url: 'https://media.hamidian.shop/media/products/angoshtar-azar.webp',
          altText: 'انگشتر آذر',
          width: 1200,
          height: 1200,
        },
        unitWeightGrams: 4.25,
        supplierName: 'نقره‌سازی پارس',
      }),
    );
    expect(orders?.[0] && orderItemCount(orders[0])).toBe(2);
    expect(orders?.[0] && orderRequiresAttention(orders[0])).toBe(false);
  });

  it('flags payment reconciliation and shipment failure', () => {
    const order = parseAdminOrders(payload)?.[0];
    expect(
      order &&
        orderRequiresAttention({
          ...order,
          payment: order.payment && { ...order.payment, status: 'RECONCILIATION_REQUIRED' },
        }),
    ).toBe(true);
  });

  it('treats a submitted card-to-card receipt as an expected review state', () => {
    const order = parseAdminOrders(payload)?.[0];
    expect(
      order &&
        orderRequiresAttention({
          ...order,
          status: 'PENDING_PAYMENT',
          payment: order.payment && {
            ...order.payment,
            status: 'AWAITING_REVIEW',
            attempts: [
              {
                ...order.payment.attempts[0]!,
                provider: 'card_to_card',
                status: 'AWAITING_REVIEW',
              },
            ],
          },
        }),
    ).toBe(false);
  });

  it('parses manual shipment details and its timeline', () => {
    const raw = structuredClone(payload);
    raw[0].shipment = {
      id: 'shipment-1',
      provider: 'manual',
      providerServiceCode: 'manual-standard',
      providerServiceName: 'پست پیشتاز',
      status: 'READY',
      providerCreationState: 'CREATED',
      shippingCostToman: 0,
      totalWeightGrams: '8.500',
      estimatedDeliveryDays: 3,
      providerShipmentId: 'manual:order-1',
      trackingCode: null,
      shippedAt: null,
      deliveredAt: null,
      createdAt: '2026-09-07T13:00:00.000Z',
      updatedAt: '2026-09-07T13:00:00.000Z',
      statusHistory: [
        {
          id: 'shipment-history-1',
          fromStatus: null,
          toStatus: 'READY',
          reason: 'بسته آماده شد',
          createdAt: '2026-09-07T13:00:00.000Z',
          actor: { firstName: 'مدیر', lastName: 'ارسال' },
        },
      ],
    } as never;
    expect(parseAdminOrders(raw)?.[0]?.shipment).toEqual(
      expect.objectContaining({
        provider: 'manual',
        totalWeightGrams: 8.5,
        timeline: [expect.objectContaining({ actor: 'مدیر ارسال', toStatus: 'READY' })],
      }),
    );
  });

  it('rejects incomplete or unknown order records', () => {
    expect(parseAdminOrders([{ id: 'order-1', status: 'UNKNOWN' }])).toBeNull();
  });

  it('accepts missing identity fields only in the order overview', () => {
    const [order] = payload;
    const historicalOrder = {
      ...order,
      user: { ...order.user, firstName: null, lastName: '', phone: null },
      shippingAddress: { ...order.shippingAddress, recipientName: '', phone: null },
    };
    expect(parseAdminOrders([historicalOrder])).toBeNull();
    expect(parseAdminOrders([historicalOrder], { allowIncompleteIdentity: true })).toMatchObject([
      { customer: { name: null, phone: '' }, address: { recipientName: '', phone: '' } },
    ]);
  });
});

it.each([
  [' علی رضایی ', 'گیرنده دیگر', '09121234567', 'علی رضایی', '۰۹۱۲۱۲۳۴۵۶۷'],
  [' ', ' گیرنده دیگر ', '09121234567', 'گیرنده دیگر', '۰۹۱۲۱۲۳۴۵۶۷'],
  [null, '', '+989121234567', '۰۹۱۲۱۲۳۴۵۶۷', null],
  [null, undefined, ' ', 'نام مشتری ثبت نشده', null],
])(
  'uses the available customer identity in the proper order',
  (name, recipient, phone, title, secondaryPhone) => {
    expect(orderCardCustomer(name, recipient, phone)).toEqual({ title, phone: secondaryPhone });
  },
);

it('projects a manual social line and the channel even when there is no catalog SKU', () => {
  const [base] = payload;
  const rows = parseAdminOrders([
    {
      ...base,
      channel: 'BALE',
      customerSmsEnabled: false,
      socialCustomerName: 'نام ثبت‌شدهٔ سفارش',
      items: [{ ...base.items[0], source: 'MANUAL', skuSnapshot: '', productSlug: '' }],
    },
  ]);
  expect(rows?.[0]).toMatchObject({
    channel: 'BALE',
    customerSmsEnabled: false,
    customer: { name: 'نام ثبت‌شدهٔ سفارش' },
    items: [{ sku: '', productSlug: null }],
  });
});
