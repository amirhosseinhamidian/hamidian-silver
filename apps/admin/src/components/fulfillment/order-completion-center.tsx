'use client';

import { useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import type { DataTableColumn } from '@/components/ui/data-table';
import { ResponsiveDataView } from '@/components/ui/responsive-data-view';
import { SearchField } from '@/components/ui/filter-bar';
import { orderCardCustomer, type AdminOrder } from '@/lib/orders/orders-model';
import type { WorkflowPermissions } from '@/lib/fulfillment/order-workflow-model';
import { formatAdminDateTime, toAsciiDigits, toPersianDigits } from '@/lib/presentation/formatters';
import type { AdminShippingCarrier } from '@/lib/shipping/shipping-pricing-model';
import { OrderWorkflowDialog } from './order-workflow-dialog';

type Props = Readonly<{
  orders: readonly AdminOrder[];
  carriers: readonly AdminShippingCarrier[];
  failed: boolean;
  permissions: WorkflowPermissions;
}>;

const ORDER_STATUS: Record<AdminOrder['status'], { label: string; tone: BadgeTone }> = {
  PENDING_PAYMENT: { label: 'در انتظار پرداخت', tone: 'warning' },
  PAID: { label: 'پرداخت‌شده', tone: 'info' },
  PROCESSING: { label: 'در حال آماده‌سازی', tone: 'info' },
  SHIPPED: { label: 'ارسال‌شده', tone: 'warning' },
  DELIVERED: { label: 'تحویل‌شده', tone: 'success' },
  CANCELLED: { label: 'لغوشده', tone: 'danger' },
  EXPIRED: { label: 'منقضی‌شده', tone: 'neutral' },
};

export function OrderCompletionCenter({ orders, carriers, failed, permissions }: Props) {
  const [query, setQuery] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const needle = toAsciiDigits(query).trim().toLocaleLowerCase('fa');
  const filtered = orders.filter((order) => {
    if (
      order.payment?.status !== 'PAID' ||
      !['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status)
    )
      return false;
    return (
      !needle ||
      [
        order.orderNumber,
        order.customer.name ?? '',
        order.customer.phone,
        ...order.items.flatMap((item) => [item.productName, item.sku]),
      ].some((value) => toAsciiDigits(value).toLocaleLowerCase('fa').includes(needle))
    );
  });

  function openOrder(orderId: string, source: HTMLButtonElement) {
    trigger.current = source;
    setSelectedOrderId(orderId);
  }

  const columns: readonly DataTableColumn<AdminOrder>[] = [
    {
      id: 'order',
      header: 'سفارش',
      cell: (order) => (
        <div>
          <p className="font-bold">{toPersianDigits(order.orderNumber)}</p>
          <p className="mt-1 text-xs text-[var(--admin-color-muted)]">
            {
              orderCardCustomer(
                order.customer.name,
                order.address?.recipientName,
                order.customer.phone,
              ).title
            }
          </p>
        </div>
      ),
    },
    {
      id: 'status',
      header: 'وضعیت',
      cell: (order) => {
        const item = ORDER_STATUS[order.status];
        return <Badge tone={item.tone}>{item.label}</Badge>;
      },
    },
    {
      id: 'updated',
      header: 'آخرین تغییر',
      visibility: 'lg',
      cell: (order) => formatAdminDateTime(order.updatedAt),
    },
    {
      id: 'action',
      header: 'عملیات',
      align: 'end',
      cell: (order) => (
        <div className="flex flex-wrap justify-end gap-2">
          <ButtonLink href={`/orders/${encodeURIComponent(order.id)}`} variant="outline" size="sm">
            مشاهده جزئیات
          </ButtonLink>
          <Button size="sm" onClick={(event) => openOrder(order.id, event.currentTarget)}>
            مدیریت سفارش
          </Button>
        </div>
      ),
    },
  ];

  return (
    <section aria-labelledby="order-completion-heading" className="space-y-4">
      <div>
        <h2
          id="order-completion-heading"
          ref={heading}
          tabIndex={-1}
          className="text-lg font-black"
        >
          مرکز مدیریت سفارش
        </h2>
        <p className="mt-1 text-xs leading-6 text-[var(--admin-color-muted)]">
          تمام مراحل آماده‌سازی، آبکاری، ساخت مرسوله، ارسال و تحویل را از همین بخش انجام دهید.
        </p>
      </div>
      {failed ? (
        <Alert tone="danger">
          اطلاعات تکمیلی بعضی سفارش‌ها دریافت نشد؛ صفحه را تازه‌سازی کنید.
        </Alert>
      ) : null}
      <SearchField
        aria-label="جستجوی سفارش برای تکمیل"
        value={query}
        placeholder="شماره سفارش، مشتری یا محصول"
        onChange={(event) => setQuery(toPersianDigits(event.target.value))}
      />
      <ResponsiveDataView
        caption="سفارش‌های در جریان تکمیل"
        mobileLabel="کارت‌های تکمیل سفارش"
        columns={columns}
        rows={filtered}
        getRowKey={(order) => order.id}
        emptyTitle="سفارش فعالی برای تکمیل وجود ندارد"
        renderMobileCard={(order) => (
          <Card>
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="font-bold">{toPersianDigits(order.orderNumber)}</p>
                <p className="mt-1 text-xs text-[var(--admin-color-muted)]">
                  {
                    orderCardCustomer(
                      order.customer.name,
                      order.address?.recipientName,
                      order.customer.phone,
                    ).title
                  }
                </p>
              </div>
              <Badge tone={ORDER_STATUS[order.status].tone}>
                {ORDER_STATUS[order.status].label}
              </Badge>
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <ButtonLink
                href={`/orders/${encodeURIComponent(order.id)}`}
                variant="outline"
                size="sm"
              >
                مشاهده جزئیات
              </ButtonLink>
              <Button size="sm" onClick={(event) => openOrder(order.id, event.currentTarget)}>
                مدیریت سفارش
              </Button>
            </div>
          </Card>
        )}
      />

      {selectedOrderId && (
        <OrderWorkflowDialog
          key={selectedOrderId}
          orderId={selectedOrderId}
          carriers={carriers}
          permissions={permissions}
          onClose={() => setSelectedOrderId(null)}
          restoreFocus={() =>
            (trigger.current?.isConnected ? trigger.current : heading.current)?.focus()
          }
        />
      )}
    </section>
  );
}
