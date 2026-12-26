import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  trackingPath,
  trackingStates,
  type ShipmentTrackingRow,
  type ShipmentTrackingView,
} from '@/lib/fulfillment/operations-reports-model';
import { formatPlanningDay } from '@/lib/orders/order-planning-model';
import { isAdminOrderChannel, orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { OperationsCopyButton } from './operations-copy-button';

const statuses: Record<string, { label: string; tone: BadgeTone }> = {
  PENDING: { label: 'در انتظار پردازش مرسوله', tone: 'neutral' },
  READY: { label: 'مرسوله آماده', tone: 'info' },
  HANDED_OVER: { label: 'تحویل به ارسال‌کننده', tone: 'info' },
  IN_TRANSIT: { label: 'در مسیر', tone: 'info' },
  FAILED: { label: 'ارسال ناموفق', tone: 'danger' },
  DELIVERED: { label: 'تحویل‌شده', tone: 'success' },
  CANCELLED: { label: 'لغوشده', tone: 'neutral' },
};

export function ShipmentTrackingReport({
  data,
  query,
}: {
  data: ShipmentTrackingView;
  query: string;
}) {
  const params = new URLSearchParams(query);
  const state = params.get('state') ?? 'active';
  const history = state === 'history' || state === 'delivered';
  const pages = Math.max(1, Math.ceil(data.total / data.pageSize));
  function href(values: Record<string, string>) {
    const next = new URLSearchParams(query);
    next.delete('page');
    for (const [key, value] of Object.entries(values)) next.set(key, value);
    return trackingPath + '?' + next;
  }
  const summaries = [
    ['در مسیر', 'in-transit', data.stats.inTransit],
    ['نیازمند پیگیری', 'follow-up', data.stats.followUp],
    ['تأخیر در تحویل', 'late', data.stats.late],
    ['تحویل‌شده', 'delivered', data.stats.delivered],
  ] as const;

  return (
    <div className="space-y-5">
      <section aria-label="خلاصه مرسولات" className="grid grid-cols-2 gap-2 md:grid-cols-4">
        {summaries.map(([label, key, count]) => (
          <ButtonLink
            key={key}
            href={href({ state: key })}
            variant={state === key ? 'secondary' : 'outline'}
            className="!justify-start !py-3"
            aria-current={state === key ? 'page' : undefined}
          >
            <span className="grid gap-0.5 text-start">
              <span className="text-xs">{label}</span>
              <span className="text-lg font-black">{formatAdminInteger(count)}</span>
            </span>
          </ButtonLink>
        ))}
      </section>
      <nav aria-label="نماهای پیگیری مرسولات" className="flex flex-wrap gap-2">
        <ButtonLink
          href={href({ state: 'active' })}
          variant={history ? 'ghost' : 'secondary'}
          aria-current={history ? undefined : 'page'}
        >
          پیگیری فعال
        </ButtonLink>
        <ButtonLink
          href={href({ state: 'history' })}
          variant={history ? 'secondary' : 'ghost'}
          aria-current={history ? 'page' : undefined}
        >
          تاریخچه مرسولات
        </ButtonLink>
      </nav>
      <form
        action={trackingPath}
        className="space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3"
      >
        <div className="flex flex-wrap items-end gap-2">
          <label className="grid min-w-[12rem] flex-1 gap-1.5 text-sm font-semibold">
            شماره سفارش یا کد رهگیری
            <Input name="q" defaultValue={params.get('q') ?? ''} maxLength={120} />
          </label>
          <Button type="submit" variant="outline">
            اعمال فیلتر
          </Button>
        </div>
        <details
          open={['method', 'channel', 'owner', 'from', 'to'].some((key) =>
            Boolean(params.get(key)),
          )}
        >
          <summary className="cursor-pointer text-sm font-semibold focus-visible:outline-[var(--admin-color-primary)]">
            فیلترهای تکمیلی
          </summary>
          <div className="mt-3 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-3">
            <div className="grid gap-1.5 text-sm font-semibold">
              <label htmlFor="tracking-state">وضعیت پیگیری</label>
              <Select
                id="tracking-state"
                name="state"
                defaultValue={state}
                options={trackingStates.map(([value, label]) => ({ value, label }))}
              />
            </div>
            <div className="grid gap-1.5 text-sm font-semibold">
              <label htmlFor="tracking-method">روش ارسال</label>
              <Select
                id="tracking-method"
                name="method"
                defaultValue={params.get('method') ?? ''}
                options={[
                  { value: '', label: 'همه روش‌ها' },
                  { value: 'POST', label: 'پست' },
                  { value: 'COURIER', label: 'پیک' },
                ]}
              />
            </div>
            <div className="grid gap-1.5 text-sm font-semibold">
              <label htmlFor="tracking-channel">کانال سفارش</label>
              <Select
                id="tracking-channel"
                name="channel"
                defaultValue={params.get('channel') ?? ''}
                options={[
                  { value: '', label: 'همه کانال‌ها' },
                  { value: 'SOCIAL', label: 'همه کانال‌های سوشال' },
                  ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
                ]}
              />
            </div>
            <DualCalendarPicker
              label="تاریخ ارسال از"
              name="from"
              kind="date"
              defaultValue={params.get('from') ?? ''}
            />
            <DualCalendarPicker
              label="تاریخ ارسال تا"
              name="to"
              kind="date"
              defaultValue={params.get('to') ?? ''}
            />
            <div className="grid gap-1.5 text-sm font-semibold">
              <label htmlFor="tracking-owner">مسئول ارسال</label>
              <Select
                id="tracking-owner"
                name="owner"
                defaultValue={params.get('owner') ?? ''}
                options={[
                  { value: '', label: 'همه مسئولان' },
                  ...data.staff.map(({ id, label }) => ({ value: id, label })),
                ]}
              />
            </div>
          </div>
        </details>
      </form>
      <section aria-label="فهرست مرسولات" className="space-y-3">
        <p className="text-sm text-[var(--admin-color-muted)]">
          {formatAdminInteger(data.total)} مرسوله
        </p>
        {!data.shipments.length && <Alert>مرسوله‌ای برای فیلترهای انتخاب‌شده وجود ندارد.</Alert>}
        <ul className="divide-y divide-[var(--admin-color-border)] rounded-xl border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] [&:not(:empty)]:border">
          {data.shipments.map((shipment) => (
            <TrackingRow key={shipment.orderId} shipment={shipment} />
          ))}
        </ul>
      </section>
      {pages > 1 && (
        <nav aria-label="صفحه‌بندی مرسولات" className="flex flex-wrap items-center gap-3 text-sm">
          {data.page > 1 && (
            <ButtonLink size="sm" variant="outline" href={href({ page: String(data.page - 1) })}>
              صفحه قبل
            </ButtonLink>
          )}
          <span>
            {formatAdminInteger(data.page)} از {formatAdminInteger(pages)}
          </span>
          {data.page < pages && (
            <ButtonLink size="sm" variant="outline" href={href({ page: String(data.page + 1) })}>
              صفحه بعد
            </ButtonLink>
          )}
        </nav>
      )}
    </div>
  );
}

function TrackingRow({ shipment }: { shipment: ShipmentTrackingRow }) {
  const status = statuses[shipment.status];
  const closed = shipment.status === 'DELIVERED' || shipment.status === 'CANCELLED';
  return (
    <li className="grid min-w-0 items-start gap-3 p-4 text-sm sm:grid-cols-2 xl:grid-cols-[minmax(8rem,1fr)_minmax(11rem,1.15fr)_minmax(7rem,.85fr)_minmax(10rem,1.2fr)_auto]">
      <div className="min-w-0 space-y-1">
        <bdi className="block break-all font-bold">{shipment.orderNumber}</bdi>
        <p className="break-words text-xs text-[var(--admin-color-muted)]">
          {isAdminOrderChannel(shipment.channel) && orderChannelLabels[shipment.channel]}
          {shipment.customer && ' · ' + shipment.customer}
        </p>
      </div>
      <div className="min-w-0 space-y-1">
        <p className="break-words font-semibold">{shipment.method}</p>
        <p className="text-xs text-[var(--admin-color-muted)]">
          {shipment.shippedAt
            ? 'ارسال ' + formatAdminDateTime(shipment.shippedAt)
            : 'تاریخ ارسال ثبت نشده'}
        </p>
        {shipment.deliveredAt && (
          <p className="text-xs text-[var(--admin-color-muted)]">
            تحویل {formatAdminDateTime(shipment.deliveredAt)}
          </p>
        )}
      </div>
      <div className="min-w-0 space-y-1">
        {shipment.trackingCode ? (
          <>
            <bdi className="block break-all" dir="ltr">
              {shipment.trackingCode}
            </bdi>
            <OperationsCopyButton value={shipment.trackingCode} label="کپی کد رهگیری" />
          </>
        ) : (
          <p className="text-xs text-[var(--admin-color-muted)]">کد رهگیری ثبت نشده</p>
        )}
      </div>
      <div className="space-y-1">
        <div className="flex flex-wrap gap-1">
          <Badge tone={status?.tone ?? 'neutral'}>{status?.label ?? 'وضعیت ثبت نشده'}</Badge>
          {shipment.late && <Badge tone="danger">تأخیر در تحویل</Badge>}
          {shipment.needsFollowUp && !shipment.late && <Badge tone="warning">نیازمند پیگیری</Badge>}
        </div>
        {!closed && (
          <p className="text-xs text-[var(--admin-color-muted)]">
            {shipment.expectedDay
              ? 'برآورد تحویل ' + formatPlanningDay(shipment.expectedDay)
              : 'برآورد تحویل ثبت نشده'}
          </p>
        )}
        {shipment.lastTrackingSyncAt && (
          <p className="text-xs text-[var(--admin-color-muted)]">
            آخرین همگام‌سازی {formatAdminDateTime(shipment.lastTrackingSyncAt)}
          </p>
        )}
      </div>
      <div className="flex flex-wrap gap-1.5">
        {!closed && (
          <ButtonLink size="sm" variant="outline" href={'/shipping?orderId=' + shipment.orderId}>
            مدیریت مرسوله
          </ButtonLink>
        )}
        <ButtonLink size="sm" variant="ghost" href={'/orders/' + shipment.orderId}>
          جزئیات سفارش
        </ButtonLink>
      </div>
    </li>
  );
}
