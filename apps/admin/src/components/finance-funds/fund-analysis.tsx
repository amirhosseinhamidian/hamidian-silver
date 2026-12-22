'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useState, type ReactNode } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { RateSource } from '@/components/market-rates/market-rates';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DonutChart } from '@/components/ui/donut-chart';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { dashboardRange } from '@/lib/finance/dashboard-period';
import type { DateRange } from '@/lib/finance/report-period';
import { requestFinanceResource } from '@/lib/finance/resource-client';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import {
  formatAdminDateTime,
  formatAdminInteger,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import { fundsEndpoint } from './finance-fund-form';
import { MovementDetail, type FundMovementAccess } from './fund-movement-actions';
import { exactAmount, unit } from './fund-movement-display';

type Schemas = components['schemas'];
type Overview = Schemas['FundOverviewDto'];
type HistoryPage = Schemas['FundHistoryPageDto'];
type HistoryEntry = Schemas['FundHistoryEntryDto'];
type Kind = Schemas['FundHistoryKind'];
type Value = Schemas['FundValueDto'];
const panel =
  'min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';
const colors = [
  'var(--admin-color-primary)',
  'var(--admin-color-success)',
  'var(--admin-color-warning)',
  'var(--admin-color-info)',
  'var(--admin-color-danger)',
];

const kinds: Record<Kind, string> = {
  ALLOCATION: 'تخصیص سود',
  DEPOSIT: 'واریز',
  WITHDRAW: 'برداشت',
  CONVERT: 'تبدیل',
  TRANSFER: 'انتقال',
  REVERSAL: 'سند جبرانی',
};
const formatDay = (value: string) =>
  toPersianDigits(formatCalendarDay(Date.parse(value), 'persian'));
const money = (value: string | null) => (value === null ? 'نامشخص' : exactAmount(value, 'تومان'));

export function FundAnalysis({
  children,
  fundId,
  version,
  access,
}: {
  children?: ReactNode;
  fundId?: string;
  version: number;
  access: FundMovementAccess;
}) {
  const [dates, setDates] = useState<DateRange>(() => dashboardRange('monthly', 0));
  const [fundFilter, setFundFilter] = useState('');
  const [kind, setKind] = useState('');
  const [page, setPage] = useState(1);
  const [retry, setRetry] = useState(0);
  const [summary, setSummary] = useState<{ key: string; result: Overview | null }>();
  const [activity, setActivity] = useState<{ key: string; result: HistoryPage | null }>();
  const valid = dates.from && dates.to && dates.from <= dates.to;
  const analysisQuery = new URLSearchParams({ ...dates, ...(fundId ? { fundId } : {}) }).toString();
  const selected = fundId || fundFilter;
  const historyQuery = new URLSearchParams({
    ...dates,
    ...(selected ? { fundId: selected } : {}),
    ...(kind ? { kind } : {}),
    page: String(page),
  }).toString();
  const overviewKey = analysisQuery + ':' + version + ':' + retry;
  const historyKey = historyQuery + ':' + version + ':' + retry;

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    void requestFinanceResource<Overview>(fundsEndpoint + '/overview?' + analysisQuery, {
      signal: controller.signal,
    })
      .then((result) => !controller.signal.aborted && setSummary({ key: overviewKey, result }))
      .catch(() => !controller.signal.aborted && setSummary({ key: overviewKey, result: null }));
    return () => controller.abort();
  }, [analysisQuery, overviewKey, valid]);

  useEffect(() => {
    if (!valid) return;
    const controller = new AbortController();
    void requestFinanceResource<HistoryPage>(fundsEndpoint + '/history?' + historyQuery, {
      signal: controller.signal,
    })
      .then((result) => !controller.signal.aborted && setActivity({ key: historyKey, result }))
      .catch(() => !controller.signal.aborted && setActivity({ key: historyKey, result: null }));
    return () => controller.abort();
  }, [historyQuery, historyKey, valid]);

  const report = summary?.key === overviewKey ? summary.result : undefined;
  const history = activity?.key === historyKey ? activity.result : undefined;

  function changeDates(range: DateRange) {
    setDates(range);
    setPage(1);
  }

  return (
    <div className="space-y-4">
      {report && <Summary value={report.current} />}
      {children}
      <section className={panel + ' space-y-3'}>
        <FinanceRangeFields label="بازهٔ روند و تاریخچه" value={dates} onChange={changeDates} />
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => changeDates(dashboardRange('monthly', 0))}
          >
            ماه جاری
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => changeDates(dashboardRange('quarterly', 0))}
          >
            فصل جاری
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => changeDates(dashboardRange('annual', 0))}
          >
            ۱۲ ماه اخیر
          </Button>
        </div>
        {!valid && <p role="alert">بازهٔ زمانی را کامل و به ترتیب وارد کنید.</p>}
        {(report === null || history === null) && (
          <p role="alert">
            خواندن اطلاعات ممکن نشد. تاریخ‌ها را بررسی کنید.{' '}
            <Button variant="outline" size="sm" onClick={() => setRetry(retry + 1)}>
              تلاش دوباره
            </Button>
          </p>
        )}
        {valid && (report === undefined || history === undefined) && (
          <p role="status">در حال دریافت اطلاعات صندوق…</p>
        )}
      </section>
      {report && <Trend report={report} />}
      <section className={panel + ' space-y-3'}>
        <h2 className="text-lg font-bold">تاریخچهٔ صندوق‌ها</h2>
        <div className="grid gap-2 sm:grid-cols-2">
          {!fundId && (
            <FormField id="fund-history-fund" label="صندوق">
              {(control) => (
                <Select
                  {...control}
                  value={fundFilter}
                  onValueChange={(value) => {
                    setFundFilter(value);
                    setPage(1);
                  }}
                  options={[
                    { value: '', label: 'همهٔ صندوق‌ها' },
                    ...(summary?.result?.funds ?? []).map(({ id, name }) => ({
                      value: id,
                      label: name,
                    })),
                  ]}
                />
              )}
            </FormField>
          )}
          <FormField id="fund-history-kind" label="نوع عملیات">
            {(control) => (
              <Select
                {...control}
                value={kind}
                onValueChange={(value) => {
                  setKind(value);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'همهٔ عملیات' },
                  ...Object.entries(kinds).map(([value, label]) => ({ value, label })),
                ]}
              />
            )}
          </FormField>
        </div>
        {history?.rows.length === 0 && <p>گردشی با این فیلترها ثبت نشده است.</p>}
        {history && history.rows.length > 0 && (
          <>
            <DataTable
              caption="گردش و تخصیص مصوب صندوق‌ها"
              rows={history.rows}
              getRowKey={(row) => row.id + ':' + row.fundId}
              columns={[
                { id: 'date', header: 'تاریخ', cell: (row) => formatDay(row.day) },
                { id: 'fund', header: 'صندوق', cell: (row) => row.fundName },
                { id: 'operation', header: 'عملیات', cell: (row) => kinds[row.kind] },
                {
                  id: 'quantity',
                  header: 'مقدار واقعی',
                  cell: (row) =>
                    row.asset && row.quantity ? exactAmount(row.quantity, unit(row.asset)) : '—',
                },
                { id: 'value', header: 'مبلغ ثبت‌شده', cell: (row) => money(row.amountToman) },
                {
                  id: 'details',
                  header: 'جزئیات',
                  cell: (row) => <HistoryDetails row={row} access={access} />,
                },
              ]}
            />
            {history.total > history.limit && (
              <nav aria-label="صفحه‌بندی تاریخچه" className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  صفحهٔ قبل
                </Button>
                <span>صفحهٔ {formatAdminInteger(page)}</span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page * history.limit >= history.total}
                  onClick={() => setPage(page + 1)}
                >
                  صفحهٔ بعد
                </Button>
              </nav>
            )}
          </>
        )}
      </section>
    </div>
  );
}

