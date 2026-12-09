'use client';

import type { components, operations } from '@hamidian/contracts';
import { useEffect, useState } from 'react';
import { CampaignReportPeriod } from '@/components/growth/campaign-report-period';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { Select } from '@/components/ui/select';
import { parseGrowthFilters } from '@/lib/growth/growth-report';
import { formatAdminInteger as number, formatAdminToman } from '@/lib/presentation/formatters';

type Report = components['schemas']['GiftPerformanceDto'];
type Settings = components['schemas']['AdminGiftFinderSettingsDto'];
type Query = NonNullable<
  operations['GrowthAttributionController_readGiftPerformance_v1']['parameters']['query']
>;
type Dimension = NonNullable<Query['dimension']>;
type Filters = {
  from: string;
  to: string;
  entrySource: string;
  device: string;
  dimension: Dimension;
  page: number;
};

const sourceLabels: Record<string, string> = {
  direct: 'مستقیم',
  homepage: 'صفحهٔ اصلی',
  'desktop-menu': 'هدر دسکتاپ',
  'mobile-menu': 'منوی موبایل',
  catalog: 'صفحهٔ محصولات',
  'empty-search': 'جست‌وجوی بی‌نتیجه',
  footer: 'فوتر',
  article: 'دانستنی‌ها',
  'quick-route': 'مسیر سریع',
};
const dimensions: Record<Dimension, string> = {
  entrySource: 'منبع ورود',
  preset: 'مسیر سریع',
  recipient: 'گیرنده',
  occasion: 'مناسبت',
  budgetBand: 'سقف بودجهٔ انتخابی',
  category: 'دسته',
  style: 'سبک',
};
const budgetLabels: Record<string, string> = {
  open: 'بدون سقف',
  'under-3m': 'کمتر از ۳ میلیون تومان',
  '3m-to-5m': '۳ تا کمتر از ۵ میلیون تومان',
  '5m-to-10m': '۵ تا کمتر از ۱۰ میلیون تومان',
  'over-10m': '۱۰ میلیون تومان و بیشتر',
};
const presetLabels: Record<string, string> = {
  mother: 'هدیه برای مادر',
  partner: 'هدیه برای همسر یا پارتنر',
  birthday: 'هدیهٔ تولد',
  economical: 'هدیهٔ اقتصادی',
};
const stageNames = ['گیرنده و مناسبت', 'بودجه', 'نوع هدیه و سلیقه'];
const sessionStages = [
  ['visits', 'ورود به راهنما'],
  ['startedVisits', 'شروع انتخاب هدیه'],
  ['resultVisits', 'دریافت پیشنهاد'],
  ['productVisits', 'کلیک روی محصول'],
  ['productViewVisits', 'مشاهدهٔ محصول'],
  ['cartVisits', 'افزودن به سبد'],
  ['checkoutVisits', 'شروع تسویه'],
] as const satisfies readonly [keyof Report['counts'], string][];
const sessionChartTitle = 'نشست‌ها در مسیر هدیه‌یاب';
const percentage = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 1 });
const cell = 'border-b border-[var(--admin-color-border)] px-3 py-2 text-start';
const selectOptions = (labels: Record<string, string>) =>
  Object.entries(labels).map(([value, label]) => ({ value, label }));

function rate(numerator: number, denominator: number) {
  return denominator ? percentage.format(numerator / denominator) : 'دادهٔ کافی نیست';
}

function GiftSessionChart({ counts }: { counts: Report['counts'] }) {
  const largest = Math.max(...sessionStages.map(([key]) => counts[key]));
  if (largest <= 0) return null;

  return (
    <Card
      title={sessionChartTitle}
      description="هر میله شمار نشست‌های یکتای همان مرحله را در بازهٔ انتخابی نشان می‌دهد. نشست‌ها ممکن است از بعضی مراحل عبور کنند."
    >
      <ol role="list" aria-label={sessionChartTitle} className="space-y-2">
        {sessionStages.map(([key, label]) => (
          <li
            key={key}
            className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-2 rounded-lg bg-[var(--admin-color-surface-subtle)] px-3 py-2.5 sm:grid-cols-[10rem_minmax(0,1fr)_4rem]"
          >
            <span className="text-sm font-medium">{label}</span>
            <span className="text-end text-sm font-bold tabular-nums sm:order-last">
              {number(counts[key])}
            </span>
            <div
              aria-hidden="true"
              className="col-span-2 h-2 overflow-hidden rounded-full bg-[var(--admin-color-border)] sm:col-span-1"
            >
              <div
                className="h-full rounded-full bg-[var(--admin-color-primary)]"
                style={{ width: `${(100 * counts[key]) / largest}%` }}
              />
            </div>
          </li>
        ))}
      </ol>
    </Card>
  );
}

