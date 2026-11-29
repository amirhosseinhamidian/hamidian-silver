import { cookies } from 'next/headers';
import { WalletCreditTrend } from '@/components/customer-club/club-credit-trend';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { LoyaltyReportFilters } from '@/components/reward-policies/loyalty-report-filters';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, TableScrollRegion, type DataTableColumn } from '@/components/ui/data-table';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import { readClubSource } from '@/lib/reward-policies/customer-club-dashboard';
import {
  formatLoyaltyDay,
  loyaltyFilters,
  loyaltyKindLabels,
  loyaltyMaxPage,
  loyaltyPeriodError,
  loyaltyReportPath,
  loyaltyReportQuery,
  loyaltySourceLabels,
  type LoyaltyReport,
  type LoyaltyTransaction,
} from '@/lib/reward-policies/loyalty-report';

export const dynamic = 'force-dynamic';
type Query = Record<string, string | string[] | undefined>;
const metrics: ReadonlyArray<{
  key: keyof LoyaltyReport['totals'];
  label: string;
  detail: string;
  icon: AdminIconName;
  tone: string;
}> = [
  {
    key: 'issuedToman',
    label: 'اعتبار صادرشده',
    detail: 'اعتبار ثبت‌شده برای مشتریان در این بازه',
    icon: 'products',
    tone: 'bg-[var(--admin-color-primary-soft)] text-[var(--admin-color-primary)]',
  },
  {
    key: 'consumedToman',
    label: 'اعتبار مصرف‌شده',
    detail: 'اعتبار تسویه‌شده در سفارش‌های مشتریان',
    icon: 'finance',
    tone: 'bg-[var(--admin-color-warning-soft)] text-[var(--admin-color-warning)]',
  },
  {
    key: 'expiredToman',
    label: 'اعتبار منقضی‌شده',
    detail: 'مبلغی که انقضای آن در دفتر ثبت شده است',
    icon: 'clock',
    tone: 'bg-[var(--admin-color-danger-soft)] text-[var(--admin-color-danger)]',
  },
  {
    key: 'returnedToman',
    label: 'اعتبار بازگشتی به کیف پول',
    detail: 'اعتبار مصرفی که دوباره به ماندهٔ قابل استفاده برگشته است',
    icon: 'audit',
    tone: 'bg-[var(--admin-color-success-soft)] text-[var(--admin-color-success)]',
  },
];
const tones = {
  GRANT: 'success',
  CAPTURE: 'info',
  EXPIRE: 'warning',
  REVERSE_CAPTURE: 'success',
} as const;
const defaultDetails = {
  GRANT: 'ثبت پاداش در کیف پول',
  CAPTURE: 'تسویهٔ اعتبار مصرفی در سفارش',
  EXPIRE: 'ثبت انقضای اعتبار',
  REVERSE_CAPTURE: 'برگشت اعتبار مصرف‌شده',
};

