import Image from 'next/image';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  dailyPurchaseCopy,
  purchaseItemSpecification,
} from '@/lib/fulfillment/daily-purchase-copy';
import {
  purchasePath,
  purchaseWindows,
  type DailyPurchaseList,
} from '@/lib/fulfillment/operations-reports-model';
import { formatPlanningDay } from '@/lib/orders/order-planning-model';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { OperationsCopyButton, PrintPurchaseListButton } from './operations-copy-button';

export function DailyPurchaseListView({ data, query }: { data: DailyPurchaseList; query: string }) {
  const params = new URLSearchParams(query);
  const window = params.get('window') ?? 'day';
  const selectedSupplier = params.get('supplier') ?? '';
  const supplierOptions = data.suppliers.map(({ key, name }) => ({ value: key, label: name }));
  if (selectedSupplier && !supplierOptions.some(({ value }) => value === selectedSupplier))
    supplierOptions.push({ value: selectedSupplier, label: 'تأمین‌کنندهٔ انتخاب‌شده' });
  const dayLabel = formatPlanningDay(data.day);
  const period =
    window === 'unplanned' ? 'بدون برنامه' : window === 'before' ? 'پیش از ' + dayLabel : dayLabel;
  const number = formatAdminInteger;

  function forDay(day: string, exactDay = false) {
    const next = new URLSearchParams(query);
    next.set('day', day);
    if (exactDay) next.set('window', 'day');
    return purchasePath + '?' + next.toString();
  }

  const dayAt = (offset: number) =>
    new Date(Date.parse(data.day + 'T00:00:00Z') + offset * 86_400_000).toISOString().slice(0, 10);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <dl className="flex flex-wrap gap-2 text-sm">
          {(
            [
              ['تأمین‌کننده', data.supplierCount],
              ['ردیف کالا', data.itemCount],
              ['عدد', data.quantity],
            ] as const
          ).map(([label, count]) => (
            <div
              key={label}
              className="flex gap-2 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-3 py-2"
            >
              <dt className="order-2">{label}</dt>
              <dd className="font-black">{number(count)}</dd>
            </div>
          ))}
        </dl>
        {data.groups.length > 0 && (
          <div className="flex flex-wrap gap-2">
            <OperationsCopyButton
              value={dailyPurchaseCopy(data.groups, period)}
              label="کپی کل فهرست"
            />
            <PrintPurchaseListButton />
          </div>
        )}
      </div>
      <form
        action={purchasePath}
        className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-3 sm:grid-cols-2 xl:grid-cols-[1fr_1fr_1fr_1.4fr_auto]"
      >
        <DualCalendarPicker kind="date" name="day" label="تاریخ خرید" defaultValue={data.day} />
        <div className="grid gap-1.5 text-sm font-semibold">
          <label htmlFor="purchase-window">موعد تأمین</label>
          <Select
            id="purchase-window"
            name="window"
            defaultValue={window}
            options={purchaseWindows.map(([value, label]) => ({ value, label }))}
          />
        </div>
        <div className="grid gap-1.5 text-sm font-semibold">
          <label htmlFor="purchase-supplier">تأمین‌کننده</label>
          <Select
            id="purchase-supplier"
            name="supplier"
            defaultValue={selectedSupplier}
            options={[{ value: '', label: 'همهٔ تأمین‌کنندگان' }, ...supplierOptions]}
          />
        </div>
        <label className="grid gap-1.5 text-sm font-semibold">
          جست‌وجوی کالا یا سفارش
          <Input name="q" defaultValue={params.get('q') ?? ''} maxLength={120} />
        </label>
        <Button type="submit" variant="outline">
          اعمال فیلتر
        </Button>
      </form>
      {window !== 'unplanned' && (
        <nav aria-label="روز فهرست خرید" className="flex flex-wrap gap-2">
          {data.day > '2000-01-01' && (
            <ButtonLink href={forDay(dayAt(-1))} variant="ghost" size="sm">
              روز قبل
            </ButtonLink>
          )}
          <ButtonLink href={forDay(data.today, true)} variant="secondary" size="sm">
            امروز
          </ButtonLink>
          {data.day < '9999-12-31' && (
            <ButtonLink href={forDay(dayAt(1))} variant="ghost" size="sm">
              روز بعد
            </ButtonLink>
          )}
        </nav>
      )}
      <section aria-label="اقلام موردنیاز خرید" className="space-y-3">
        <p className="text-sm text-[var(--admin-color-muted)]">{period}</p>
        {!data.groups.length && (
          <Alert>برای فیلترهای انتخاب‌شده کالایی در انتظار تأمین نیست.</Alert>
        )}
        {data.groups.map((group) => (
          <section
            key={group.key}
            className="relative min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)]"
          >
            <details open>
              <summary className="cursor-pointer break-words px-4 py-3 font-bold focus-visible:outline-[var(--admin-color-primary)]">
                {group.name}{' '}
                <span className="mr-2 text-xs font-normal text-[var(--admin-color-muted)]">
                  {number(group.items.length)} ردیف
                </span>
              </summary>
              <ul className="divide-y divide-[var(--admin-color-border)] border-t border-[var(--admin-color-border)]">
                {group.items.map((item) => {
                  const spec = purchaseItemSpecification(item);
                  const late = item.orders.some(
                    ({ dueDay }) => dueDay !== null && dueDay < data.today,
                  );
                  const urgent = item.orders.some((order) => order.urgent);
                  return (
                    <li
                      key={item.key}
                      className="grid gap-2 p-3 sm:grid-cols-[minmax(10rem,1.2fr)_auto_minmax(12rem,1fr)] sm:items-center sm:gap-4"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        {item.imageUrl && (
                          <Image
                            src={item.imageUrl}
                            width={44}
                            height={44}
                            unoptimized
                            alt=""
                            className="size-11 shrink-0 rounded-md object-cover"
                          />
                        )}
                        <div className="min-w-0">
                          <p className="break-words text-sm font-bold">{item.name}</p>
                          {spec && (
                            <p className="break-words text-xs text-[var(--admin-color-muted)]">
                              {spec}
                            </p>
                          )}
                        </div>
                      </div>
                      <p className="text-sm font-semibold">{number(item.quantity)} عدد</p>
                      <div className="flex min-w-0 flex-wrap gap-1.5 text-xs">
                        {late && <Badge tone="danger">عقب‌افتاده</Badge>}
                        {urgent && <Badge tone="warning">فوری</Badge>}
                        {item.orders.map(({ orderId, orderNumber, quantity, dueDay }) => (
                          <ButtonLink
                            key={orderId}
                            href={'/orders/' + orderId}
                            size="sm"
                            variant="ghost"
                            title={dueDay ? 'موعد ' + formatPlanningDay(dueDay) : 'بدون موعد'}
                          >
                            <bdi>{orderNumber}</bdi> · {number(quantity)}
                          </ButtonLink>
                        ))}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </details>
            <div className="border-t border-[var(--admin-color-border)] p-2">
              <OperationsCopyButton
                value={dailyPurchaseCopy([group], period)}
                label={'کپی فهرست ' + group.name}
              />
            </div>
          </section>
        ))}
      </section>
      {data.groups.length > 0 && (
        <>
          <style>{`
            @media print {
              body:has([data-purchase-document]) :not([data-purchase-document], [data-purchase-document] *, :has([data-purchase-document])) {
                display: none !important;
              }
              body:has([data-purchase-document]) :has([data-purchase-document]) {
                display: block !important;
                position: static !important;
                width: auto !important;
                min-height: 0 !important;
                overflow: visible !important;
                margin: 0 !important;
                padding: 0 !important;
              }
              [data-purchase-document] li { break-inside: avoid; }
            }
          `}</style>
          <article data-purchase-document className="hidden bg-white p-3 text-black print:block">
            <h2 className="mb-3 text-lg font-bold">فهرست خرید · {period}</h2>
            {data.groups.map((group) => (
              <section key={group.key} className="mb-4">
                <h3 className="mb-1 font-bold">{group.name}</h3>
                <ul className="space-y-1 text-sm">
                  {group.items.map((item) => (
                    <li key={item.key}>
                      {item.name} {purchaseItemSpecification(item)} · {number(item.quantity)} عدد
                      <p className="text-xs">
                        {item.orders
                          .map((order) => order.orderNumber + ' (' + number(order.quantity) + ')')
                          .join('، ')}
                      </p>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </article>
        </>
      )}
    </div>
  );
}