function breakdownLabel(dimension: Dimension, value: string, settings: Settings) {
  if (dimension === 'entrySource') return sourceLabels[value] ?? 'منبع نامشخص';
  if (dimension === 'budgetBand') return budgetLabels[value] ?? 'بازهٔ نامشخص';
  if (dimension === 'preset')
    return (
      settings.configuration.presets?.find(({ slug }) => slug === value)?.title ??
      presetLabels[value] ??
      'مسیر غیرفعال یا حذف‌شده'
    );
  const options = settings.availableOptions[dimension];
  return (
    options.find(
      (option) => (dimension === 'category' ? option.categoryId : option.value) === value,
    )?.label ?? 'گزینهٔ غیرفعال یا حذف‌شده'
  );
}

export function GiftPerformanceView({ settings }: { settings: Settings }) {
  const [filters, setFilters] = useState<Filters>(() => {
    const { from, to } = parseGrowthFilters({});
    return { from, to, entrySource: '', device: '', dimension: 'entrySource', page: 1 };
  });
  const [response, setResponse] = useState<{ filters: Filters; data?: Report; error?: string }>();
  useEffect(() => {
    const controller = new AbortController();
    const query = new URLSearchParams({
      from: filters.from,
      to: filters.to,
      dimension: filters.dimension,
      page: String(filters.page),
    });
    if (filters.entrySource) query.set('entrySource', filters.entrySource);
    if (filters.device) query.set('device', filters.device);
    void fetch(`/api/site-settings/gift-finder/performance?${query}`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (result) => {
        if (result.status === 403) throw new Error('دسترسی مشاهدهٔ گزارش عملکرد را ندارید.');
        if (result.status === 400) throw new Error('بازهٔ تاریخ یا فیلتر گزارش معتبر نیست.');
        if (!result.ok) throw new Error('بارگذاری گزارش عملکرد انجام نشد.');
        const data = (await result.json()) as Report;
        if (!controller.signal.aborted) setResponse({ filters, data });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setResponse({
            filters,
            error: error instanceof Error ? error.message : 'بارگذاری گزارش عملکرد انجام نشد.',
          });
      });
    return () => controller.abort();
  }, [filters]);

  const current = response?.filters === filters ? response : undefined;
  const report = current?.data;
  const counts = report?.counts;
  const last = report ? Math.max(1, Math.ceil(report.total / report.limit)) : 1;
  const shown =
    counts &&
    ([
      ['نمایش ورودی', counts.views],
      ['کلیک ورود', counts.entryClicks],
      ['ورود ثبت‌شده', counts.entries],
      ['جلسهٔ واردشده', counts.visits],
      ['جلسهٔ شروع ابزار', counts.startedVisits],
      ['جلسهٔ دریافت پیشنهاد', counts.resultVisits],
      ['جلسهٔ بدون نتیجه', counts.emptyVisits],
      ['جلسهٔ ویرایش', counts.editedVisits],
      ['کلیک محصول', counts.productClicks],
      ['جلسهٔ کلیک محصول', counts.productVisits],
      ['جلسهٔ مشاهدهٔ محصول', counts.productViewVisits],
      ['جلسهٔ افزودن به سبد', counts.cartVisits],
      ['جلسهٔ شروع تسویه', counts.checkoutVisits],
      ['خرید تأییدشده', counts.confirmedOrders],
      ['سفارش لغوشده', counts.cancelledOrders],
      ['مرجوعی دریافت‌شده', counts.receivedReturns],
      ['وصول منتسب', formatAdminToman(counts.collectedToman)],
      ['بازپرداخت تأییدشده', formatAdminToman(counts.refundedToman)],
      ['وصول خالص منتسب', formatAdminToman(counts.netToman)],
    ] as const);

  return (
    <div className="space-y-4">
      <Card
        title="عملکرد راهنمای انتخاب هدیه"
        description="تاریخ‌های ابتدا و انتها بر اساس روز تهران هستند."
      >
        <CampaignReportPeriod
          path="/gift-finder"
          from={filters.from}
          to={filters.to}
          onValidSubmit={(values) =>
            setFilters({
              from: String(values.get('from')),
              to: String(values.get('to')),
              entrySource: String(values.get('entrySource') ?? ''),
              device: String(values.get('device') ?? ''),
              dimension: String(values.get('dimension')) as Dimension,
              page: 1,
            })
          }
        >
          <div className="grid gap-3 sm:grid-cols-3">
            <Select
              name="entrySource"
              aria-label="منبع ورود"
              defaultValue={filters.entrySource}
              options={selectOptions({ '': 'همهٔ منابع', ...sourceLabels })}
            />
            <Select
              name="device"
              aria-label="دستگاه"
              defaultValue={filters.device}
              options={selectOptions({
                '': 'همهٔ دستگاه‌ها',
                desktop: 'دسکتاپ',
                mobile: 'موبایل',
                tablet: 'تبلت',
              })}
            />
            <Select
              name="dimension"
              aria-label="تفکیک گزارش"
              defaultValue={filters.dimension}
              options={selectOptions(dimensions)}
            />
          </div>
        </CampaignReportPeriod>
      </Card>
      {!current && <p role="status">در حال دریافت گزارش…</p>}
      {current?.error && (
        <Alert role="alert" tone="danger">
          {current.error}{' '}
          <Button variant="outline" size="sm" onClick={() => setFilters({ ...filters })}>
            تلاش دوباره
          </Button>
        </Alert>
      )}
      {report && counts && (
        <>
          {counts.visits === 0 && counts.views === 0 && counts.confirmedOrders === 0 && (
            <Alert tone="info">در این بازه دادهٔ کافی ثبت نشده است.</Alert>
          )}
          <GiftSessionChart counts={counts} />
          <Card title="رفتار و فروش منتسب">
            <dl className="grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
              {shown &&
                shown.map(([label, value]) => (
                  <div
                    key={label}
                    className="min-w-0 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3"
                  >
                    <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
                    <dd className="mt-1 text-sm font-bold wrap-anywhere">
                      {typeof value === 'number' ? number(value) : value}
                    </dd>
                  </div>
                ))}
            </dl>
            <p className="mt-4 text-sm">
              نرخ بدون نتیجه {rate(counts.emptyVisits, counts.resultVisits)} (
              {number(counts.emptyVisits)} از {number(counts.resultVisits)} جلسهٔ دریافت پیشنهاد)
            </p>
            <p className="mt-1 text-xs text-[var(--admin-color-muted)]">
              ورود و کلیک شمار رویداد هستند. جلسه با ۳۰ دقیقه بی‌فعالیتی پایان می‌یابد. فروش بر اساس
              آخرین کلیک واجد شرایط از همان جلسه و وجود محصول در سفارش منتسب می‌شود. این انتساب
              رابطهٔ علّی را نشان نمی‌دهد.
            </p>
          </Card>
          <Card
            title="تکمیل و خروج از مراحل"
            description="مخرج هر نرخ، جلسه‌های مشاهده‌کنندهٔ همان مرحله است."
          >
            <TableScrollRegion label="تکمیل و خروج از مراحل">
              <table className="w-full min-w-[30rem] text-sm">
                <thead>
                  <tr>
                    {['مرحله', 'مشاهده', 'تکمیل', 'نرخ تکمیل', 'نرخ خروج'].map((label) => (
                      <th key={label} scope="col" className={cell}>
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {report.steps.map(({ step, viewed, completed }) => (
                    <tr key={step}>
                      <th scope="row" className={cell}>
                        {stageNames[step - 1]}
                      </th>
                      <td className={cell}>{number(viewed)}</td>
                      <td className={cell}>{number(completed)}</td>
                      <td className={cell}>
                        {rate(completed, viewed)}
                        {viewed > 0 && (
                          <div
                            aria-hidden="true"
                            className="mt-1 h-1.5 w-24 rounded-full bg-[var(--admin-color-border)]"
                          >
                            <div
                              className="h-full rounded-full bg-[var(--admin-color-primary)]"
                              style={{ width: `${(100 * completed) / viewed}%` }}
                            />
                          </div>
                        )}
                      </td>
                      <td className={cell}>{rate(viewed - completed, viewed)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScrollRegion>
          </Card>
          <Card
            title={dimensions[filters.dimension]}
            description="در انتخاب چند گزینه، هر جلسه می‌تواند در بیش از یک سطر شمارش شود."
          >
            {report.items.length === 0 ? (
              <p>داده‌ای در این صفحه وجود ندارد.</p>
            ) : (
              <TableScrollRegion label={dimensions[filters.dimension]}>
                <table className="w-full text-sm">
                  <thead>
                    <tr>
                      <th scope="col" className={cell}>
                        گزینه
                      </th>
                      <th scope="col" className={cell}>
                        جلسه
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {report.items.map(({ value, visits }) => (
                      <tr key={value}>
                        <th scope="row" className={cell}>
                          {breakdownLabel(filters.dimension, value, settings)}
                        </th>
                        <td className={cell}>{number(visits)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </TableScrollRegion>
            )}
            {(last > 1 || filters.page > 1) && (
              <nav
                aria-label="صفحه‌بندی عملکرد هدیه‌یاب"
                className="mt-3 flex flex-wrap items-center gap-2"
              >
                <Button
                  size="sm"
                  variant="outline"
                  disabled={filters.page <= 1}
                  onClick={() => setFilters({ ...filters, page: filters.page - 1 })}
                >
                  قبلی
                </Button>
                <span>
                  صفحهٔ {number(filters.page)} از {number(last)}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={filters.page >= last}
                  onClick={() => setFilters({ ...filters, page: filters.page + 1 })}
                >
                  بعدی
                </Button>
              </nav>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
