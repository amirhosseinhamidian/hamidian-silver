'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';

import {
  customerOrderStatusLabel,
  formatOrderDate,
  hasPayableReservation,
  paymentMethodLabel,
  publicTrackingUrl,
} from '@/components/account/account-order-presentation';
import { CustomerOrderItemDetails } from '@/components/account/customer-order-item-details';
import { RetryOrderPaymentButton } from '@/components/account/retry-order-payment-button';
import { CustomerOrderProductLink } from '@/components/account/customer-order-product-link';
import type { CustomerOrder } from '@/components/account/account-types';
import { toPersianDigits } from '@/components/account/account-types';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { formatTomanPrice } from '@/lib/catalog/presentation';

export function AccountOrdersPanel({ orders }: Readonly<{ orders: CustomerOrder[] }>) {
  const [now, setNow] = useState(0);
  const [blocked, setBlocked] = useState<readonly string[]>([]);
  useEffect(() => {
    const next = orders
      .filter((order) => hasPayableReservation(order, now))
      .map((order) => Date.parse(order.reservationExpiresAt));
    const deadline = next.length ? Math.min(...next) : Infinity;
    if (now && !Number.isFinite(deadline)) return;
    const timer = window.setTimeout(
      () => setNow(Date.now()),
      now ? Math.min(2_147_483_647, Math.max(0, deadline - Date.now())) : 0,
    );
    return () => window.clearTimeout(timer);
  }, [now, orders]);
  const payable = (order: CustomerOrder) =>
    now > 0 && !blocked.includes(order.id) && hasPayableReservation(order, now);
  const sortedOrders = [...orders].sort((a, b) => Number(payable(b)) - Number(payable(a)));

  return (
    <section aria-labelledby="account-orders-heading">
      <div className="border-b border-[var(--sf-color-border)] pb-5">
        <h2 id="account-orders-heading" className="text-2xl font-medium">
          سفارش‌ها
        </h2>
        <p className="mt-2 text-sm leading-7 text-[var(--sf-color-muted)]">
          وضعیت سفارش‌ها و اطلاعات ارسال را اینجا مشاهده کنید.
        </p>
      </div>

      {orders.length === 0 ? (
        <EmptyState
          title="هنوز سفارشی ثبت نکرده‌اید"
          action={<ButtonLink href="/products">مشاهده محصولات</ButtonLink>}
        />
      ) : (
        <ul className="space-y-5 pt-6">
          {sortedOrders.map((order) => {
            const trackingCode = order.trackingCode?.trim();
            const trackingUrl = publicTrackingUrl(order.shippingTrackingUrl);
            return (
              <li key={order.id} className="border border-[var(--sf-color-border)]">
                <header className="grid gap-3 border-b border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-4 text-sm sm:grid-cols-2 sm:items-center lg:grid-cols-5">
                  <div>
                    <span className="block text-xs text-[var(--sf-color-subtle)]">شماره سفارش</span>
                    <span className="mt-1 block font-medium" dir="rtl">
                      {toPersianDigits(order.orderNumber)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-[var(--sf-color-subtle)]">تاریخ</span>
                    <span className="mt-1 block">{formatOrderDate(order.createdAt)}</span>
                  </div>
                  <div>
                    <span className="block text-xs text-[var(--sf-color-subtle)]">وضعیت</span>
                    <span className="mt-1 block font-medium">
                      {customerOrderStatusLabel(order)}
                    </span>
                  </div>
                  <div>
                    <span className="block text-xs text-[var(--sf-color-subtle)]">شیوه پرداخت</span>
                    <span className="mt-1 block font-medium">
                      {paymentMethodLabel(order.payment?.method)}
                    </span>
                  </div>
                  <div className="sm:text-left">
                    <span className="block text-xs text-[var(--sf-color-subtle)]">مبلغ کل</span>
                    <span className="mt-1 block font-medium">
                      {formatTomanPrice(order.grandTotalToman)}
                    </span>
                  </div>
                </header>

                <ul className="divide-y divide-[var(--sf-color-border)] px-4">
                  {order.items.map((item) => (
                    <li key={item.id} className="flex gap-4 py-4">
                      <CustomerOrderProductLink
                        slug={item.productSlug}
                        ariaLabel={`مشاهده ${toPersianDigits(item.productNameSnapshot)}`}
                        className="size-20 shrink-0 overflow-hidden bg-[var(--sf-color-surface)] sm:size-24"
                      >
                        <CatalogMedia
                          media={item.primaryMedia}
                          fallbackSrc={item.fallbackSrc}
                          alt={toPersianDigits(item.productNameSnapshot)}
                          sizes="(min-width: 640px) 96px, 80px"
                        />
                      </CustomerOrderProductLink>
                      <div className="min-w-0 flex-1 py-1">
                        <CustomerOrderProductLink slug={item.productSlug} className="font-medium">
                          {toPersianDigits(item.productNameSnapshot)}
                        </CustomerOrderProductLink>
                        <CustomerOrderItemDetails
                          item={item}
                          className="mt-2 text-xs leading-6 text-[var(--sf-color-muted)]"
                        />
                        <p className="mt-2 text-sm">{formatTomanPrice(item.lineTotalToman)}</p>
                      </div>
                    </li>
                  ))}
                </ul>

                <footer
                  className={`flex flex-wrap items-center gap-3 border-t border-[var(--sf-color-border)] px-4 py-3 text-sm ${
                    order.status === 'DELIVERED' ? 'justify-end' : 'justify-between'
                  }`}
                >
                  {order.status !== 'DELIVERED' ? (
                    order.shippingDeliveryType === 'COURIER' ? (
                      <p>{order.status === 'SHIPPED' ? 'ارسال از طریق پیک' : 'روش ارسال: پیک'}</p>
                    ) : trackingCode ? (
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                        <p>
                          کد رهگیری{' '}
                          <bdi className="font-medium" dir="ltr">
                            {toPersianDigits(trackingCode)}
                          </bdi>
                        </p>
                        {trackingUrl && (
                          <a
                            href={trackingUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline underline-offset-4"
                          >
                            استعلام وضعیت مرسوله
                          </a>
                        )}
                      </div>
                    ) : null
                  ) : null}
                  {(payable(order) || blocked.includes(order.id)) && (
                    <RetryOrderPaymentButton
                      orderId={order.id}
                      reservationExpiresAt={order.reservationExpiresAt}
                      onUnavailable={() => setBlocked((current) => [...current, order.id])}
                    />
                  )}
                  <Link
                    href={`/account/orders/${order.id}`}
                    className="border-b border-[var(--sf-color-border-strong)] font-medium hover:border-[var(--sf-color-ink)]"
                  >
                    مشاهده جزئیات سفارش
                  </Link>
                </footer>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
