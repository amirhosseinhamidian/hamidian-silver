import Link from 'next/link';
import type { ReactNode } from 'react';

import { CampaignReportPeriod } from '@/components/growth/campaign-report-period';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { DonutChart } from '@/components/ui/donut-chart';
import { Select } from '@/components/ui/select';
import { CampaignReportCatalogFilters } from '@/components/growth/campaign-report-catalog-filters';
import { campaignOrderLabels } from '@/lib/campaigns/campaign-model';
import { campaignsPath } from '@/lib/campaigns/campaign-routes';
import {
  festivalReportHref,
  festivalSectionLabels,
  festivalSortLabels,
  festivalSortOptions,
  type FestivalReport,
  type FestivalReportFilters,
} from '@/lib/growth/festival-report';
import {
  formatAdminDateTime,
  formatAdminInteger as integer,
  formatAdminToman as money,
} from '@/lib/presentation/formatters';

const cell = 'px-3 py-2.5 text-start align-top';
const muted = 'text-sm text-[var(--admin-color-muted)]';
const unknown = 'داده در دسترس نیست';
const percent = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 1 });
const ratio = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const reportedMoney = (amount: number | null) => (amount === null ? unknown : money(amount));
const fullDayLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  dateStyle: 'medium',
  timeZone: 'Asia/Tehran',
});
const dayLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  month: 'short',
  day: 'numeric',
  timeZone: 'Asia/Tehran',
});
const offerLabels: Record<string, string> = {
  PERCENT: 'تخفیف درصدی',
  FIXED: 'تخفیف مبلغ ثابت',
  THRESHOLD: 'تخفیف حداقل خرید',
  BUNDLE: 'بستهٔ ترکیبی',
  FREE_SHIPPING: 'ارسال رایگان',
};

function shortDay(day: string) {
  return dayLabel.format(new Date(`${day}T00:00:00Z`));
}

function Stats({ items }: { items: readonly (readonly [string, string])[] }) {
  return (
    <dl className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
      {items.map(([label, value]) => (
        <div key={label} className="rounded-md bg-[var(--admin-color-surface-subtle)] p-3">
          <dt className={muted}>{label}</dt>
          <dd className="mt-1 font-bold tabular-nums">{value}</dd>
        </div>
      ))}
    </dl>
  );
}

