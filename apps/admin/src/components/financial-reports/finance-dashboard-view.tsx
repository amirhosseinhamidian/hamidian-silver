'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import {
  dashboardMoney,
  dashboardPresets,
  dashboardRange,
  dashboardYears,
  type DashboardPreset,
} from '@/lib/finance/dashboard-period';
import { toman } from '@/lib/finance/report-money';
import { persianDay, rangeLabel, validRange, type DateRange } from '@/lib/finance/report-period';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type Dashboard = components['schemas']['FinanceDashboardDto'];
type Metric = { label: string; value: string | null; status?: string };
const panel =
  'min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';
const intervals = { DAY: 'روزانه', WEEK: 'هفتگی', MONTH: 'ماهانه' };
const palette = ['var(--admin-color-primary)', 'var(--admin-color-success)'];

export function FinanceDashboardView() {
  const [preset, setPreset] = useState<DashboardPreset>('monthly');
  const [offset, setOffset] = useState(0);
  const [custom, setCustom] = useState<DateRange>(() => dashboardRange('monthly', 0));
  const [revision, retry] = useState(0);
  const [details, showDetails] = useState<{ title: string; metrics: Metric[] }>();
  const range = preset === 'custom' ? custom : dashboardRange(preset, offset);
  const valid = validRange(range) && range.to <= dashboardRange('monthly', 0).to;
  const resource = useFinanceResource<Dashboard>(
    valid ? `/api/finance/period-accounting/dashboard?${new URLSearchParams(range)}` : null,
    revision,
  );
  const navigable = preset === 'weekly' || preset === 'monthly' || preset === 'quarterly';

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">داشبورد مالی</h1>
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm font-semibold">
          <Link className="underline" href="/finance?view=period">
            محاسبات و بستن دوره
          </Link>
          <Link className="underline" href="/finance/reports">
            گزارش‌ها و اسناد مالی
          </Link>
          <Link className="underline" href="/finance?view=legacy">
            گزارش‌های مالی موجود
          </Link>
        </div>
      </header>
      <section aria-label="فیلتر زمانی داشبورد" className={panel}>
        <div className="flex flex-wrap items-center gap-3">
          <Select
            aria-label="بازهٔ زمانی داشبورد"
            className="sm:w-52"
            value={preset}
            options={dashboardPresets.map(([value, label]) => ({ value, label }))}
            onValueChange={(value) => {
              if (value === 'custom' && valid) setCustom(range);
              setPreset(value as DashboardPreset);
              setOffset(0);
            }}
          />
          {navigable && (
            <>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setOffset(offset - 1)}
                disabled={offset <= -600}
              >
                دورهٔ قبلی
              </Button>
              <Button
                variant="outline"
                size="sm"
                onClick={() => setOffset(offset + 1)}
                disabled={offset === 0}
              >
                دورهٔ بعدی
              </Button>
            </>
          )}
          {preset === 'year' && (
            <Select
              aria-label="سال شمسی"
              className="sm:w-36"
              value={String(offset)}
              onValueChange={(value) => setOffset(Number(value))}
              options={dashboardYears().map(({ value, year }) => ({
                value,
                label: new Intl.NumberFormat('fa-IR', { useGrouping: false }).format(year),
              }))}
            />
          )}
          {valid && (
            <p className="text-sm" role="status">
              {rangeLabel(range)}
            </p>
          )}
        </div>
        {preset === 'custom' && (
          <div className="mt-3">
            <FinanceRangeFields label="بازهٔ دلخواه" value={custom} onChange={setCustom} />
          </div>
        )}
        {!valid && (
          <p role="alert" className="mt-2 text-sm">
            بازهٔ معتبر تا امروز، با حداکثر ۳۶۷ روز، انتخاب کنید.
          </p>
        )}
      </section>
      {resource.loading && <p role="status">در حال دریافت داشبورد مالی…</p>}
      {resource.error && (
        <div role="alert" className={panel}>
          <p>{resource.error}</p>
          <Button variant="outline" className="mt-2" onClick={() => retry(revision + 1)}>
            تلاش دوباره
          </Button>
        </div>
      )}
      {resource.value && (
        <DashboardContent
          data={resource.value}
          onDetails={(title, metrics) => showDetails({ title, metrics })}
        />
      )}
      <Dialog
        open={!!details}
        onOpenChange={(open) => {
          if (!open) showDetails(undefined);
        }}
      >
        {details && (
          <DialogContent title={details.title}>
            <dl className="space-y-3">
              {details.metrics.map(({ label, value, status }) => (
                <div
                  key={label}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-color-border)] pb-2"
                >
                  <dt>{label}</dt>
                  <dd className="font-semibold">
                    {value === null ? 'نامشخص' : toman(value)}
                    {status && ` · ${status}`}
                  </dd>
                </div>
              ))}
            </dl>
          </DialogContent>
        )}
      </Dialog>
    </main>
  );
}

