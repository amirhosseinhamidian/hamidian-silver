import { Badge, type BadgeTone } from '@/components/ui/badge';
import type { AdminOrder, AdminOrderStatus, AdminPaymentStatus } from '@/lib/orders/orders-model';

export const orderStatusPresentation: Record<AdminOrderStatus, { label: string; tone: BadgeTone }> =
  {
    PENDING_PAYMENT: { label: 'در انتظار پرداخت', tone: 'warning' },
    PAID: { label: 'آمادهٔ پردازش', tone: 'info' },
    PROCESSING: { label: 'در حال پردازش', tone: 'info' },
    SHIPPED: { label: 'ارسال‌شده', tone: 'neutral' },
    DELIVERED: { label: 'تحویل‌شده', tone: 'success' },
    CANCELLED: { label: 'لغوشده', tone: 'danger' },
    EXPIRED: { label: 'منقضی‌شده', tone: 'neutral' },
  };

export const paymentStatusPresentation: Record<
  AdminPaymentStatus,
  { label: string; tone: BadgeTone }
> = {
  PENDING: { label: 'در انتظار پرداخت', tone: 'warning' },
  AWAITING_REVIEW: { label: 'در انتظار بررسی رسید', tone: 'warning' },
  PAID: { label: 'تسویه‌شده', tone: 'success' },
  PARTIALLY_REFUNDED: { label: 'بازپرداخت جزئی', tone: 'warning' },
  CANCELLED: { label: 'لغوشده', tone: 'neutral' },
  RECONCILIATION_REQUIRED: { label: 'نیازمند مغایرت‌گیری', tone: 'danger' },
  REFUNDED: { label: 'بازپرداخت‌شده', tone: 'info' },
};

export function OrderStatusBadge({ order }: Readonly<{ order: AdminOrder }>) {
  const presentation = orderStatusPresentation[order.status];
  return (
    <Badge tone={presentation.tone} dot>
      {presentation.label}
    </Badge>
  );
}

export function PaymentStatusBadge({ order }: Readonly<{ order: AdminOrder }>) {
  if (!order.payment) return <Badge tone="neutral">بدون رکورد پرداخت</Badge>;

  if (
    order.payment.receiptUnderReview ||
    order.payment.attempts.some((attempt) => attempt.status === 'AWAITING_REVIEW')
  ) {
    return (
      <Badge tone="warning" dot>
        رسید در انتظار تأیید
      </Badge>
    );
  }

  const presentation = paymentStatusPresentation[order.payment.status];
  return (
    <Badge tone={presentation.tone} dot>
      {presentation.label}
    </Badge>
  );
}
