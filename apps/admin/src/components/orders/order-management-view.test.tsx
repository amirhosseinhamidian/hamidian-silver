import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { OrderDetails, type OrderDetailsAccess } from '@/components/orders/order-detail-view';
import { OrderManagementView } from '@/components/orders/order-management-view';
import { OrderRow } from '@/components/orders/order-row';
import type { AdminOrder } from '@/lib/orders/orders-model';
import type { PaymentReconciliation } from '@/lib/payments/payment-operations-model';
import { formatAdminDateTime } from '@/lib/presentation/formatters';

const { refreshMock } = vi.hoisted(() => ({ refreshMock: vi.fn() }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: refreshMock }),
}));

const order: AdminOrder = {
  channel: 'WEBSITE',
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

const access: OrderDetailsAccess = {
  canUpdateStatus: false,
  canWriteSocialOrders: false,
  canSelectAccounts: false,
  canCreateSupplier: false,
  canCancel: false,
  canReadFinance: false,
  canRecoverPayment: false,
};

function renderDetails(order: AdminOrder, permissions: Partial<OrderDetailsAccess> = {}) {
  return render(<OrderDetails order={order} {...access} {...permissions} />);
}

describe('OrderManagementView', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    refreshMock.mockClear();
  });

  it('shows the social invoice discount in both financial sections and submits its adjustment', async () => {
    const fetchMock = vi.fn<typeof fetch>(async (url) =>
      Response.json(String(url).endsWith('/social-discount') ? { balanceToman: 0 } : []),
    );
    vi.stubGlobal('fetch', fetchMock);
    renderDetails(
      {
        ...order,
        channel: 'INSTAGRAM',
        status: 'PENDING_PAYMENT',
        payment: {
          ...order.payment!,
          status: 'PENDING',
          receivedToman: 1_300_000,
          balanceToman: 30_000,
        },
      },
      { canReadFinance: true, canWriteSocialOrders: true, canUpdateStatus: true },
    );

    expect(screen.getAllByText('تخفیف', { exact: true })).toHaveLength(2);
    const button = screen.getByRole('button', { name: 'ویرایش تخفیف سفارش سوشال' });
    fireEvent.click(button);
    const dialog = within(screen.getByRole('dialog', { name: 'ویرایش تخفیف کل فاکتور' }));
    const amount = dialog.getByRole('textbox', { name: /تخفیف کل فاکتور/ });
    const submit = dialog.getByRole('button', { name: 'ذخیرهٔ تخفیف' });
    fireEvent.change(amount, { target: { value: '80001' } });
    expect(submit).toBeDisabled();
    fireEvent.change(amount, { target: { value: '80000' } });
    fireEvent.change(dialog.getByRole('textbox', { name: /دلیل اصلاح تخفیف/ }), {
      target: { value: 'تخفیف توافق‌شده با مشتری' },
    });
    expect(submit).toBeEnabled();
    fireEvent.click(submit);
    await waitFor(() => expect(refreshMock).toHaveBeenCalledTimes(1));
    const request = fetchMock.mock.calls.find(
      ([url]) => url === '/api/orders/order-1/social-discount',
    )?.[1];
    expect(request?.method).toBe('PATCH');
    if (typeof request?.body !== 'string') throw new Error('Expected a JSON request body');
    expect(JSON.parse(request.body)).toEqual({
      discountToman: 80_000,
      expectedGrandTotalToman: 1_330_000,
      expectedDiscountToman: 50_000,
      reason: 'تخفیف توافق‌شده با مشتری',
    });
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
    renderDetails(
      { ...order, status: 'EXPIRED' },
      { canReadFinance: true, canRecoverPayment: true },
    );
    const dialog = screen;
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

  it('shows reconciliation without recovery actions to a finance reader', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json([reconciliation])));
    renderDetails(order, { canReadFinance: true });
    expect(await screen.findByText('مغایرت باز')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'پیش‌نمایش بازیابی' })).not.toBeInTheDocument();
  });

  it('renders filtered totals and collapsed orders with a single details link', () => {
    render(
      <OrderManagementView
        data={{
          orders: [order],
          stats: { total: 21, awaitingReview: 3, processing: 4, shipped: 5 },
          page: 1,
          limit: 20,
        }}
        filters={{ channel: 'WEBSITE', q: '۱۲۳۴' }}
        canUpdateStatus
      />,
    );
    expect(screen.getByRole('navigation', { name: 'گروه کانال سفارش' })).toBeInTheDocument();
    expect(screen.getByText('۲۱')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'مشاهده جزئیات' })).toHaveAttribute(
      'href',
      '/orders/order-1?channel=WEBSITE&q=%DB%B1%DB%B2%DB%B3%DB%B4',
    );
    expect(screen.getByRole('link', { name: 'بعدی' })).toHaveAttribute(
      'href',
      expect.stringContaining('page=2'),
    );
    expect(screen.queryByText('انگشتر آذر')).not.toBeInTheDocument();
    const card = within(screen.getByRole('article'));
    expect(card.getByRole('heading', { name: 'علی رضایی' })).toBeVisible();
    expect(card.getAllByText('۰۹۱۲۱۲۳۴۵۶۷')).toHaveLength(1);
    expect(card.getByText(formatAdminDateTime(order.createdAt))).toBeVisible();
    expect(card.queryByText('HS-1234')).not.toBeInTheDocument();
    const expand = screen.getByRole('button', { name: 'باز کردن نمای سریع' });
    fireEvent.click(expand);
    expect(expand).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('انگشتر آذر')).toBeVisible();
    expect(card.getByText('شماره سفارش')).toBeVisible();
    expect(card.getByText('HS-1234')).toBeVisible();
    expect(screen.getByRole('button', { name: 'شروع پردازش سفارش' })).toBeVisible();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows the shipping recipient and uses the mobile only once when it is the title', () => {
    const row = { ...order, customer: { ...order.customer, name: null } };
    const { rerender } = render(
      <OrderRow
        order={row}
        href="/orders/order-1"
        canUpdateStatus={false}
        canReadFinance={false}
      />,
    );
    expect(screen.getByRole('heading', { name: 'علی رضایی' })).toBeVisible();
    rerender(
      <OrderRow
        order={{ ...row, address: null }}
        href="/orders/order-1"
        canUpdateStatus={false}
        canReadFinance={false}
      />,
    );
    expect(screen.getByRole('heading', { name: '۰۹۱۲۱۲۳۴۵۶۷' })).toBeVisible();
    expect(screen.getAllByText('۰۹۱۲۱۲۳۴۵۶۷')).toHaveLength(1);
  });

  it('renders full operational and historical details without the financial section for an order reader', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    renderDetails(order);
    expect(screen.getByRole('heading', { name: 'مشتری و آدرس تحویل' })).toBeVisible();
    expect(screen.getByText('انگشتر آذر')).toBeVisible();
    expect(screen.getByRole('link', { name: 'مشاهده صفحه محصول' })).toHaveAttribute(
      'target',
      '_blank',
    );
    expect(screen.getByRole('heading', { name: 'تاریخچه وضعیت' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'خلاصه مالی' })).not.toBeInTheDocument();
    expect(screen.queryByText('REF-123')).not.toBeInTheDocument();
    expect(screen.queryByText('۱٬۳۳۰٬۰۰۰ تومان')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('preserves the item snapshot when the storefront product is unavailable', () => {
    renderDetails({ ...order, items: order.items.map((item) => ({ ...item, productSlug: null })) });
    expect(screen.getByText('انگشتر آذر')).toBeVisible();
    expect(screen.getByText(/RING-۵۲/)).toBeVisible();
    expect(screen.queryByRole('link', { name: 'مشاهده صفحه محصول' })).not.toBeInTheDocument();
  });

  it('preserves receipt review as an authorized operational action and suppresses cancellation during review', () => {
    const attempt = {
      ...order.payment!.attempts[0]!,
      provider: 'card_to_card',
      status: 'AWAITING_REVIEW' as const,
      receiptUploadedAt: order.updatedAt,
      receiptMimeType: 'image/jpeg',
    };
    renderDetails(
      {
        ...order,
        status: 'PENDING_PAYMENT',
        payment: {
          ...order.payment!,
          status: 'AWAITING_REVIEW',
          receiptUnderReview: true,
          attempts: [attempt],
        },
      },
      { canUpdateStatus: true, canCancel: true },
    );
    expect(screen.getByRole('heading', { name: 'بررسی رسید پرداخت' })).toBeVisible();
    expect(screen.queryByText('لغو مدیریتی سفارش')).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'خلاصه مالی' })).not.toBeInTheDocument();
  });

  it('shows separate empty and upstream failure states', () => {
    const { rerender } = render(
      <OrderManagementView
        data={{
          orders: [],
          stats: { total: 0, awaitingReview: 0, processing: 0, shipped: 0 },
          page: 1,
          limit: 20,
        }}
        filters={{ q: '۹۹۹۹' }}
      />,
    );
    expect(screen.getByText('سفارشی پیدا نشد')).toBeVisible();
    rerender(<OrderManagementView data={null} filters={{ q: '۹۹۹۹' }} />);
    expect(screen.getByText('دریافت سفارش‌ها ناموفق بود')).toBeVisible();
  });
});