function Table({
  label,
  headers,
  children,
}: {
  label: string;
  headers: readonly string[];
  children: ReactNode;
}) {
  return (
    <TableScrollRegion label={label}>
      <table className="w-full min-w-[31rem] text-sm" aria-label={label}>
        <thead className="bg-[var(--admin-color-surface-subtle)]">
          <tr>
            {headers.map((header) => (
              <th scope="col" key={header} className={cell}>
                {header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--admin-color-border)]">{children}</tbody>
      </table>
    </TableScrollRegion>
  );
}

function DailyTrends({
  daily,
  exportHref,
}: {
  daily: FestivalReport['daily'];
  exportHref: string;
}) {
  const charts = [
    {
      key: 'collectedToman',
      title: 'روند روزانهٔ وصول قطعی',
      format: money,
      color: 'bg-[var(--admin-color-primary)]',
    },
    {
      key: 'confirmedOrders',
      title: 'روند روزانهٔ خریدهای تأییدشده',
      format: integer,
      color: 'bg-[var(--admin-color-info)]',
    },
    {
      key: 'refundedToman',
      title: 'روند روزانهٔ بازپرداخت',
      format: money,
      color: 'bg-[var(--admin-color-warning)]',
    },
  ] as const;
  return (
    <Card title="روند فروش و سفارش">
      <a className="mb-3 inline-block text-sm underline" href={exportHref}>
        دانلود CSV روند روزانه
      </a>
      <div className="grid gap-4 lg:grid-cols-2">
        {charts.map(({ key, title, format, color }) => {
          const maximum = Math.max(1, ...daily.map((point) => point[key]));
          return (
            <figure
              key={key}
              className="min-w-0 rounded-md bg-[var(--admin-color-surface-subtle)] p-3"
            >
              <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption>
              <div className="overflow-x-auto">
                <div
                  aria-hidden="true"
                  className="flex h-24 items-end gap-px border-b border-[var(--admin-color-border)]"
                >
                  {daily.map((point) => (
                    <span
                      key={point.day}
                      title={`${shortDay(point.day)} · ${format(point[key])}`}
                      className={`min-w-1 flex-1 rounded-t-sm ${color}`}
                      style={{
                        height: `${point[key] ? Math.max(2, (point[key] / maximum) * 100) : 0}%`,
                      }}
                    />
                  ))}
                </div>
              </div>
              <div aria-hidden="true" className="mt-1 flex justify-between text-xs">
                <span>{shortDay(daily[0].day)}</span>
                <span>{shortDay(daily[daily.length - 1].day)}</span>
              </div>
            </figure>
          );
        })}
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer font-semibold">ارقام هر روز</summary>
        <div className="mt-2 max-h-80 overflow-auto">
          <Table label="فروش روزانه" headers={['روز', 'خرید تأییدشده', 'وصول قطعی']}>
            {daily.map((point) => (
              <tr key={point.day}>
                <th scope="row" className={cell}>
                  {shortDay(point.day)}
                </th>
                <td className={cell}>{integer(point.confirmedOrders)}</td>
                <td className={cell}>{money(point.collectedToman)}</td>
              </tr>
            ))}
          </Table>
        </div>
      </details>
    </Card>
  );
}

function RankedBars({
  title,
  rows,
  href,
}: {
  title: string;
  rows: FestivalReport['topProducts'];
  href?: (slug: string) => string;
}) {
  const peak = Math.max(1, ...rows.map((group) => group.units ?? group.orders));
  return (
    <Card title={title}>
      {rows.length ? (
        <ul className="space-y-2.5">
          {rows.map((row) => {
            const value = row.units ?? row.orders;
            return (
              <li key={row.key} className="space-y-1 text-sm">
                <div className="flex justify-between gap-2">
                  {href && row.slug ? (
                    <Link href={href(row.slug)} className="underline">
                      {row.label}
                    </Link>
                  ) : (
                    <bdi>{row.label}</bdi>
                  )}
                  <span className="shrink-0">
                    {integer(value)} {row.units === null ? 'سفارش' : 'عدد'}
                  </span>
                </div>
                <div
                  aria-hidden="true"
                  className="h-1.5 rounded-full bg-[var(--admin-color-surface-hover)]"
                >
                  <div
                    className="h-full rounded-full bg-[var(--admin-color-primary)]"
                    style={{ width: `${(value / peak) * 100}%` }}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className={muted}>{unknown}</p>
      )}
    </Card>
  );
}

function Capacity({
  label,
  used,
  limit,
  description,
}: {
  label: string;
  used: number;
  limit: number;
  description: string;
}) {
  return (
    <div className="space-y-2">
      <label className="grid gap-1 text-sm">
        <span>
          {label} · {limit > 0 ? `${percent.format((used / limit) * 100)}٪` : 'تعریف نشده'}
        </span>
        {limit > 0 && (
          <progress
            value={Math.min(used, limit)}
            max={limit}
            className="h-2 w-full accent-[var(--admin-color-primary)]"
          />
        )}
      </label>
      <p className={muted}>{description}</p>
    </div>
  );
}

function ReportTable({
  report,
  section,
  canReadOrders,
  filterHref,
}: {
  report: FestivalReport;
  section: FestivalReportFilters['section'];
  canReadOrders: boolean;
  filterHref: (filter: { product?: string; category?: string }) => string;
}) {
  if (section === 'orders') {
    if (!report.orders.length)
      return <p className={muted}>سفارشی برای این صفحه یا فیلتر پیدا نشد.</p>;
    return (
      <Table
        label="سفارش‌ها"
        headers={[
          'شماره سفارش',
          'زمان ثبت یا پرداخت',
          'وضعیت',
          'ارزش اقلام مرتبط',
          'ارزش کل کالاهای سفارش',
          'وصول قطعی',
        ]}
      >
        {report.orders.map((order) => (
          <tr key={order.id}>
            <th scope="row" className={cell}>
              {canReadOrders ? (
                <Link className="underline" href={`/orders?orderId=${order.id}`}>
                  <bdi>{order.number}</bdi>
                </Link>
              ) : (
                <bdi>{order.number}</bdi>
              )}
            </th>
            <td className={cell}>{formatAdminDateTime(order.occurredAt)}</td>
            <td className={cell}>{campaignOrderLabels[order.state]}</td>
            <td className={cell}>
              {order.collectedToman === null ? '—' : money(order.relatedMerchandiseToman ?? 0)}
            </td>
            <td className={cell}>
              {order.wholeMerchandiseToman === null ? '—' : money(order.wholeMerchandiseToman)}
            </td>
            <td className={cell}>
              {order.collectedToman === null ? 'پرداخت تأیید نشده' : money(order.collectedToman)}
            </td>
          </tr>
        ))}
      </Table>
    );
  }
  if (section === 'adjustments') {
    if (!report.adjustments.length)
      return (
        <p className={muted}>
          مرجوعی دریافت‌شده یا بازپرداخت تأییدشده‌ای در این بازه ثبت نشده است.
        </p>
      );
    return (
      <Table
        label="مرجوعی و بازپرداخت"
        headers={[
          'شماره سفارش',
          'تاریخ ثبت اصلاح',
          'رویداد',
          'تعداد اقلام مرتبط',
          'مبلغ بازپرداخت سفارش',
        ]}
      >
        {report.adjustments.map((entry) => (
          <tr key={`${entry.kind}/${entry.id}`}>
            <th scope="row" className={cell}>
              {canReadOrders ? (
                <Link className="underline" href={`/orders?orderId=${entry.orderId}`}>
                  <bdi>{entry.number}</bdi>
                </Link>
              ) : (
                <bdi>{entry.number}</bdi>
              )}
            </th>
            <td className={cell}>{formatAdminDateTime(entry.occurredAt)}</td>
            <td className={cell}>
              {entry.kind === 'RETURN' ? 'دریافت مرجوعی' : 'تأیید بازپرداخت'}
            </td>
            <td className={cell}>{entry.units === null ? '—' : integer(entry.units)}</td>
            <td className={cell}>{entry.amountToman === null ? '—' : money(entry.amountToman)}</td>
          </tr>
        ))}
      </Table>
    );
  }
  if (section === 'quotas') {
    if (!report.quotaItems.length)
      return <p className={muted}>سهمیه‌ای برای این صفحه ثبت نشده است.</p>;
    return (
      <Table
        label="سهمیه‌ها"
        headers={[
          'محصول',
          'سقف',
          'فروش قطعی سایت',
          'فروش دستی',
          'رزرو',
          'مانده',
          'موجودی قابل فروش',
        ]}
      >
        {report.quotaItems.map((row) => (
          <tr key={`${row.offerId ?? ''}/${row.productId}/${row.variantId ?? ''}`}>
            <th scope="row" className={cell}>
              {row.name}
              {row.variantId && (
                <p className={muted}>
                  <bdi>{row.variants[0]?.sku}</bdi>
                </p>
              )}
              {row.offerName && <p className={muted}>{row.offerName}</p>}
            </th>
            {[
              row.limit,
              row.siteSold,
              row.manualSold,
              row.reserved,
              row.remaining,
              row.sellableStock,
            ].map((value, index) => (
              <td key={index} className={cell}>
                {integer(value)}
              </td>
            ))}
          </tr>
        ))}
      </Table>
    );
  }
  if (!report.groups.length)
    return <p className={muted}>خرید تأییدشده‌ای برای این بخش یا فیلتر پیدا نشد.</p>;
  const offer = section === 'offers';
  const showUnits = !offer && section !== 'sources';
  const showDiscount = festivalSortOptions(section).some((option) => option === 'discount');
  const amountLabel = offer
    ? 'تخفیف ثبت‌شده'
    : section === 'sources'
      ? 'وصول قطعی'
      : 'ارزش کالایی قبل از تخفیف';
  return (
    <Table
      label={festivalSectionLabels[section]}
      headers={[
        'عنوان',
        'سفارش تأییدشده',
        ...(showUnits ? ['تعداد فروخته‌شده'] : []),
        amountLabel,
        ...(showDiscount ? ['تخفیف اضافهٔ کالا'] : []),
      ]}
    >
      {report.groups.map((row) => {
        const version = offer ? row.key.split('/')[1] : null;
        const label = offer
          ? Object.hasOwn(offerLabels, row.label)
            ? offerLabels[row.label]
            : row.label === 'UNKNOWN'
              ? 'نوع پیشنهاد ثبت نشده'
              : row.label
          : row.label;
        return (
          <tr key={row.key}>
            <th scope="row" className={cell}>
              {row.slug && (section === 'products' || section === 'categories') ? (
                <Link
                  className="underline"
                  href={filterHref(
                    section === 'products' ? { product: row.slug } : { category: row.slug },
                  )}
                >
                  {label}
                </Link>
              ) : (
                <bdi>{label}</bdi>
              )}
              {version && /^\d+$/.test(version) && (
                <span className="ms-1 font-normal">نسخهٔ {integer(Number(version))}</span>
              )}
              {row.sku && (
                <p className={muted}>
                  <bdi>{row.sku}</bdi>
                </p>
              )}
            </th>
            <td className={cell}>{integer(row.orders)}</td>
            {showUnits && <td className={cell}>{row.units === null ? '—' : integer(row.units)}</td>}
            <td className={cell}>{money(row.amountToman)}</td>
            {showDiscount && (
              <td className={cell}>{reportedMoney(row.extraDiscountToman ?? null)}</td>
            )}
          </tr>
        );
      })}
    </Table>
  );
}

export function FestivalAnalyticsView({
  report,
  status,
  filters,
  path,
  canReadOrders,
  canReadOperations,
  canPickCatalog,
}: {
  report: FestivalReport | null;
  status: number;
  filters: FestivalReportFilters;
  path: string;
  canReadOrders: boolean;
  canReadOperations: boolean;
  canPickCatalog: boolean;
}) {
  const href = (changes: Partial<FestivalReportFilters>) =>
    festivalReportHref(path, { ...filters, ...changes });
  const filterHref = (filter: { product?: string; category?: string }) =>
    href({ ...filter, page: 1 });
  const { section, sort, sortBy } = filters;
  const groupCountSort = section === 'offers' || section === 'sources';
  const sortLabels =
    section === 'orders' || section === 'adjustments'
      ? ['جدیدترین', 'قدیمی‌ترین']
      : groupCountSort
        ? ['بیشترین سفارش', 'کمترین سفارش']
        : ['پرفروش‌ترین', 'کم‌فروش‌ترین'];
  return (
    <main className="admin-container min-w-0 space-y-5 py-6">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black">
            {report ? `عملکرد ${report.name}` : 'عملکرد جشنواره'}
          </h1>
          {report && (
            <p className={`mt-1 ${muted}`}>آخرین بررسی {formatAdminDateTime(report.checkedAt)}</p>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {report && canReadOperations && (
            <ButtonLink
              variant="outline"
              href={campaignsPath('festivals', { id: report.campaignId, step: 'operations' })}
            >
              مرکز عملیات
            </ButtonLink>
          )}
          <ButtonLink variant="outline" href="/growth">
            داشبورد رشد
          </ButtonLink>
        </div>
      </header>
      <Card title="فیلتر گزارش" description="بازه تا ۹۲ روز تقویمی به وقت تهران">
        {report?.defaultPeriodCapped && (
          <p className={`mb-2 ${muted}`}>
            فعالیت بیش از ۹۲ روز است. آخرین ۹۲ روز نمایش داده می‌شود.
          </p>
        )}
        <Link
          className="mb-3 inline-block text-sm underline"
          href={festivalReportHref(path, { ...filters, from: undefined, to: undefined, page: 1 })}
        >
          بازهٔ پیش‌فرض فعالیت
        </Link>
        <CampaignReportPeriod
          path={path}
          from={filters.from}
          to={filters.to}
          key={href({ page: 1 })}
        >
          <input type="hidden" name="section" value={section} />
          <input type="hidden" name="sort" value={sort} />
          {sortBy && <input type="hidden" name="sortBy" value={sortBy} />}
          {filters.compare && <input type="hidden" name="compare" value={filters.compare} />}
          <div className="grid gap-3 sm:grid-cols-3">
            <CampaignReportCatalogFilters
              canPickCatalog={canPickCatalog}
              manualLabel="ورود دستی نشانی برای دادهٔ تاریخی"
              filters={[
                {
                  name: 'product',
                  value: filters.product,
                  suggestions: report?.topProducts.flatMap(({ slug, label }) =>
                    slug ? [{ slug, label }] : [],
                  ),
                },
                {
                  name: 'category',
                  value: filters.category,
                  suggestions: report?.topCategories.flatMap(({ slug, label }) =>
                    slug ? [{ slug, label }] : [],
                  ),
                },
              ]}
            />
            <label className="grid gap-1 text-sm">
              وضعیت سفارش
              <Select
                name="orderState"
                defaultValue={filters.orderState ?? ''}
                className="admin-form-control min-h-10 rounded border px-3"
                aria-label="وضعیت سفارش"
                options={[
                  { value: '', label: 'همهٔ وضعیت‌ها' },
                  ...Object.entries(campaignOrderLabels).map(([key, label]) => ({
                    value: key,
                    label,
                  })),
                ]}
              />
            </label>
          </div>
          {(filters.product || filters.category || filters.orderState) && (
            <Link
              href={href({
                product: undefined,
                category: undefined,
                orderState: undefined,
                page: 1,
              })}
              className="block text-sm underline"
            >
              پاک کردن فیلترهای فروش
            </Link>
          )}
        </CampaignReportPeriod>
      </Card>
      {report ? (
        <ReportSections
          report={report}
          section={section}
          sort={sort}
          sortLabels={sortLabels}
          filters={filters}
          path={path}
          href={href}
          filterHref={filterHref}
          canReadOrders={canReadOrders}
        />
      ) : (
        <Alert tone="danger">
          {status === 404
            ? 'گزارش برای این جشنواره پیدا نشد.'
            : status === 400
              ? 'بازه و فیلترهای گزارش را بررسی کنید.'
              : 'دریافت گزارش ممکن نشد. صفحه را تازه کنید.'}
        </Alert>
      )}
    </main>
  );
}

function ReportSections({
  report,
  section,
  sort,
  sortLabels,
  filters,
  path,
  href,
  filterHref,
  canReadOrders,
}: {
  report: FestivalReport;
  section: FestivalReportFilters['section'];
  sort: FestivalReportFilters['sort'];
  sortLabels: string[];
  filters: FestivalReportFilters;
  path: string;
  href: (changes: Partial<FestivalReportFilters>) => string;
  filterHref: (filter: { product?: string; category?: string }) => string;
  canReadOrders: boolean;
}) {
  const { totals, quota, budget, funnel, breakdown, finance, audience } = report;
  const exportPath = `/api/growth/festivals/${report.campaignId}/export`;
  const exportHref = festivalReportHref(exportPath, { ...filters, page: 1, compare: undefined });
  const dailyExportHref =
    festivalReportHref(exportPath, {
      ...filters,
      section: 'products',
      sort: 'desc',
      sortBy: undefined,
      page: 1,
      compare: undefined,
    }) + '&daily=1';
  const sortBy = filters.sortBy ?? (section === 'quotas' ? undefined : 'count');
  const budgetUsed = Math.max(0, budget.discountBudgetToman - budget.remainingDiscountToman);
  const usedQuota = quota.siteSold + quota.manualSold + quota.reserved;
  const [categoryLeader, categoryRunnerUp] = report.topCategories;
  const categoryInsight =
    categoryLeader?.slug &&
    categoryLeader.units !== null &&
    categoryRunnerUp?.units != null &&
    categoryLeader.units > categoryRunnerUp.units
      ? categoryLeader
      : null;
  return (
    <>
      <Card title="خلاصهٔ فروش">
        {!totals.orders && (
          <p role="status" className={`mb-3 ${muted}`}>
            در این بازه با فیلتر انتخاب‌شده سفارشی پیدا نشد.
          </p>
        )}
        <Stats
          items={[
            ['وصول قطعی پیش از بازپرداخت', money(totals.collectedToman)],
            ['خرید تأییدشده', integer(totals.confirmedOrders)],
            ['تعداد اقلام فروخته‌شده', integer(totals.units)],
            [
              'میانگین مبلغ خرید',
              totals.averageOrderToman === null ? unknown : money(totals.averageOrderToman),
            ],
            ['تخفیف جشنواره در خرید قطعی', money(totals.discountToman)],
            ['سفارش‌های مرتبط در بازه', integer(totals.orders)],
            [
              'نرخ تأیید سفارش‌های ثبت‌شده در بازه',
              totals.orderConfirmationPercent === null
                ? unknown
                : `${percent.format(totals.orderConfirmationPercent)}٪`,
            ],
          ]}
        />
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold">تعریف شاخص‌ها</summary>
          <ul className={`mt-2 list-inside list-disc space-y-1 ${muted}`}>
            <li>
              سفارش‌های دارای قلم عضو، پیشنهاد ثبت‌شده یا انتساب نهایی در شمار کل یک‌بار محاسبه
              می‌شوند. سه گروه فروش می‌توانند هم‌پوشانی داشته باشند.
            </li>
            <li>
              وصول در روز پرداخت و بازپرداخت در تاریخ تأیید آن گزارش می‌شود. فیلتر کالا یا دسته
              اقلام را محدود می‌کند. مبلغ کل سفارش و بازپرداخت همچنان در سطح سفارش‌اند.
            </li>
            <li>
              گزارش دسته‌ها هر قلم را به یک دستهٔ کاتالوگ تخصیص می‌دهد. هنگام انتخاب فیلتر دسته،
              همان دسته ملاک است.
            </li>
            <li>
              نرخ تأیید برای سفارش‌های ثبت‌شده با پیشنهاد یا انتساب در بازه و پرداخت‌شده تا پایان
              همان بازه محاسبه می‌شود.
            </li>
          </ul>
        </details>
      </Card>
      <Card title="تفکیک فروش کالا">
        <Stats
          items={[
            ['ارزش اقلام عضو جشنواره', reportedMoney(breakdown.memberMerchandiseToman)],
            ['ارزش اقلام دارای پیشنهاد ثبت‌شده', money(breakdown.offerMerchandiseToman)],
            ['ارزش اقلام سفارش‌های منتسب', money(breakdown.attributedMerchandiseToman)],
            ['ارزش یکتای اقلام مرتبط', money(breakdown.relatedMerchandiseToman)],
            ['ارزش کل کالاهای سفارش‌های مرتبط', money(breakdown.wholeOrderMerchandiseToman)],
          ]}
        />
        {breakdown.membershipBasis === 'DYNAMIC' && (
          <p className={`mt-3 ${muted}`}>
            قواعد عضویت نسخهٔ منتشرشده روی دادهٔ فعلی کاتالوگ اعمال شده‌اند.
          </p>
        )}
      </Card>
      <Card title="تخفیف، اعتبار و بازپرداخت">
        <Stats
          items={[
            ['تخفیف عادیِ قابل‌سنجش اقلام پیشنهاد', reportedMoney(finance.ordinaryDiscountToman)],
            ['تخفیف اضافهٔ کالا', reportedMoney(finance.extraMerchandiseDiscountToman)],
            ['تخفیف ارسال سفارش‌های مرتبط', money(finance.shippingDiscountToman)],
            ['تخفیف خرید معرفی‌شونده', money(finance.referralDiscountToman)],
            ['اعتبار کیف پول مصرف‌شده', money(finance.walletAppliedToman)],
            ['پاداش خرید صادرشده در بازه', money(finance.purchaseRewardIssuedToman)],
            ['پاداش معرف صادرشده در بازه', money(finance.referralRewardIssuedToman)],
            ['بازپرداخت تأییدشده در بازه', money(finance.refundedToman)],
            ['خالص وصول در بازه', money(finance.netCollectedToman)],
            ['تعداد اقلام مرتبط مرجوع‌شده', integer(finance.returnedUnits)],
            ['هزینهٔ تبلیغ ثبت‌شده', reportedMoney(finance.advertisingCostToman)],
            [
              'حاشیهٔ سود ثبت‌شده پیش از هزینهٔ خدمات',
              reportedMoney(finance.grossMarginBeforeServiceCostsToman),
            ],
          ]}
        />
      </Card>
      <DailyTrends daily={report.daily} exportHref={dailyExportHref} />
      <FestivalComparison report={report} filters={filters} path={path} />
      {categoryInsight?.slug && categoryInsight.units !== null && (
        <Card title="تحلیل فروش دسته‌ها">
          <p className="text-sm">
            <Link
              className="font-semibold underline"
              href={filterHref({ category: categoryInsight.slug })}
            >
              {categoryInsight.label}
            </Link>{' '}
            با {integer(categoryInsight.units)} واحد فروخته‌شده در خریدهای قطعی این برش، بیشترین
            تعداد را داشته است.
          </p>
          <p className={`mt-2 ${muted}`}>
            منبع، تعداد اقلام خرید قطعی و تخصیص هر قلم به یک دستهٔ کاتالوگ در این گزارش است.
          </p>
        </Card>
      )}
      <div className="grid gap-4 lg:grid-cols-3">
        <RankedBars
          title="محصولات برتر"
          rows={report.topProducts}
          href={(product) => filterHref({ product })}
        />
        <RankedBars
          title="دسته‌های برتر"
          rows={report.topCategories}
          href={(category) => filterHref({ category })}
        />
        <RankedBars title="منابع دارای خرید منتسب" rows={report.topSources} />
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="بودجه و سهمیهٔ جاری" description="مقادیر کل جشنواره در لحظهٔ بررسی">
          <div className="space-y-4">
            <Capacity
              label="بودجهٔ درگیر"
              used={budgetUsed}
              limit={budget.discountBudgetToman}
              description={`سقف ${money(budget.discountBudgetToman)} · مانده ${money(budget.remainingDiscountToman)}`}
            />
            <Capacity
              label="سهمیهٔ درگیر"
              used={usedQuota}
              limit={quota.limit}
              description={`فروش سایت ${integer(quota.siteSold)} · فروش دستی ${integer(quota.manualSold)} · رزرو ${integer(quota.reserved)} · مانده ${integer(quota.remaining)}`}
            />
          </div>
        </Card>
        <Card title="وضعیت سفارش‌ها و پرداخت‌ها">
          {report.states.length > 0 ? (
            <DonutChart
              title="وضعیت سفارش‌ها و پرداخت‌ها"
              centerLabel="سفارش"
              segments={report.states.map((row, index) => ({
                label: campaignOrderLabels[row.state],
                value: row.orders,
                color: [
                  'var(--admin-color-primary)',
                  'var(--admin-color-info)',
                  'var(--admin-color-success)',
                  'var(--admin-color-warning)',
                  'var(--admin-color-danger)',
                ][index % 5],
              }))}
            />
          ) : (
            <p className={muted}>در این بازه سفارشی برای نمایش وجود ندارد.</p>
          )}
        </Card>
      </div>
      <Card title="مشتریان و بازده تبلیغات">
        <Stats
          items={[
            ['مشتری با نخستین خرید قطعی', integer(audience.newCustomers)],
            ['مشتری با سابقهٔ خرید قطعی', integer(audience.returningCustomers)],
            ['هزینهٔ جذب مشتری (CAC)', reportedMoney(audience.cacToman)],
            [
              'بازده هزینهٔ تبلیغ (ROAS)',
              audience.roas === null ? unknown : `${ratio.format(audience.roas)} برابر`,
            ],
          ]}
        />
        <p className={`mt-3 ${muted}`}>
          مشتری بر اساس اولین خرید قطعی حساب دسته‌بندی می‌شود. بازده با خالص وصول منتسب پس از
          بازپرداخت و هزینهٔ ثبت‌شدهٔ همان منبع و رسانه محاسبه می‌شود.
        </p>
      </Card>
      <Card title="قیف مشاهده‌شده">
        {funnel ? (
          <div className="space-y-2">
            <p className="text-sm">نشست‌های سنجیده‌شده {integer(funnel.visits)}</p>
            <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {(
                [
                  ['مشاهدهٔ فهرست محصول', funnel.listVisits],
                  ['مشاهدهٔ محصول', funnel.itemVisits],
                  ['افزودن به سبد', funnel.cartVisits],
                  ['ورود به پرداخت', funnel.checkoutVisits],
                ] as const
              ).map(([label, value]) => (
                <li key={label} className="rounded-md bg-[var(--admin-color-surface-subtle)] p-3">
                  <label className="grid gap-1 text-sm">
                    <span>
                      {label} · {integer(value)}
                    </span>
                    <meter min={0} max={funnel.visits} value={value} className="h-3 w-full" />
                  </label>
                </li>
              ))}
            </ol>
          </div>
        ) : (
          <p className={muted}>برای این بازه و فیلتر دادهٔ قابل‌انتساب از مرورگر ثبت نشده است.</p>
        )}
        <p className={`mt-2 ${muted}`}>
          نشست‌ها از سنجش اختیاری مرورگر می‌آیند. آمار سکشن‌های لندینگ در منبع فعلی در دسترس نیست.
        </p>
      </Card>
      <Card id="festival-breakdown" title="جزئیات عملکرد">
        <nav aria-label="بخش‌های گزارش" className="mb-3 flex flex-wrap gap-2">
          {Object.entries(festivalSectionLabels).map(([key, label]) => (
            <ButtonLink
              key={key}
              size="sm"
              variant={key === section ? 'secondary' : 'outline'}
              aria-current={key === section ? 'page' : undefined}
              href={`${href({ section: key as FestivalReportFilters['section'], page: 1, sort: 'desc', sortBy: undefined })}#festival-breakdown`}
            >
              {label}
            </ButtonLink>
          ))}
        </nav>
        <div className="mb-3 flex flex-wrap items-center gap-2">
          {festivalSortOptions(section).map((field) => (
            <ButtonLink
              key={field}
              size="sm"
              variant={sortBy === field ? 'secondary' : 'outline'}
              aria-current={sortBy === field ? 'true' : undefined}
              href={`${href({ sortBy: field, page: 1 })}#festival-breakdown`}
            >
              {festivalSortLabels[field]}
            </ButtonLink>
          ))}
          {(section !== 'quotas' || sortBy === 'remaining') && (
            <ButtonLink
              size="sm"
              variant="outline"
              href={`${href({ sort: sort === 'desc' ? 'asc' : 'desc', page: 1 })}#festival-breakdown`}
            >
              {sortBy && sortBy !== 'count'
                ? sort === 'desc'
                  ? 'ترتیب صعودی'
                  : 'ترتیب نزولی'
                : `نمایش ${sort === 'desc' ? sortLabels[1] : sortLabels[0]}`}
            </ButtonLink>
          )}
          <a className="text-sm underline" href={exportHref}>
            دانلود CSV نتایج فیلترشده
          </a>
        </div>
        {section === 'quotas' && (
          <p className={`mb-3 ${muted}`}>
            مانده‌ها بر اساس وضعیت فعلی سهمیه‌اند. بازه و وضعیت سفارش روی این جدول اثر ندارند.
          </p>
        )}
        <ReportTable
          report={report}
          section={section}
          canReadOrders={canReadOrders}
          filterHref={filterHref}
        />
        {(report.page > 1 || report.hasMore) && (
          <nav aria-label="صفحه‌بندی گزارش" className="mt-3 flex flex-wrap items-center gap-2">
            {report.page > 1 && (
              <ButtonLink
                size="sm"
                variant="outline"
                href={`${href({ page: report.page - 1 })}#festival-breakdown`}
              >
                صفحهٔ قبل
              </ButtonLink>
            )}
            <span className={muted}>صفحهٔ {integer(report.page)}</span>
            {report.hasMore && (
              <ButtonLink
                size="sm"
                variant="outline"
                href={`${href({ page: report.page + 1 })}#festival-breakdown`}
              >
                صفحهٔ بعد
              </ButtonLink>
            )}
          </nav>
        )}
      </Card>
    </>
  );
}

function FestivalComparison({
  report,
  filters,
  path,
}: {
  report: FestivalReport;
  filters: FestivalReportFilters;
  path: string;
}) {
  const types = { FESTIVAL: 'جشنواره', SALES: 'پیشنهاد فروش', MARKETING: 'بازاریابی' };
  const peer = report.comparison;
  const base = {
    ...report.totals,
    refundedToman: report.finance.refundedToman,
    daily: report.daily,
  };
  const dateRange = (period: FestivalReport['period']) =>
    [period.from, period.to]
      .map((day) => fullDayLabel.format(new Date(`${day}T00:00:00Z`)))
      .join(' تا ');
  const countPerDay = (total: number, days: number) => (days ? ratio.format(total / days) : '—');
  const moneyAverage = (total: number, count: number) =>
    count ? money(Math.round(total / count)) : '—';
  const totalRows = peer
    ? [
        ['بازه به وقت تهران', dateRange(report.period), dateRange(peer.period)],
        ['تعداد روز', integer(base.daily.length), integer(peer.daily.length)],
        ['خرید تأییدشده', integer(base.confirmedOrders), integer(peer.confirmedOrders)],
        [
          'خرید تأییدشده در روز',
          countPerDay(base.confirmedOrders, base.daily.length),
          countPerDay(peer.confirmedOrders, peer.daily.length),
        ],
        ['وصول قطعی', money(base.collectedToman), money(peer.collectedToman)],
        [
          'خالص وصول',
          money(base.collectedToman - base.refundedToman),
          money(peer.collectedToman - peer.refundedToman),
        ],
        [
          'میانگین وصول روزانه',
          moneyAverage(base.collectedToman, base.daily.length),
          moneyAverage(peer.collectedToman, peer.daily.length),
        ],
        [
          'میانگین مبلغ خرید',
          moneyAverage(base.collectedToman, base.confirmedOrders),
          moneyAverage(peer.collectedToman, peer.confirmedOrders),
        ],
        ['تخفیف ثبت‌شده', money(base.discountToman), money(peer.discountToman)],
      ]
    : [];
  return (
    <Card id="festival-comparison" title="مقایسهٔ فعالیت‌ها">
      <form action={`${path}#festival-comparison`} className="mb-3 flex flex-wrap items-end gap-3">
        {Object.entries(filters).map(([name, value]) =>
          name !== 'compare' && value !== undefined ? (
            <input key={name} type="hidden" name={name} value={value} />
          ) : null,
        )}
        <label className="grid min-w-0 flex-1 gap-1 text-sm font-medium sm:max-w-sm">
          فعالیت برای مقایسه
          <Select
            key={peer?.id}
            name="compare"
            aria-label="فعالیت برای مقایسه"
            defaultValue={peer?.id ?? ''}
            options={[
              { value: '', label: 'انتخاب فعالیت' },
              ...report.comparisonOptions.map(({ id, name, activityType }) => ({
                value: id,
                label: `${types[activityType]} · ${name}`,
              })),
            ]}
          />
        </label>
        <Button type="submit">مقایسه</Button>
      </form>
      {filters.compare && !peer && (
        <Alert tone="danger">فعالیت انتخاب‌شده برای مقایسه در دسترس نیست.</Alert>
      )}
      {!report.comparisonOptions.length && (
        <p className={muted}>فعالیت دیگری برای مقایسه در دسترس نیست.</p>
      )}
      {peer && (
        <div className="space-y-3">
          <p className={muted}>
            فعالیت دوم در بازهٔ خودش سنجیده می‌شود. فیلترهای فروش روی هر دو فعالیت اعمال می‌شوند.
            سفارش مشترک ممکن است در هر دو ستون ظاهر شود.
          </p>
          <Table label="خلاصهٔ مقایسه" headers={['شاخص', report.name, peer.name]}>
            {totalRows.map(([label, left, right]) => (
              <tr key={label}>
                <th scope="row" className={cell}>
                  {label}
                </th>
                <td className={cell}>{left}</td>
                <td className={cell}>{right}</td>
              </tr>
            ))}
          </Table>
          <details>
            <summary className="cursor-pointer text-sm font-semibold">
              وصول قطعی و خرید به تفکیک روز
            </summary>
            <Table label="مقایسهٔ روزانه" headers={['روز دوره', report.name, peer.name]}>
              {Array.from(
                { length: Math.max(base.daily.length, peer.daily.length) },
                (_, index) => (
                  <tr key={index}>
                    <th scope="row" className={cell}>
                      {integer(index + 1)}
                    </th>
                    {[base.daily[index], peer.daily[index]].map((day, column) => (
                      <td key={column} className={cell}>
                        {day
                          ? `${shortDay(day.day)} · ${money(day.collectedToman)} · ${integer(day.confirmedOrders)} خرید`
                          : '—'}
                      </td>
                    ))}
                  </tr>
                ),
              )}
            </Table>
          </details>
        </div>
      )}
    </Card>
  );
}
