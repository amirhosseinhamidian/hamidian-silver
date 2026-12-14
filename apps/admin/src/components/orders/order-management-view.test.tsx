import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OrderManagementView } from '@/components/orders/order-management-view';
import type { AdminOrder } from '@/lib/orders/orders-model';
import type { PaymentReconciliation } from '@/lib/payments/payment-operations-model';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

const order: AdminOrder = {
  id: 'order-1',
  orderNumber: 'HS-1234',
  customerNote: 'لطفاً پیش از تحویل تماس بگیرید.',
  status: 'PAID',
  merchandiseTotalToman: 1_200_000,
  platingTotalToman: 100_000,
  discountTotalToman: 50_000,
  shippingTotalToman: 80_000,
  taxTotalToman: 0,
  grandTotalToman: 1_330_000,
  reservationExpiresAt: '2026-09-07T12:15:00.000Z',
  paidAt: '2026-09-07T12:05:00.000Z',
  cancelledAt: null,
  deliveredAt: null,
  shippingSelection: null,
  returnAuthorization: null,
  createdAt: '2026-09-07T12:00:00.000Z',
  updatedAt: '2026-09-07T12:05:00.000Z',
  customer: { id: 'user-1', name: 'علی رضایی', phone: '09121234567' },
  address: {
    recipientName: 'علی رضایی',
    phone: '09121234567',
    province: 'تهران',
    city: 'تهران',
    addressLine: 'خیابان نمونه، پلاک ۱۲',
    postalCode: '1234567890',
  },
  items: [
    {
      id: 'item-1',
      productName: 'انگشتر آذر',
      productSlug: 'angoshtar-azar',
      primaryMedia: {
        url: 'https://media.hamidian.shop/media/products/angoshtar-azar.webp',
        altText: 'انگشتر آذر',
        width: 1200,
        height: 1200,
      },
      variantName: 'سایز ۵۲',
      sku: 'RING-52',
      sizeLabel: '52',
      quantity: 2,
      unitSalePriceToman: 600_000,
      unitSupplierPriceToman: 400_000,
      supplierName: 'نقره‌سازی پارس',
      platingType: 'GOLD',
      unitPlatingPriceToman: 50_000,
      platingLeadTimeDays: 2,
      unitWeightGrams: 4.25,
      lineTotalToman: 1_300_000,
    },
  ],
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
        receiptMimeType: null,
        receiptOriginalName: null,
        receiptSizeBytes: null,
        receiptUploadedAt: null,
        createdAt: '2026-09-07T12:02:00.000Z',
      },
    ],
  },
  shipment: null,
  timeline: [
    {
      id: 'history-1',
      fromStatus: 'PENDING_PAYMENT',
      toStatus: 'PAID',
      reason: 'Payment verified',
      actor: 'مدیر فروش',
      createdAt: '2026-09-07T12:05:00.000Z',
    },
  ],
};

const reconciliation: PaymentReconciliation = {
  id: 'reconciliation-1',
  provider: 'irandargah',
  providerReference: 'REF-123',
  amountToman: order.grandTotalToman,
  detectedOrderStatus: 'EXPIRED',
  reason: 'پرداخت پس از انقضای سفارش تأیید شد',
  status: 'OPEN',
  resolution: null,
  externalReference: null,
  resolutionNote: null,
  resolvedAt: null,
  resolvedBy: null,
  createdAt: order.createdAt,
  updatedAt: order.updatedAt,
  paymentAttempt: {
    id: 'attempt-1',
    provider: 'irandargah',
    authority: 'AUTH-123',
    providerReference: 'REF-123',
    amountToman: order.grandTotalToman,
    status: 'RECONCILIATION_REQUIRED',
    verifiedAt: order.updatedAt,
    payment: {
      id: 'payment-1',
      status: 'RECONCILIATION_REQUIRED',
      amountToman: order.grandTotalToman,
      order: { id: order.id, orderNumber: order.orderNumber, status: 'EXPIRED' },
    },
  },
};