function Summary({ value }: { value: Value }) {
  return (
    <dl className="grid gap-3 md:grid-cols-3">
      <div className={panel}>
        <dt>ارزش روز دارایی‌ها</dt>
        <dd className="text-lg font-bold">{money(value.valueToman)}</dd>
        <dd className="text-sm">
          {value.valueUsd === null ? 'معادل دلاری نامشخص' : exactAmount(value.valueUsd, 'دلار')}
        </dd>
        {value.usdRate && (
          <dd className="text-xs">
            <RateSource source={value.usdRate.source} /> ·{' '}
            {formatAdminDateTime(value.usdRate.observedAt)}
          </dd>
        )}
      </div>
      <div className={panel}>
        <dt>خالص مبالغ تخصیص‌یافته</dt>
        <dd className="text-lg font-bold">{money(value.allocatedToman)}</dd>
        <dd className="text-xs">مبالغ مصوب در دفتر تخصیص</dd>
      </div>
      <div className={panel}>
        <dt>تغییر ارزش دارایی</dt>
        <dd className="text-lg font-bold">{money(value.changeToman)}</dd>
        <dd className="text-xs">اختلاف ارزش روز و بهای دارایی باقی‌مانده، جدا از سود عملیاتی</dd>
      </div>
    </dl>
  );
}