function SourceBreakdown({ report }: { report: LoyaltyReport | null }) {
  const share = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 1 });
  return (
    <Card
      title="سهم منابع از اعتبار"
      description="مبالغ صدور و مصرف در بازهٔ انتخابی"
      className="min-w-0"
    >
      {report ? (
        <TableScrollRegion className="rounded-lg" label="جدول سهم منابع اعتبار">
          <table className="w-full min-w-[24rem] border-collapse text-xs">
            <thead className="bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]">
              <tr>
                {['منبع اعتبار', 'صادرشده', 'مصرف‌شده', 'سهم از صدور'].map((label) => (
                  <th scope="col" key={label} className="p-3 text-start">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--admin-color-border)]">
              {report.sources.map(({ source, issuedToman, consumedToman }) => (
                <tr key={source}>
                  <th scope="row" className="p-3 text-start">
                    {loyaltySourceLabels[source]}
                  </th>
                  <td className="p-3 tabular-nums">{formatAdminToman(issuedToman)}</td>
                  <td className="p-3 tabular-nums">{formatAdminToman(consumedToman)}</td>
                  <td className="p-3">
                    {report.totals.issuedToman
                      ? share.format(issuedToman / report.totals.issuedToman)
                      : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
            <tfoot className="border-t border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] font-bold">
              <tr>
                <th scope="row" className="p-3 text-start">
                  مجموع
                </th>
                <td className="p-3">{formatAdminToman(report.totals.issuedToman)}</td>
                <td className="p-3">{formatAdminToman(report.totals.consumedToman)}</td>
                <td className="p-3">{report.totals.issuedToman ? share.format(1) : '—'}</td>
              </tr>
            </tfoot>
          </table>
        </TableScrollRegion>
      ) : (
        <p className="text-sm text-[var(--admin-color-muted)]">دادهٔ تفکیک منابع در دسترس نیست.</p>
      )}
    </Card>
  );
}

export default async function LoyaltyReportPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Query> }>) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: loyaltyReportPath,
  });
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const filters = loyaltyFilters(await searchParams);
  const canReadOrders = user.permissions.includes('orders.read');
  const report = filters.invalidPeriod
    ? null
    : ((await readClubSource(
        token,
        '/wallet/admin/maintenance/loyalty-report?' + loyaltyReportQuery(filters),
      )) as LoyaltyReport | null);
  const href = (page: number) =>
    loyaltyReportPath + '?' + loyaltyReportQuery({ ...filters, page }) + '#loyalty-transactions';
  const columns: DataTableColumn<LoyaltyTransaction>[] = [
    {
      id: 'day',
      header: 'تاریخ و زمان',
      cell: (row) => <time dateTime={row.recordedAt}>{formatAdminDateTime(row.recordedAt)}</time>,
    },
    {
      id: 'kind',
      header: 'نوع تراکنش',
      cell: (row) => <Badge tone={tones[row.kind]}>{loyaltyKindLabels[row.kind]}</Badge>,
    },
    {
      id: 'source',
      header: 'منبع اعتبار',
      cell: (row) => row.sources.map((source) => loyaltySourceLabels[source]).join('، '),
    },
    {
      id: 'amount',
      header: 'مبلغ',
      cell: (row) => (
        <span className="font-bold tabular-nums">{formatAdminToman(row.amountToman)}</span>
      ),
    },
    {
      id: 'reference',
      header: 'شمارهٔ مرجع یا سفارش',
      cell: (row) =>
        canReadOrders && row.orders.length ? (
          <ul className="space-y-1">
            {row.orders.map(({ id, number }) => (
              <li key={id}>
                <ButtonLink href={'/orders?orderId=' + id} size="sm" variant="ghost">
                  <bdi>{number}</bdi>
                </ButtonLink>
              </li>
            ))}
          </ul>
        ) : (
          <bdi title={row.id}>{row.id.slice(0, 8).toUpperCase()}</bdi>
        ),
    },
    {
      id: 'detail',
      header: 'جزئیات',
      cell: (row) => (
        <details className="min-w-40">
          <summary className="cursor-pointer font-semibold text-[var(--admin-color-primary)]">
            {defaultDetails[row.kind]}
          </summary>
          <p className="mt-2 break-all text-xs text-[var(--admin-color-muted)]">
            شناسهٔ ثبت <bdi>{row.id}</bdi>
          </p>
          <p className="mt-1 text-xs">{formatAdminInteger(row.movementCount)} گردش در دفتر</p>
          {row.reason && <p className="mt-1 text-xs [overflow-wrap:anywhere]">{row.reason}</p>}
        </details>
      ),
    },
  ];
  const periodLabel = formatLoyaltyDay(filters.from) + ' تا ' + formatLoyaltyDay(filters.to);

  return (
    <main className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">گزارش وفاداری</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            در بازهٔ انتخابی چقدر اعتبار صادر، مصرف، منقضی یا به کیف پول بازگردانده شده است؟
          </p>
        </div>
        <ButtonLink href="/reward-policies/maintenance" size="sm" variant="outline">
          تعهدات و تطبیق کیف پول
        </ButtonLink>
      </header>
      <LoyaltyReportFilters
        key={loyaltyReportQuery(filters).toString()}
        filters={filters}
        items={report?.items ?? []}
        canReadOrders={canReadOrders}
      />
      {filters.invalidPeriod && <Alert tone="danger">{loyaltyPeriodError}</Alert>}
      {!filters.invalidPeriod && !report && (
        <Alert tone="warning">گزارش وفاداری در دسترس نیست. صفحه را دوباره بارگیری کنید.</Alert>
      )}

      {!filters.invalidPeriod && (
        <>
          <dl
            className="grid gap-4 sm:grid-cols-2 min-[88rem]:grid-cols-4"
            aria-label="شاخص‌های وفاداری"
          >
            {metrics.map(({ key, label, detail, icon, tone }) => (
              <div
                key={key}
                className="min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
              >
                <div className="flex items-start justify-between gap-3">
                  <dt className="text-sm font-bold leading-6">{label}</dt>
                  <span className={`grid size-9 shrink-0 place-items-center rounded-lg ${tone}`}>
                    <AdminIcon name={icon} className="size-5" />
                  </span>
                </div>
                <dd className="mt-1 break-words text-lg font-black tabular-nums">
                  {report ? formatAdminToman(report.totals[key]) : 'در دسترس نیست'}
                </dd>
                <dd className="mt-2 text-xs leading-6 text-[var(--admin-color-muted)]">{detail}</dd>
              </div>
            ))}
          </dl>
          <div className="grid items-start gap-5 min-[88rem]:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
            <WalletCreditTrend
              periodLabel={periodLabel}
              periodUnit="روز"
              rows={
                report?.daily.map(({ day, issuedToman, consumedToman }) => ({
                  key: day,
                  label: formatLoyaltyDay(day, false),
                  fullLabel: formatLoyaltyDay(day),
                  issuedToman,
                  capturedToman: consumedToman,
                })) ?? null
              }
            />
            <SourceBreakdown report={report} />
          </div>
          <section
            id="loyalty-transactions"
            aria-labelledby="loyalty-transactions-title"
            className="scroll-mt-20 space-y-3"
          >
            <h2 id="loyalty-transactions-title" className="text-lg font-bold">
              تراکنش‌های اعتبار
            </h2>
            <DataTable
              caption="تراکنش‌های اعتبار"
              rows={report?.items ?? []}
              getRowKey={(row) => row.id + ':' + row.kind}
              columns={columns}
              error={report ? undefined : { description: 'جدول تراکنش‌ها دریافت نشد.' }}
              emptyTitle="تراکنشی مطابق این فیلتر ثبت نشده است"
            />
            {report && (report.page > 1 || report.hasMore) && (
              <nav
                aria-label="صفحه‌بندی تراکنش‌ها"
                className="flex flex-wrap items-center gap-3 text-sm"
              >
                {report.page > 1 && (
                  <ButtonLink href={href(report.page - 1)} size="sm" variant="outline">
                    صفحهٔ قبل
                  </ButtonLink>
                )}
                <span>صفحهٔ {formatAdminInteger(report.page)}</span>
                {report.hasMore && report.page < loyaltyMaxPage && (
                  <ButtonLink href={href(report.page + 1)} size="sm" variant="outline">
                    صفحهٔ بعد
                  </ButtonLink>
                )}
              </nav>
            )}
          </section>
        </>
      )}
    </main>
  );
}
