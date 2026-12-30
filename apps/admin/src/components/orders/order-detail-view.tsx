import Image from 'next/image';

import {
  OrderItemRemoval,
  OrderItemReplacement,
  SupplementalReceipt,
} from '@/components/orders/order-adjustments';
import { OrderStockSource } from '@/components/orders/order-stock-source';
import { OrderOperations } from '@/components/orders/order-operations';
import { OrderPaymentReconciliations } from '@/components/orders/order-payment-reconciliations';
import { SocialOrderPreference } from '@/components/orders/social-order-preference';
import { SocialOrderDiscount } from '@/components/orders/social-order-discount';
import { PaymentReceiptReview } from '@/components/orders/payment-receipt-review';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { formatPlanningDay, planningPath } from '@/lib/orders/order-planning-model';
import { Card } from '@/components/ui/card';
import {
  OrderStatusBadge,
  PaymentStatusBadge,
  orderStatusPresentation,
  paymentStatusPresentation,
} from '@/components/orders/order-status';
import {
  orderChannelLabels,
  orderItemCount,
  orderRequiresAttention,
  type AdminOrder,
  type AdminOrderItem,
  type AdminPaymentAttemptStatus,
  type AdminShipmentStatus,
} from '@/lib/orders/orders-model';
import { platingTypeLabel } from '@/lib/plating/plating-model';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminPhone,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

export type OrderDetailsAccess = Readonly<{
  canUpdateStatus: boolean;
  canWriteSocialOrders: boolean;
  canSelectAccounts: boolean;
  canCreateSupplier: boolean;
  canCancel: boolean;
  canReadFinance: boolean;
  canRecoverPayment: boolean;
  canChangeStockSource?: boolean;
}>;

const attemptStatusPresentation: Record<AdminPaymentAttemptStatus, string> = {
  CREATED: 'ایجادشده',
  REDIRECTED: 'هدایت به درگاه',
  AWAITING_REVIEW: 'رسید در انتظار تأیید',
  VERIFIED: 'تأییدشده',
  FAILED: 'ناموفق',
  RECONCILIATION_REQUIRED: 'نیازمند مغایرت‌گیری',
  RECONCILED: 'مغایرت رفع‌شده',
};

const shipmentStatusPresentation: Record<AdminShipmentStatus, string> = {
  PENDING: 'در انتظار آماده‌سازی',
  READY: 'آماده تحویل',
  HANDED_OVER: 'تحویل به ارسال‌کننده',
  IN_TRANSIT: 'در مسیر',
  DELIVERED: 'تحویل‌شده',
  FAILED: 'ناموفق',
  CANCELLED: 'لغوشده',
};

const decimalFormatter = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const storefrontOrigin = (
  process.env.NEXT_PUBLIC_STOREFRONT_URL ?? 'https://hamidian.shop'
).replace(/\/+$/, '');

function storefrontProductUrl(productSlug: string): string {
  return `${storefrontOrigin}/products/${encodeURIComponent(productSlug)}`;
}

function paymentMethodLabel(provider: string | undefined): string {
  if (!provider) return 'ثبت نشده';
  if (provider.toLowerCase() === 'card_to_card') return 'کارت‌به‌کارت';
  return 'درگاه بانکی';
}

function paymentProviderLabel(provider: string): string {
  return provider.toLowerCase() === 'card_to_card' ? 'کارت‌به‌کارت' : provider;
}

function timelineStatusLabel(
  order: AdminOrder,
  entry: AdminOrder['timeline'][number],
  index: number,
): string {
  const isCardToCard = order.payment?.attempts[0]?.provider.toLowerCase() === 'card_to_card';
  if (!isCardToCard || entry.toStatus !== 'PENDING_PAYMENT') {
    return orderStatusPresentation[entry.toStatus].label;
  }

  const isCurrentReviewStep =
    order.payment?.status === 'AWAITING_REVIEW' && index === order.timeline.length - 1;
  return isCurrentReviewStep ? 'در انتظار بررسی رسید' : 'در انتظار ثبت رسید کارت‌به‌کارت';
}