describe('OrderManagementView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    refreshMock.mockClear();
  });

  it('previews and recovers a matched payment from order details with an audit note', async () => {
    const note = 'پرداخت و نبود استرداد بررسی شد.';
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(Response.json([reconciliation]))
      .mockResolvedValueOnce(
        Response.json({
          dryRun: true,
          stock: [{ variantId: 'v1', required: 2, available: 4 }],
        }),
      )
      .mockResolvedValueOnce(Response.json({ success: true }))
      .mockResolvedValueOnce(
        Response.json([
          {
            ...reconciliation,
            status: 'RESOLVED',
            resolution: 'ORDER_RECOVERED',
            resolutionNote: note,
          },
        ]),
      );
    vi.stubGlobal('fetch', fetchMock);
    render(
      <OrderManagementView
        orders={[{ ...order, status: 'EXPIRED' }]}
        failed={false}
        canReadReconciliations
        canRecoverPayment
      />,
    );

    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'مشاهده' }));
    const dialog = within(await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' }));
    expect(await dialog.findByText('مغایرت باز')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenNthCalledWith(
      1,
      '/api/orders/order-1/payment-reconciliations',
      expect.anything(),
    );
    expect(dialog.getByRole('link', { name: 'مشاهده در مغایرت‌گیری مالی' })).toHaveAttribute(
      'href',
      '/reconciliations?orderId=order-1',
    );

    fireEvent.click(dialog.getByRole('button', { name: 'پیش‌نمایش بازیابی' }));
    const submit = await dialog.findByRole('button', { name: 'تأیید و بازیابی سفارش' });
    fireEvent.click(dialog.getByRole('checkbox', { name: /وجه برگشت یا استرداد نشده/ }));
    expect(submit).toBeDisabled();
    fireEvent.change(dialog.getByLabelText(/یادداشت بررسی و بازیابی/), { target: { value: note } });
    fireEvent.click(submit);

    await waitFor(() => expect(screen.getByText(note)).toBeInTheDocument());
    expect(screen.queryByRole('button', { name: 'پیش‌نمایش بازیابی' })).not.toBeInTheDocument();
    expect(refreshMock).toHaveBeenCalledOnce();
    expect(fetchMock).toHaveBeenNthCalledWith(
      3,
      '/api/payments/reconciliations/reconciliation-1/recover-order',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({
          dryRun: false,
          expectedAttemptId: 'attempt-1',
          expectedOrderNumber: 'HS-1234',
          expectedAmountToman: order.grandTotalToman,
          noExternalRefundConfirmed: true,
          resolutionNote: note,
        }),
      }),
    );
  });

  it('shows reconciliation in mobile order details with read-only finance access', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([reconciliation])));
    render(<OrderManagementView orders={[order]} failed={false} canReadReconciliations />);
    fireEvent.click(
      within(screen.getByRole('region', { name: 'کارت‌های سفارش' })).getByRole('button', {
        name: 'مشاهده جزئیات و عملیات',
      }),
    );
    const dialog = within(await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' }));
    expect(await dialog.findByText('مغایرت باز')).toBeInTheDocument();
    expect(dialog.queryByRole('button', { name: 'پیش‌نمایش بازیابی' })).not.toBeInTheDocument();
  });

  it('renders operational KPIs, a chart, desktop table and mobile cards', () => {
    render(<OrderManagementView orders={[order]} failed={false} />);
    expect(screen.getByRole('img', { name: /توزیع وضعیت سفارش‌ها/ })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'کارت‌های سفارش' })).toHaveClass('md:hidden');
    expect(screen.getAllByText('HS-۱۲۳۴').length).toBeGreaterThan(0);
    expect(screen.getAllByText('۱٬۳۳۰٬۰۰۰ تومان').length).toBeGreaterThan(0);
  });

  it('opens complete order details in a bottom sheet on mobile', async () => {
    render(<OrderManagementView orders={[order]} failed={false} />);
    const mobileCards = screen.getByRole('region', { name: 'کارت‌های سفارش' });
    fireEvent.click(within(mobileCards).getByRole('button', { name: 'مشاهده جزئیات و عملیات' }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' });
    expect(within(dialog).getByText('مشتری و آدرس تحویل')).toBeInTheDocument();
    expect(within(dialog).getByText('انگشتر آذر')).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'انگشتر آذر' })).toHaveAttribute(
      'src',
      'https://media.hamidian.shop/media/products/angoshtar-azar.webp',
    );
    expect(within(dialog).getByRole('link', { name: 'مشاهده صفحه محصول' })).toHaveAttribute(
      'href',
      'https://hamidian.shop/products/angoshtar-azar',
    );
    expect(within(dialog).getByRole('link', { name: 'مشاهده صفحه محصول' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(within(dialog).getByText('تاریخچه وضعیت')).toBeInTheDocument();
    expect(within(dialog).getByText('۱۲۳۴۵۶۷۸۹۰')).toBeInTheDocument();
    expect(within(dialog).getByText('توضیحات مشتری')).toBeInTheDocument();
    expect(within(dialog).getByText('لطفاً پیش از تحویل تماس بگیرید.')).toBeInTheDocument();
  });

  it('shows historical item data when the storefront product is unavailable', async () => {
    const archivedProductOrder = {
      ...order,
      items: order.items.map((item) => ({ ...item, productSlug: null })),
    };
    render(<OrderManagementView orders={[archivedProductOrder]} failed={false} />);
    const mobileCards = screen.getByRole('region', { name: 'کارت‌های سفارش' });
    fireEvent.click(within(mobileCards).getByRole('button', { name: 'مشاهده جزئیات و عملیات' }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' });
    expect(within(dialog).getByText('انگشتر آذر')).toBeInTheDocument();
    expect(within(dialog).getByRole('img', { name: 'انگشتر آذر' })).toBeInTheDocument();
    expect(within(dialog).getByText(/RING-۵۲/)).toBeInTheDocument();
    expect(within(dialog).getByText('۱٬۳۰۰٬۰۰۰ تومان')).toBeInTheDocument();
    expect(within(dialog).queryByRole('link', { name: 'مشاهده صفحه محصول' })).toBeNull();
  });

  it('presents card-to-card review without an operational mismatch or cancellation action', async () => {
    const awaitingReviewOrder: AdminOrder = {
      ...order,
      status: 'PENDING_PAYMENT',
      paidAt: null,
      payment: order.payment && {
        ...order.payment,
        status: 'AWAITING_REVIEW',
        paidAt: null,
        attempts: [
          {
            ...order.payment.attempts[0]!,
            provider: 'card_to_card',
            status: 'AWAITING_REVIEW',
            verifiedAt: null,
            receiptMimeType: 'image/jpeg',
            receiptOriginalName: 'receipt.jpg',
            receiptSizeBytes: 120_000,
            receiptUploadedAt: '2026-09-07T12:04:00.000Z',
          },
        ],
      },
    };
    render(<OrderManagementView orders={[awaitingReviewOrder]} failed={false} canCancel />);
    const mobileCards = screen.getByRole('region', { name: 'کارت‌های سفارش' });
    fireEvent.click(within(mobileCards).getByRole('button', { name: 'مشاهده جزئیات و عملیات' }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' });

    expect(within(dialog).queryByText('این سفارش نیازمند بررسی است')).not.toBeInTheDocument();
    expect(within(dialog).getByText('پرداخت کارت‌به‌کارت ثبت شده است')).toBeInTheDocument();
    expect(within(dialog).getAllByText('کارت‌به‌کارت').length).toBeGreaterThan(0);
    expect(within(dialog).queryByText('لغو مدیریتی سفارش')).not.toBeInTheDocument();
    expect(within(dialog).getAllByText('در انتظار بررسی رسید').length).toBeGreaterThan(0);
  });

  it('labels the initial card-to-card timeline step as receipt registration', async () => {
    const approvedCardToCardOrder: AdminOrder = {
      ...order,
      payment: order.payment && {
        ...order.payment,
        attempts: [
          {
            ...order.payment.attempts[0]!,
            provider: 'card_to_card',
            providerReference: 'CARD-HS-1234',
          },
        ],
      },
      timeline: [
        {
          id: 'history-created',
          fromStatus: null,
          toStatus: 'PENDING_PAYMENT',
          reason: 'Order created',
          actor: 'امیرحسین حمیدیان',
          createdAt: '2026-09-07T12:00:00.000Z',
        },
        ...order.timeline,
      ],
    };
    render(<OrderManagementView orders={[approvedCardToCardOrder]} failed={false} />);
    const mobileCards = screen.getByRole('region', { name: 'کارت‌های سفارش' });
    fireEvent.click(within(mobileCards).getByRole('button', { name: 'مشاهده جزئیات و عملیات' }));
    const dialog = await screen.findByRole('dialog', { name: 'سفارش HS-۱۲۳۴' });

    expect(within(dialog).getByText('در انتظار ثبت رسید کارت‌به‌کارت')).toBeInTheDocument();
    expect(within(dialog).queryByText('در انتظار پرداخت')).not.toBeInTheDocument();
  });

  it('filters orders by localized search input', () => {
    render(<OrderManagementView orders={[order]} failed={false} />);
    fireEvent.change(screen.getByRole('searchbox', { name: 'جستجوی سفارش' }), {
      target: { value: '۹۹۹۹' },
    });
    expect(screen.getAllByText('سفارشی با این فیلتر پیدا نشد').length).toBeGreaterThan(0);
  });
});