function Trend({ report }: { report: Overview }) {
  const [day, setDay] = useState('');
  const selected = report.trend.find((point) => point.day === day);
  const shown = selected ?? report.current;
  const positions = shown.positions.filter((position) => /[1-9]/.test(position.quantity));
  const graphData = report.trend.map((point) => ({
    key: point.day,
    label: formatDay(point.day),
    point,
  }));
  const chart = (key: 'valueToman' | 'allocatedToman') =>
    graphData.map(({ point, ...entry }) => ({
      ...entry,
      amount: point[key] === null ? null : BigInt(point[key]),
    }));

  return (
    <div className="space-y-3">
      <div className="grid gap-3 lg:grid-cols-2">
        <FinanceBars
          title="روند ارزش صندوق به تومان"
          entries={chart('valueToman')}
          format={(value) => money(String(value))}
        />
        <FinanceBars
          title="روند تخصیص‌های مصوب به تومان"
          entries={chart('allocatedToman')}
          format={(value) => money(String(value))}
        />
      </div>
      <section className={panel + ' space-y-3'}>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-lg font-bold">ترکیب دارایی و مبنای نرخ</h2>
          <FormField id="fund-valuation-day" label="زمان ارزش‌گذاری">
            {(control) => (
              <Select
                {...control}
                value={selected?.day ?? ''}
                onValueChange={setDay}
                options={[
                  { value: '', label: 'اکنون' },
                  ...graphData.map(({ key, label }) => ({ value: key, label })),
                ]}
              />
            )}
          </FormField>
        </div>
        {positions.length === 0 && <p className="text-sm">مانده‌ای در این تاریخ ثبت نشده است.</p>}
        {positions.length > 0 && (
          <>
            {shown.valueToman !== null && BigInt(shown.valueToman) > BigInt(0) && (
              <DonutChart
                title="ترکیب ارزش تومانی دارایی‌ها"
                centerLabel="تومان"
                segments={positions.map((item, index) => ({
                  label: unit(item.asset),
                  value: Number(item.marketValueToman),
                  color: colors[index % colors.length],
                }))}
              />
            )}
            <DataTable
              caption="مقدار واقعی دارایی و نرخ ارزش‌گذاری"
              rows={positions}
              getRowKey={(row) => row.asset}
              columns={[
                {
                  id: 'position',
                  header: 'مقدار واقعی',
                  cell: (row) => exactAmount(row.quantity, unit(row.asset)),
                },
                { id: 'value', header: 'ارزش معادل', cell: (row) => money(row.marketValueToman) },
                {
                  id: 'rate',
                  header: 'زمان و منبع نرخ',
                  cell: (row) =>
                    row.rate ? (
                      <>
                        <RateSource source={row.rate.source} /> ·{' '}
                        {formatAdminDateTime(row.rate.observedAt)} · {money(row.rate.amountToman)}
                        {row.rateStatus === 'STALE' && ' · قدیمی'}
                      </>
                    ) : row.asset === 'TOMAN' ? (
                      'تومان'
                    ) : (
                      'نرخ در دسترس نیست'
                    ),
                },
              ]}
            />
          </>
        )}
      </section>
    </div>
  );
}

function HistoryDetails({ row, access }: { row: HistoryEntry; access: FundMovementAccess }) {
  const [open, setOpen] = useState(false);
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button size="sm" variant="outline">
          مشاهده
        </Button>
      </DialogTrigger>
      <DialogContent title={kinds[row.kind]} description={row.fundName}>
        {open && row.movement && (
          <MovementDetail
            row={row.movement}
            base={fundsEndpoint + '/' + row.fundId + '/movements'}
            access={access}
            canReverse={false}
            onReversed={() => setOpen(false)}
          />
        )}
        {open && row.month && (
          <div className="space-y-2 text-sm">
            <p>دورهٔ سود {formatDay(row.month)}</p>
            <p>تخصیص مصوب {money(row.amountToman)}</p>
            <p>تاریخ تأیید {formatDay(row.day)}</p>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