function DetailRows({ rows }: Readonly<{ rows: readonly (readonly [string, string | number])[] }>) {
  return (
    <dl className="divide-y divide-[var(--admin-color-border)]">
      {rows.map(([label, value]) => (
        <div key={label} className="flex justify-between gap-4 py-2.5 text-xs sm:text-sm">
          <dt className="text-[var(--admin-color-muted)]">{label}</dt>
          <dd className="max-w-[68%] text-left font-semibold break-words">
            {typeof value === 'string' ? toPersianDigits(value) : formatAdminInteger(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function OrderItemCard({
  item,
  changeSourceOrderId,
}: Readonly<{ item: AdminOrderItem; changeSourceOrderId?: string }>) {
  const itemIdentification = [
    item.variantName,
    item.sku && `کد ${item.sku}`,
    item.sizeLabel && `سایز ${item.sizeLabel}`,
  ]
    .filter(Boolean)
    .join(' · ');
  return (
    <article className="rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
      <div className="flex items-start gap-3">
        <div className="relative grid size-24 shrink-0 place-items-center overflow-hidden rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] sm:size-28">
          {item.primaryMedia ? (
            <Image
              src={item.primaryMedia.url}
              alt={item.primaryMedia.altText?.trim() || item.productName}
              fill
              unoptimized
              sizes="(min-width: 640px) 112px, 96px"
              className="object-cover"
            />
          ) : (
            <span className="px-2 text-center text-[0.6875rem] text-[var(--admin-color-muted)]">
              بدون تصویر
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h4 className="font-bold">{toPersianDigits(item.productName)}</h4>
              {itemIdentification && (
                <p className="mt-1 text-xs leading-5 text-[var(--admin-color-muted)]">
                  {toPersianDigits(itemIdentification)}
                </p>
              )}
            </div>
            <Badge tone="neutral">{formatAdminInteger(item.quantity)} عدد</Badge>
          </div>
          {item.campaignName && (
            <div className="mt-2">
              <Badge tone="neutral">{item.campaignName}</Badge>
            </div>
          )}
          {item.productSlug ? (
            <ButtonLink
              href={storefrontProductUrl(item.productSlug)}
              target="_blank"
              rel="noreferrer"
              variant="outline"
              size="sm"
              className="mt-3 w-full sm:w-auto"
            >
              مشاهده صفحه محصول
            </ButtonLink>
          ) : null}
        </div>
      </div>
      {item.platingType || item.unitWeightGrams !== null || item.supplierName ? (
        <p className="mt-3 text-xs leading-6 text-[var(--admin-color-muted)]">
          {item.platingType ? `آبکاری ${platingTypeLabel(item.platingType)}` : 'بدون آبکاری'}
          {item.unitWeightGrams !== null
            ? ` · وزن ${decimalFormatter.format(item.unitWeightGrams)} گرم`
            : ''}
          {item.supplierName ? ` · تأمین‌کننده ${toPersianDigits(item.supplierName)}` : ''}
        </p>
      ) : null}
      {(item.stockSource || changeSourceOrderId) && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Badge tone="neutral">
            {item.stockSource === 'DEDICATED' ? 'موجودی اختصاصی گالری' : 'تأمین بیرونی'}
          </Badge>
          {changeSourceOrderId && <OrderStockSource orderId={changeSourceOrderId} item={item} />}
        </div>
      )}
    </article>
  );
}

export function OrderDetails({
  order,
  canUpdateStatus,
  canWriteSocialOrders,
  canSelectAccounts,
  canCreateSupplier,
  canCancel,
  canReadFinance,
  canRecoverPayment,
  canChangeStockSource,
}: Readonly<{ order: AdminOrder }> & OrderDetailsAccess) {
  const latestAttempt = order.payment?.attempts[0];
  const isSocial = order.channel && order.channel !== 'WEBSITE';
  const isAwaitingCardToCardReview =
    order.payment?.receiptUnderReview ||
    (latestAttempt?.status === 'AWAITING_REVIEW' &&
      latestAttempt.provider.toLowerCase() === 'card_to_card');
  return (
    <div className="space-y-4">
      {orderRequiresAttention(order) ? (
        <Alert tone="danger" title="این سفارش نیازمند بررسی است">
          وضعیت پرداخت یا ارسال با روند عادی سفارش سازگار نیست.
        </Alert>
      ) : null}

      {isAwaitingCardToCardReview ? (
        <Alert tone="warning" title="پرداخت کارت‌به‌کارت ثبت شده است">
          رسید مشتری دریافت شده و تا زمان تأیید مدیر در صف بررسی می‌ماند.
        </Alert>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {order.channel && <Badge tone="info">{orderChannelLabels[order.channel]}</Badge>}
        <OrderStatusBadge order={order} />
        <PaymentStatusBadge order={order} />
        {order.shipment ? (
          <Badge tone={order.shipment.status === 'FAILED' ? 'danger' : 'neutral'}>
            ارسال: {shipmentStatusPresentation[order.shipment.status]}
          </Badge>
        ) : null}
      </div>

      <Card title="خلاصه سفارش">
        <DetailRows
          rows={[
            ...(order.socialOrderDate
              ? ([['تاریخ سفارش سوشال', formatPlanningDay(order.socialOrderDate)]] as const)
              : []),
            ['زمان ثبت در سامانه', formatAdminDateTime(order.createdAt)],
            ['تعداد کالا', `${formatAdminInteger(orderItemCount(order))} عدد`],
            ['اولویت', order.shippingPriority === 'URGENT' ? 'فوری' : 'عادی'],
            ...(order.planning
              ? [
                  ['موعد تأمین', formatPlanningDay(order.planning.supplyDay)] as const,
                  ['موعد ارسال', formatPlanningDay(order.planning.dispatchDay)] as const,
                ]
              : []),
          ]}
        />
        {(['PAID', 'PROCESSING'].includes(order.status) ||
          (isSocial && order.status === 'PENDING_PAYMENT') ||
          order.planning) && (
          <ButtonLink
            className="mt-3"
            variant="outline"
            size="sm"
            href={`${planningPath}?orderId=${encodeURIComponent(order.id)}${
              ['SHIPPED', 'DELIVERED', 'CANCELLED', 'EXPIRED'].includes(order.status)
                ? '&state=history'
                : ''
            }`}
          >
            برنامه سفارش
          </ButtonLink>
        )}
      </Card>

      <OrderOperations order={order} canUpdateStatus={canUpdateStatus} canCancel={canCancel} />
      {canUpdateStatus &&
        canWriteSocialOrders &&
        order.items.length > 0 &&
        ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'CANCELLED'].includes(order.status) &&
        (!order.shipment || order.shipment.status === 'CANCELLED') &&
        !isAwaitingCardToCardReview && (
          <OrderItemReplacement
            key={`replacement:${order.id}`}
            order={order}
            canCreateSupplier={canCreateSupplier}
          />
        )}

      <Card
        title={`محصولات و تأمین (${formatAdminInteger(orderItemCount(order))})`}
        description={`${formatAdminInteger(order.items.length)} ردیف کالا`}
      >
        <div className="space-y-2">
          {canCancel &&
            order.items.length > 1 &&
            ['PENDING_PAYMENT', 'PAID', 'PROCESSING'].includes(order.status) &&
            (!order.shipment || order.shipment.status === 'CANCELLED') &&
            !isAwaitingCardToCardReview && <OrderItemRemoval order={order} />}
          {order.items.map((item) => (
            <OrderItemCard
              key={item.id}
              item={item}
              changeSourceOrderId={
                canChangeStockSource &&
                item.sku &&
                ['PENDING_PAYMENT', 'PAID', 'PROCESSING'].includes(order.status) &&
                (!order.shipment || order.shipment.status === 'CANCELLED') &&
                !isAwaitingCardToCardReview
                  ? order.id
                  : undefined
              }
            />
          ))}
        </div>
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="مشتری و آدرس تحویل">
          <DetailRows
            rows={[
              ['نام مشتری', order.customer.name ?? 'ثبت نشده'],
              ...(order.socialContact ? [['شناسهٔ سوشال', order.socialContact] as const] : []),
              ['شماره همراه', formatAdminPhone(order.customer.phone)],
              ['تحویل‌گیرنده', order.address?.recipientName ?? 'ثبت نشده'],
              ['تلفن تحویل', order.address ? formatAdminPhone(order.address.phone) : 'ثبت نشده'],
              [
                'استان و شهر',
                order.address ? `${order.address.province}، ${order.address.city}` : 'ثبت نشده',
              ],
              ['کد پستی', order.address?.postalCode ?? 'ثبت نشده'],
              ['نشانی', order.address?.addressLine ?? 'ثبت نشده'],
            ]}
          />
        </Card>

        <Card title="ارسال" description="سرویس، رهگیری و وضعیت مرسوله">
          {isSocial && <p className="mb-2 text-sm">ارسال پس‌کرایه</p>}
          {order.shippingSelection && (
            <p className="mb-2 text-sm">{order.shippingSelection.carrierName}</p>
          )}
          {order.shipment ? (
            <DetailRows
              rows={[
                ['وضعیت', shipmentStatusPresentation[order.shipment.status]],
                ['ارائه‌دهنده', order.shipment.provider],
                ['سرویس', order.shipment.serviceName ?? 'ثبت نشده'],
                ['کد رهگیری', order.shipment.trackingCode ?? 'ثبت نشده'],
                [
                  'زمان ارسال',
                  order.shipment.shippedAt
                    ? formatAdminDateTime(order.shipment.shippedAt)
                    : 'ثبت نشده',
                ],
                [
                  'زمان تحویل',
                  order.shipment.deliveredAt
                    ? formatAdminDateTime(order.shipment.deliveredAt)
                    : 'ثبت نشده',
                ],
              ]}
            />
          ) : (
            <Alert tone="neutral">مرسوله هنوز ساخته نشده است.</Alert>
          )}
        </Card>
      </div>
      {isSocial && (
        <SocialOrderPreference
          key={order.id}
          orderId={order.id}
          smsEnabled={order.customerSmsEnabled ?? true}
          canEdit={canWriteSocialOrders}
        />
      )}

      {order.customerNote ? (
        <Card title="توضیحات مشتری" description="یادداشت ثبت‌شده هنگام نهایی‌کردن سفارش">
          <p className="whitespace-pre-wrap text-sm leading-7 text-[var(--admin-color-muted)]">
            {toPersianDigits(order.customerNote)}
          </p>
        </Card>
      ) : null}

      {canReadFinance && (
        <>
          <Card title="خلاصه مالی" description="مبالغ ثبت‌شده در زمان سفارش">
            <DetailRows
              rows={[
                ['مبلغ کالا', formatAdminToman(order.merchandiseTotalToman)],
                ['آبکاری', formatAdminToman(order.platingTotalToman)],
                ['تخفیف', formatAdminToman(order.discountTotalToman)],
                ['ارسال', formatAdminToman(order.shippingTotalToman)],
                ['مالیات', formatAdminToman(order.taxTotalToman)],
                ...(order.walletAppliedToman
                  ? [['اعتبار مصرفی', formatAdminToman(order.walletAppliedToman)] as const]
                  : []),
                ['مبلغ نهایی', formatAdminToman(order.grandTotalToman)],
              ]}
            />
            {order.shipment?.shippingCostToman != null && (
              <DetailRows
                rows={[
                  ['هزینه ثبت‌شدهٔ مرسوله', formatAdminToman(order.shipment.shippingCostToman)],
                ]}
              />
            )}
            {!!order.items.length && (
              <details className="mt-3 border-t border-[var(--admin-color-border)] pt-3">
                <summary className="w-fit cursor-pointer text-sm font-semibold">
                  مبلغ اقلام سفارش
                </summary>
                {order.items.map((item) => (
                  <DetailRows
                    key={item.id}
                    rows={[
                      [item.productName, formatAdminToman(item.lineTotalToman)],
                      ['قیمت واحد', formatAdminToman(item.unitSalePriceToman)],
                    ]}
                  />
                ))}
              </details>
            )}
          </Card>

          <Card title="پرداخت" description="وضعیت مالی و آخرین تلاش‌های پرداخت">
            {order.payment ? (
              <div className="space-y-4">
                <DetailRows
                  rows={[
                    ['وضعیت', paymentStatusPresentation[order.payment.status].label],
                    ['شیوه پرداخت', paymentMethodLabel(latestAttempt?.provider)],
                    ...(isSocial
                      ? [['تخفیف', formatAdminToman(order.discountTotalToman)] as const]
                      : []),
                    ...(order.payment.receivedToman != null && order.payment.balanceToman != null
                      ? ([
                          ['دریافتی تأییدشده', formatAdminToman(order.payment.receivedToman)],
                          ['ماندهٔ پرداخت', formatAdminToman(order.payment.balanceToman)],
                        ] as const)
                      : ([
                          [
                            'مبلغ پرداخت',
                            order.payment.amountToman === null
                              ? '—'
                              : formatAdminToman(order.payment.amountToman),
                          ],
                        ] as const)),
                    [
                      'مبلغ بازپرداخت',
                      order.payment.refundedAmountToman === null
                        ? '—'
                        : formatAdminToman(order.payment.refundedAmountToman),
                    ],
                    [
                      'زمان پرداخت',
                      order.payment.paidAt ? formatAdminDateTime(order.payment.paidAt) : 'ثبت نشده',
                    ],
                    [
                      'ارائه‌دهنده',
                      latestAttempt ? paymentProviderLabel(latestAttempt.provider) : 'ثبت نشده',
                    ],
                    ['مرجع پرداخت', latestAttempt?.providerReference ?? 'ثبت نشده'],
                  ]}
                />
                {isSocial &&
                  canWriteSocialOrders &&
                  canUpdateStatus &&
                  order.status === 'PENDING_PAYMENT' &&
                  order.payment.status === 'PENDING' &&
                  order.payment.receivedToman != null &&
                  !order.payment.refundedAmountToman && (
                    <SocialOrderDiscount
                      orderId={order.id}
                      discountToman={order.discountTotalToman}
                      grandTotalToman={order.grandTotalToman}
                      receivedToman={order.payment.receivedToman}
                    />
                  )}
                {order.payment.attempts.length ? (
                  <div>
                    <h4 className="text-xs font-bold text-[var(--admin-color-muted)]">
                      تلاش‌های اخیر
                    </h4>
                    <ol className="mt-2 space-y-2">
                      {order.payment.attempts.map((attempt) => (
                        <li
                          key={attempt.id}
                          className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-xs"
                        >
                          <div className="flex justify-between gap-3">
                            <span className="font-bold">
                              {toPersianDigits(paymentProviderLabel(attempt.provider))}
                            </span>
                            <span>{attemptStatusPresentation[attempt.status]}</span>
                          </div>
                          <p className="mt-1 text-[var(--admin-color-muted)]">
                            {formatAdminDateTime(attempt.createdAt)} ·{' '}
                            {formatAdminToman(attempt.amountToman)}
                          </p>
                          {attempt.failureMessage ? (
                            <p className="mt-2 text-[var(--admin-color-danger)]">
                              {toPersianDigits(attempt.failureMessage)}
                            </p>
                          ) : null}
                          {attempt.receiptUploadedAt ? (
                            <PaymentReceiptReview attempt={attempt} canConfirm={canUpdateStatus} />
                          ) : null}
                        </li>
                      ))}
                    </ol>
                  </div>
                ) : null}
              </div>
            ) : (
              <Alert tone="warning">برای این سفارش هنوز رکورد پرداخت ایجاد نشده است.</Alert>
            )}
          </Card>

          {order.payment ? (
            <OrderPaymentReconciliations
              key={order.id}
              orderId={order.id}
              canRecover={canRecoverPayment}
            />
          ) : null}

          <Card title="بازپرداخت و مرجوعی">
            <div className="flex flex-wrap gap-2">
              <ButtonLink href={`/refunds?orderId=${order.id}`} variant="outline" size="sm">
                بازپرداخت‌ها
              </ButtonLink>
              <ButtonLink href="/returns" variant="outline" size="sm">
                مرجوعی‌ها
              </ButtonLink>
            </div>
          </Card>
        </>
      )}
      {!canReadFinance &&
        canUpdateStatus &&
        order.payment?.attempts.some(({ receiptUploadedAt }) => receiptUploadedAt) && (
          <Card title="بررسی رسید پرداخت">
            {order.payment.attempts
              .filter(({ receiptUploadedAt }) => receiptUploadedAt)
              .map((attempt) => (
                <PaymentReceiptReview key={attempt.id} attempt={attempt} canConfirm />
              ))}
          </Card>
        )}
      {(isSocial || order.manualBalanceRequired) &&
        canWriteSocialOrders &&
        canSelectAccounts &&
        ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status) &&
        ['PENDING', 'PAID', 'PARTIALLY_REFUNDED'].includes(order.payment?.status ?? '') &&
        !isAwaitingCardToCardReview && (
          <SupplementalReceipt key={`receipt:${order.id}`} order={order} />
        )}
      <Card title="تاریخچه وضعیت" description="روند ثبت‌شده سفارش">
        {order.timeline.length ? (
          <ol className="relative space-y-0 before:absolute before:inset-y-3 before:start-[0.3125rem] before:w-px before:bg-[var(--admin-color-border)]">
            {order.timeline.map((entry, index) => (
              <li key={entry.id} className="relative pb-4 ps-6 last:pb-0">
                <span
                  aria-hidden="true"
                  className="absolute start-0 top-1.5 size-2.5 rounded-full border-2 border-white bg-[var(--admin-color-primary)] ring-1 ring-[var(--admin-color-border)]"
                />
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-bold">{timelineStatusLabel(order, entry, index)}</p>
                  <time className="text-xs text-[var(--admin-color-subtle)]">
                    {formatAdminDateTime(entry.createdAt)}
                  </time>
                </div>
                <p className="mt-1 text-xs leading-5 text-[var(--admin-color-muted)]">
                  {toPersianDigits(entry.actor)}
                  {entry.reason ? ` · ${toPersianDigits(entry.reason)}` : ''}
                </p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="text-sm text-[var(--admin-color-muted)]">تاریخچه‌ای ثبت نشده است.</p>
        )}
      </Card>
    </div>
  );
}