function DashboardContent({
  data,
  onDetails,
}: {
  data: Dashboard;
  onDetails: (title: string, metrics: Metric[]) => void;
}) {
  const { report, trend, activity } = data;
  const { total } = report;
  const sales = BigInt(report.salesToman) + BigInt(report.shippingToman);
  const profit = data.beforeTax;
  const cards: Metric[] = [
    {
      label: 'فروش تحقق‌یافته و درآمد حمل',
      value: trend.some((point) => point.salesToman !== null) ? String(sales) : null,
      status: trend.some((point) => point.salesToman !== null)
        ? undefined
        : 'فاقد ثبت فروش در این بازه',
    },
    {
      label: 'بهای خرید مستند',
      value: total.knownCostToman,
      status: report.checks.some(
        ({ code, count }) =>
          (code === 'SUPPLIER_COST' ||
            code === 'PURCHASE_REVIEW' ||
            code === 'ITEM_SOURCE' ||
            code === 'DEDICATED_COST') &&
          count > 0,
      )
        ? 'پوشش ناقص'
        : undefined,
    },
    { label: 'هزینهٔ عملیاتی ثبت‌شده', value: total.operatingExpenseToman },
    {
      label: 'سود پیش از مالیات',
      value: profit.amountToman,
      status:
        profit.quality === 'ESTIMATED'
          ? 'تخمینی'
          : profit.quality === 'INCOMPLETE'
            ? 'پوشش ناقص'
            : undefined,
    },
  ];
  if (!data.hasData)
    return (
      <p className={panel} role="status">
        برای این بازه دادهٔ مالی ثبت نشده است.
      </p>
    );
  const cash = [
    { label: 'ورود وجه', value: report.cashInToman },
    { label: 'خروج وجه', value: report.cashOutToman },
    {
      label: 'خالص جریان نقدی',
      value: String(BigInt(report.cashInToman) - BigInt(report.cashOutToman)),
    },
    { label: 'دریافت از مشتری', value: report.customerReceiptsToman },
    { label: 'بازپرداخت به مشتری', value: report.customerRefundsToman },
  ];
  const cost = [
    { key: 'cost', label: 'بهای خرید مستند', amount: BigInt(total.knownCostToman) },
    { key: 'ops', label: 'هزینهٔ عملیاتی', amount: BigInt(total.operatingExpenseToman) },
    { key: 'estimate', label: 'برآورد مصوب بها', amount: BigInt(total.estimatedCostToman) },
  ].filter(({ amount }) => amount !== BigInt(0));
  const channels = report.channels
    .filter(({ netRevenueToman }) => netRevenueToman !== '0')
    .map((row) => ({
      key: row.channel,
      label:
        row.channel === 'UNALLOCATED'
          ? 'کانال نامشخص'
          : (orderChannelLabels[row.channel as keyof typeof orderChannelLabels] ?? row.channel),
      amount: BigInt(row.netRevenueToman),
    }));
  const barsDetails = (title: string, rows: typeof channels) =>
    rows.length ? (
      <Button
        variant="outline"
        size="sm"
        onClick={() =>
          onDetails(
            title,
            rows.map(({ label, amount }) => ({ label, value: String(amount) })),
          )
        }
      >
        مبالغ دقیق
      </Button>
    ) : null;
  return (
    <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((item) => (
          <button
            key={item.label}
            type="button"
            className={`${panel} space-y-2 text-start hover:bg-[var(--admin-color-surface-muted)]`}
            onClick={() => onDetails(item.label, [item])}
          >
            <span className="block text-sm font-semibold">{item.label}</span>
            <strong className="block text-lg">
              {item.value === null ? 'نامشخص' : dashboardMoney(item.value)}
            </strong>
            {item.status && (
              <span className="block text-xs text-[var(--admin-color-muted)]">{item.status}</span>
            )}
          </button>
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Trend data={data} onDetails={onDetails} />
        <FinanceBars
          title="ترکیب بها و هزینه"
          entries={cost}
          format={dashboardMoney}
          action={barsDetails('جزئیات بها و هزینه', cost)}
        />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <FinanceBars
          title="فروش و درآمد حمل به تفکیک کانال"
          entries={channels}
          format={dashboardMoney}
          action={barsDetails('جزئیات فروش و درآمد حمل کانال‌ها', channels)}
        />
        <section className={panel}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-bold">گردش نقدینگی</h2>
            <Button
              variant="outline"
              size="sm"
              onClick={() => onDetails('جزئیات گردش نقدینگی', cash)}
            >
              مبالغ دقیق
            </Button>
          </div>
          <dl className="mt-3 space-y-2">
            {cash.map(({ label, value }) => (
              <div
                key={label}
                className="flex flex-wrap justify-between gap-2 border-b border-[var(--admin-color-border)] pb-1.5 text-sm"
              >
                <dt>{label}</dt>
                <dd className="font-semibold">{dashboardMoney(value)}</dd>
              </div>
            ))}
          </dl>
        </section>
      </div>
      <section className="space-y-2">
        <h2 className="font-bold">آخرین گردش‌های مالی در بازه</h2>
        <DataTable
          caption="آخرین گردش‌های مالی در بازه"
          rows={activity}
          getRowKey={(row) => `${row.source}:${row.id}`}
          columns={[
            { id: 'day', header: 'تاریخ', cell: (row) => persianDay(row.day) },
            { id: 'title', header: 'عنوان', cell: (row) => row.title },
            { id: 'amount', header: 'مبلغ', cell: (row) => dashboardMoney(row.amountToman) },
            {
              id: 'details',
              header: 'جزئیات',
              cell: (row) => (
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() =>
                    onDetails(row.title, [{ label: 'مبلغ گردش', value: row.amountToman }])
                  }
                >
                  مبلغ دقیق
                </Button>
              ),
            },
          ]}
        />
      </section>
    </>
  );
}

function Trend({
  data,
  onDetails,
}: {
  data: Dashboard;
  onDetails: (title: string, metrics: Metric[]) => void;
}) {
  const values = data.trend
    .flatMap(({ salesToman, beforeTax }) => [salesToman, beforeTax.amountToman])
    .filter((value): value is string => value !== null)
    .map(BigInt);
  const max = values.reduce((highest, value) => {
    const absolute = value < BigInt(0) ? -value : value;
    return absolute > highest ? absolute : highest;
  }, BigInt(1));
  return (
    <section aria-label="روند فروش و سود" className={panel}>
      <h2 className="font-bold">روند فروش و سود</h2>
      <p className="mt-1 text-xs text-[var(--admin-color-muted)]">
        {intervals[data.interval]} · میلیون تومان
      </p>
      <ul className="mt-3 flex flex-wrap gap-3 text-xs">
        {['فروش و درآمد حمل', 'سود پیش از مالیات'].map((label, index) => (
          <li key={label} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="size-2 rounded"
              style={{ backgroundColor: palette[index] }}
            />
            {label}
          </li>
        ))}
      </ul>
      {!values.length ? (
        <p className="mt-4 text-sm">در این بازه داده‌ای برای روند ثبت نشده است.</p>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-label="نمودار قابل پیمایش روند فروش و سود"
          className="mt-3 overflow-x-auto"
        >
          <ol className="flex min-w-full gap-1.5">
            {data.trend.map((point) => {
              const metrics: Metric[] = [
                { label: 'فروش و درآمد حمل', value: point.salesToman },
                {
                  label: 'سود پیش از مالیات',
                  value: point.beforeTax.amountToman,
                  status: point.beforeTax.quality === 'ESTIMATED' ? 'تخمینی' : undefined,
                },
              ];
              const label = rangeLabel(point);
              return (
                <li key={point.from} className="min-w-14 flex-1">
                  <button
                    type="button"
                    className="w-full rounded border border-transparent px-1 hover:border-[var(--admin-color-border)]"
                    aria-label={`${label}، ${metrics.map(({ label, value }) => `${label} ${value === null ? 'نامشخص' : dashboardMoney(value)}`).join('، ')}`}
                    onClick={() => onDetails(label, metrics)}
                  >
                    <span aria-hidden="true" className="relative flex h-32 justify-center gap-1">
                      <span className="absolute inset-x-0 top-1/2 border-t border-[var(--admin-color-border)]" />
                      {metrics.map(({ label, value }, index) => {
                        const amount = value === null ? null : BigInt(value);
                        if (amount === null)
                          return (
                            <span key={label} className="w-2 self-center text-xs">
                              ·
                            </span>
                          );
                        const absolute = amount < BigInt(0) ? -amount : amount;
                        return (
                          <span key={label} className="relative w-2">
                            <span
                              className="absolute inset-x-0 min-h-px rounded"
                              style={{
                                backgroundColor: palette[index],
                                height: `${Number((absolute * BigInt(5000)) / max) / 100}%`,
                                ...(amount < BigInt(0) ? { top: '50%' } : { bottom: '50%' }),
                              }}
                            />
                          </span>
                        );
                      })}
                    </span>
                    <span className="block whitespace-nowrap text-[0.68rem]">
                      {persianDay(point.from)}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </div>
      )}
      {data.trend.some((point) => point.beforeTax.amountToman === null) && (
        <p className="mt-3 text-xs text-[var(--admin-color-muted)]">
          سود برای ماه‌های کامل با پوشش کافی نمایش داده می‌شود.
        </p>
      )}
      {data.report.openOrderCount > 0 && (
        <p className="mt-2 text-xs">{formatAdminInteger(data.report.openOrderCount)} سفارش باز</p>
      )}
    </section>
  );
}
