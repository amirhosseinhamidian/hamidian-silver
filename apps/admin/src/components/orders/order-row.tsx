'use client';

import Image from 'next/image';
import { useId, useState } from 'react';
import { OrderOperations } from '@/components/orders/order-operations';
import { OrderStatusBadge, PaymentStatusBadge } from '@/components/orders/order-status';
import { Badge } from '@/components/ui/badge';
import { ButtonLink, IconButton } from '@/components/ui/button';
import { formatPlanningDay } from '@/lib/orders/order-planning-model';
import {
  orderCardCustomer,
  orderChannelLabels,
  orderRequiresAttention,
  type AdminOrder,
} from '@/lib/orders/orders-model';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';

export function OrderRow({
  order,
  href,
  canUpdateStatus,
  canReadFinance,
}: {
  order: AdminOrder;
  href: string;
  canUpdateStatus: boolean;
  canReadFinance: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const panelId = useId();
  const customer = orderCardCustomer(
    order.customer.name,
    order.address?.recipientName,
    order.customer.phone,
  );
  return (
    <article className="min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-3 shadow-[var(--admin-shadow-sm)]">
      <div className="grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 py-2.5 xl:grid-cols-[minmax(8rem,1fr)_minmax(6rem,.9fr)_minmax(14rem,2fr)_auto]">
        <div className="min-w-0 space-y-0.5">
          <h3 className="text-sm font-extrabold wrap-anywhere">
            <bdi>{customer.title}</bdi>
          </h3>
          {customer.phone && (
            <p className="text-xs text-[var(--admin-color-muted)]">
              <bdi dir="ltr">{customer.phone}</bdi>
            </p>
          )}
        </div>
        <p className="col-start-1 row-start-2 xl:col-start-auto xl:row-start-auto">
          <time
            dateTime={order.socialOrderDate ?? order.createdAt}
            className="block text-sm leading-5 font-medium text-[var(--admin-color-muted)]"
          >
            {order.socialOrderDate
              ? formatPlanningDay(order.socialOrderDate)
              : formatAdminDateTime(order.createdAt)}
          </time>
        </p>
        <div className="col-span-2 flex min-w-0 flex-wrap gap-1.5 xl:col-span-1">
          {order.channel && <Badge tone="info">{orderChannelLabels[order.channel]}</Badge>}
          <OrderStatusBadge order={order} />
          <PaymentStatusBadge order={order} />
          {order.shippingPriority === 'URGENT' && <Badge tone="warning">فوری</Badge>}
          {orderRequiresAttention(order) && <Badge tone="danger">نیازمند بررسی</Badge>}
        </div>
        <div className="col-start-2 row-span-2 row-start-1 flex flex-col items-end gap-1 xl:col-start-auto xl:row-span-1 xl:row-start-auto xl:flex-row xl:items-center">
          <ButtonLink href={href} variant="outline" size="sm" prefetch={false}>
            مشاهده جزئیات
          </ButtonLink>
          <IconButton
            label={expanded ? 'بستن نمای سریع' : 'باز کردن نمای سریع'}
            variant="ghost"
            size="sm"
            aria-expanded={expanded}
            aria-controls={panelId}
            onClick={() => setExpanded(!expanded)}
          >
            <svg
              aria-hidden="true"
              viewBox="0 0 20 20"
              fill="none"
              className={expanded ? 'size-4 rotate-180' : 'size-4'}
            >
              <path
                d="m5 7.5 5 5 5-5"
                stroke="currentColor"
                strokeWidth="1.7"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </IconButton>
        </div>
      </div>
      <div id={panelId} hidden={!expanded}>
        {expanded && (
          <div className="space-y-3 border-t border-[var(--admin-color-border)] py-3 text-sm">
            <div className="flex flex-wrap gap-x-4 gap-y-2 text-xs text-[var(--admin-color-muted)]">
              <span>
                شماره سفارش{' '}
                <bdi className="font-semibold text-[var(--admin-color-ink)] wrap-anywhere">
                  {order.orderNumber}
                </bdi>
              </span>
              {order.shippingSelection && (
                <span>
                  {order.shippingSelection.carrierName}
                  {order.shippingSelection.pricingMode === 'COLLECT' ? ' · پس‌کرایه' : ''}
                </span>
              )}
              {canReadFinance && <strong>{formatAdminToman(order.grandTotalToman)}</strong>}
              {order.planning && (
                <span>
                  تأمین {formatPlanningDay(order.planning.supplyDay)} · ارسال{' '}
                  {formatPlanningDay(order.planning.dispatchDay)}
                </span>
              )}
            </div>
            <ul className="divide-y divide-[var(--admin-color-border)] rounded-lg bg-[var(--admin-color-surface-subtle)] px-2">
              {order.items.map((item) => (
                <li key={item.id} className="flex min-w-0 items-center gap-2 py-2">
                  {item.primaryMedia && (
                    <div className="relative size-9 shrink-0 overflow-hidden rounded-md">
                      <Image
                        src={item.primaryMedia.url}
                        alt=""
                        sizes="36px"
                        fill
                        unoptimized
                        className="object-cover"
                      />
                    </div>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="break-words font-semibold">{item.productName}</p>
                    <p className="break-words text-xs text-[var(--admin-color-muted)]">
                      {[item.sizeLabel ?? item.variantName, item.supplierName]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>
                  <span className="shrink-0 text-xs">{formatAdminInteger(item.quantity)} عدد</span>
                </li>
              ))}
            </ul>
            {canUpdateStatus && (
              <OrderOperations order={order} canUpdateStatus canCancel={false} quick />
            )}
          </div>
        )}
      </div>
    </article>
  );
}
