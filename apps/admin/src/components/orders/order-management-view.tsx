import Form from 'next/form';

import { OrderRow } from '@/components/orders/order-row';
import {
  orderStatusPresentation,
  paymentStatusPresentation,
} from '@/components/orders/order-status';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { SearchField } from '@/components/ui/filter-bar';
import { Select } from '@/components/ui/select';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { orderListHref, type OrderListFilters, type OrderOverview } from '@/lib/orders/orders-data';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type Props = {
  data: OrderOverview | null;
  filters: OrderListFilters;
  canUpdateStatus?: boolean;
  canReadFinance?: boolean;
};

const channelTabs = [
  { value: undefined, label: 'همهٔ سفارش‌ها' },
  { value: 'WEBSITE', label: 'سایت' },
  { value: 'SOCIAL', label: 'سوشال' },
] as const;

function OrderFilters({ filters }: { filters: OrderListFilters }) {
  const currentTab =
    filters.channel === 'WEBSITE' ? 'WEBSITE' : filters.channel ? 'SOCIAL' : undefined;
  return (
    <>
      <nav
        aria-label="گروه کانال سفارش"
        className="grid grid-cols-3 border-b border-[var(--admin-color-border)]"
      >
        {channelTabs.map(({ value, label }) => (
          <ButtonLink
            key={label}
            href={orderListHref({ ...filters, channel: value, page: undefined })}
            variant="ghost"
            aria-current={value === currentTab ? 'page' : undefined}
            className={
              value === currentTab
                ? 'rounded-none border-b-2 border-b-[var(--admin-color-primary)] text-[var(--admin-color-primary)]'
                : 'rounded-none'
            }
          >
            {label}
          </ButtonLink>
        ))}
      </nav>
      <Form
        action="/orders"
        className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3"
      >
        <div className="grid min-w-0 grid-cols-2 items-end gap-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]">
          <SearchField
            name="q"
            className="col-span-2 xl:col-span-1"
            aria-label="جستجوی سفارش"
            defaultValue={filters.q}
            maxLength={120}
            placeholder="شماره سفارش، مشتری، موبایل یا کالا"
          />
          <DualCalendarPicker
            kind="date"
            name="from"
            label="از تاریخ ثبت"
            defaultValue={filters.from}
          />
          <DualCalendarPicker
            kind="date"
            name="to"
            label="تا تاریخ ثبت"
            defaultValue={filters.to}
          />
          <div className="col-span-2 flex flex-wrap gap-2 xl:col-span-1">
            <Button type="submit">اعمال فیلتر</Button>
            {Object.values(filters).some(Boolean) && (
              <ButtonLink href="/orders" variant="ghost" size="sm">
                پاک‌کردن فیلترها
              </ButtonLink>
            )}
          </div>
        </div>
        <details className="mt-1">
          <summary className="w-fit cursor-pointer py-2 text-sm font-semibold">
            فیلترهای بیشتر
          </summary>
          <div className="mt-2 grid min-w-0 gap-2 sm:grid-cols-2 xl:grid-cols-5">
            <Select
              name="channel"
              aria-label="کانال سفارش"
              defaultValue={filters.channel ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ کانال‌ها' },
                { value: 'SOCIAL', label: 'همهٔ سوشال' },
                ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Select
              name="status"
              aria-label="وضعیت سفارش"
              defaultValue={filters.status ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ وضعیت‌های سفارش' },
                ...Object.entries(orderStatusPresentation).map(([value, item]) => ({
                  value,
                  label: item.label,
                })),
              ]}
            />
            <Select
              name="payment"
              aria-label="وضعیت پرداخت"
              defaultValue={filters.payment ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ پرداخت‌ها' },
                { value: 'NONE', label: 'بدون پرداخت' },
                { value: 'RECEIPT_REVIEW', label: 'رسید در انتظار تأیید' },
                ...Object.entries(paymentStatusPresentation).map(([value, item]) => ({
                  value,
                  label: item.label,
                })),
              ]}
            />
            <Select
              name="priority"
              aria-label="اولویت"
              defaultValue={filters.priority ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ اولویت‌ها' },
                { value: 'URGENT', label: 'فوری' },
                { value: 'NORMAL', label: 'عادی' },
              ]}
            />
            <Select
              name="focus"
              aria-label="نیازمند بررسی"
              defaultValue={filters.focus ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ سفارش‌ها' },
                { value: 'attention', label: 'نیازمند بررسی' },
              ]}
            />
          </div>
        </details>
      </Form>
    </>
  );
}

export function OrderManagementView({
  data,
  filters,
  canUpdateStatus = false,
  canReadFinance = false,
}: Props) {
  const current = orderListHref(filters);
  const lastPage = data ? Math.max(1, Math.ceil(data.stats.total / data.limit)) : 1;
  return (
    <div className="mt-4 min-w-0 space-y-4">
      {data && (
        <dl aria-label="آمار نتایج سفارش‌ها" className="grid grid-cols-2 gap-2 xl:grid-cols-4">
          {[
            ['کل سفارش‌ها', data.stats.total],
            ['در انتظار تأیید رسید', data.stats.awaitingReview],
            ['صف پردازش', data.stats.processing],
            ['ارسال‌شده', data.stats.shipped],
          ].map(([label, value]) => (
            <div
              key={label}
              className="flex min-w-0 items-center justify-between gap-2 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-3 py-2"
            >
              <dt className="text-xs font-semibold">{label}</dt>
              <dd className="text-base font-extrabold">{formatAdminInteger(Number(value))}</dd>
            </div>
          ))}
        </dl>
      )}
      <OrderFilters filters={filters} />
      {!data ? (
        <Alert tone="danger" title="دریافت سفارش‌ها ناموفق بود">
          <ButtonLink href={current} size="sm" variant="outline">
            تلاش دوباره
          </ButtonLink>
        </Alert>
      ) : !data.orders.length ? (
        <Alert tone="neutral" title="سفارشی پیدا نشد">
          کانال یا فیلترهای جستجو را تغییر دهید.
        </Alert>
      ) : (
        <section aria-label="فهرست سفارش‌ها" className="space-y-2">
          {data.orders.map((order) => (
            <OrderRow
              key={order.id}
              order={order}
              href={`/orders/${encodeURIComponent(order.id)}${current.slice('/orders'.length)}`}
              canUpdateStatus={canUpdateStatus}
              canReadFinance={canReadFinance}
            />
          ))}
        </section>
      )}
      {data && lastPage > 1 && (
        <nav
          aria-label="صفحه‌بندی سفارش‌ها"
          className="flex flex-wrap items-center justify-between gap-2"
        >
          <p className="text-xs">
            صفحه {formatAdminInteger(data.page)} از {formatAdminInteger(lastPage)}
          </p>
          <div className="flex gap-2">
            {data.page > 1 && (
              <ButtonLink
                size="sm"
                variant="outline"
                href={orderListHref({ ...filters, page: data.page - 1 })}
              >
                قبلی
              </ButtonLink>
            )}
            {data.page < lastPage && (
              <ButtonLink
                size="sm"
                variant="outline"
                href={orderListHref({ ...filters, page: data.page + 1 })}
              >
                بعدی
              </ButtonLink>
            )}
          </div>
        </nav>
      )}
    </div>
  );
}
