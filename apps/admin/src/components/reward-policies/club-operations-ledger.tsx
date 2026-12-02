import { ClubCardTitle } from '@/components/customer-club/club-overview';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import {
  clubOperationsPath,
  clubWalletOperationLabels,
  type ClubOperationsData,
} from '@/lib/reward-policies/club-operations';

type Report = ClubOperationsData['report'];
type Period = 7 | 30;
const series = [
  { key: 'issued', label: 'صدور اعتبار', color: 'var(--admin-color-primary)' },
  { key: 'activated', label: 'فعال‌سازی اعتبار', color: 'var(--admin-color-success)' },
  { key: 'returned', label: 'بازگشت اعتبار', color: 'var(--admin-color-warning)' },
] as const;

const kinds = ['GRANT', 'CAPTURE', 'EXPIRE', 'REVERSE_CAPTURE'] as const;
const dayLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
const chartLabel = (day: string) => dayLabel.format(new Date(day + 'T00:00:00Z'));
const number = new Intl.NumberFormat('fa-IR', { notation: 'compact', maximumFractionDigits: 1 });

export function ClubOperationsTrend({ report, days }: { report: Report; days: Period }) {
  const daily = report?.daily ?? [];
  const largest = Math.max(0, ...daily.flatMap((row) => series.map(({ key }) => row[key])));
  const magnitude = 10 ** Math.floor(Math.log10(Math.max(1, largest / 4)));
  const step = ([1, 2, 5, 10].find((tick) => tick * magnitude >= largest / 4) ?? 10) * magnitude;
  const height = (value: number) => (value * 132) / (4 * step);
  const groupWidth = 388 / days;
  const barWidth = Math.min(12, groupWidth / 4.5);
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="pulse">روند عملیات دفتر کیف پول</ClubCardTitle>}
      description={formatAdminInteger(days) + ' روز اخیر به وقت تهران · تعداد عملیات'}
    >
      {!report ? (
        <Alert tone="warning">دریافت روند عملیات انجام نشد.</Alert>
      ) : largest === 0 ? (
        <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm">
          در این بازه صدور، فعال‌سازی یا بازگشت اعتبار ثبت نشده است.
        </p>
      ) : (
        <figure>
          <svg
            viewBox="0 0 438 178"
            className="block w-full"
            role="img"
            aria-label="مقایسهٔ تعداد صدور، فعال‌سازی و بازگشت اعتبار در هر روز"
          >
            {[0, 1, 2, 3, 4].map((tick) => (
              <g key={tick}>
                <line
                  x1="40"
                  x2="430"
                  y1={145 - height(tick * step)}
                  y2={145 - height(tick * step)}
                  stroke="var(--admin-color-border)"
                />
                <text
                  x="35"
                  y={148 - height(tick * step)}
                  direction="ltr"
                  textAnchor="end"
                  fontSize="10"
                  fill="var(--admin-color-muted)"
                >
                  {number.format(tick * step)}
                </text>
              </g>
            ))}
            {daily.map((row, index) => {
              const x = 40 + (index + 0.5) * groupWidth;
              return (
                <g key={row.day}>
                  {series.map(({ key, label, color }, offset) => (
                    <rect
                      key={key}
                      x={x + (offset - 1.5) * barWidth}
                      y={145 - height(row[key])}
                      width={barWidth * 0.82}
                      height={height(row[key])}
                      rx="1.5"
                      fill={color}
                    >
                      <title>
                        {chartLabel(row.day) + ' · ' + label + ' · ' + formatAdminInteger(row[key])}
                      </title>
                    </rect>
                  ))}
                  {(days === 7 || index % 5 === 0 || index === daily.length - 1) && (
                    <text
                      x={x}
                      y="164"
                      textAnchor="middle"
                      fontSize="9"
                      fill="var(--admin-color-muted)"
                    >
                      {chartLabel(row.day)}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          <figcaption className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs">
            {series.map(({ key, label, color }) => (
              <span key={key} className="flex items-center gap-1.5">
                <span
                  className="size-2 rounded-sm"
                  aria-hidden="true"
                  style={{ backgroundColor: color }}
                />
                {label}
              </span>
            ))}
          </figcaption>
        </figure>
      )}
      {report && (
        <details className="mt-5 border-t border-[var(--admin-color-border)] pt-3 text-sm">
          <summary className="w-fit cursor-pointer font-semibold text-[var(--admin-color-primary)]">
            تعداد دقیق روزانه
          </summary>
          <TableScrollRegion label="تعداد روزانهٔ عملیات کیف پول" className="mt-3">
            <table className="w-full min-w-64 text-xs">
              <caption className="sr-only">تعداد روزانهٔ عملیات کیف پول</caption>
              <thead className="bg-[var(--admin-color-surface-subtle)]">
                <tr>
                  <th scope="col" className="p-2 text-start">
                    تاریخ
                  </th>
                  {series.map(({ key, label }) => (
                    <th key={key} scope="col" className="p-2 text-start">
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--admin-color-border)]">
                {daily.map((row) => (
                  <tr key={row.day}>
                    <th scope="row" className="p-2 text-start font-medium">
                      <time dateTime={row.day}>{chartLabel(row.day)}</time>
                    </th>
                    {series.map(({ key }) => (
                      <td key={key} className="p-2 tabular-nums">
                        {formatAdminInteger(row[key])}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </TableScrollRegion>
        </details>
      )}
    </Card>
  );
}

export function ClubOperationsFinance({ report, days }: { report: Report; days: Period }) {
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="finance">خلاصهٔ مالی باشگاه</ClubCardTitle>}
      description={'گردش‌های ثبت‌شده در ' + formatAdminInteger(days) + ' روز اخیر'}
    >
      {report ? (
        <dl className="grid gap-3">
          {kinds.map((kind) => (
            <div
              key={kind}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-lg bg-[var(--admin-color-surface-subtle)] px-3.5 py-3 text-sm"
            >
              <dt>{clubWalletOperationLabels[kind]}</dt>
              <dd className="font-bold tabular-nums">
                {formatAdminToman(report.totals.find((row) => row.kind === kind)?.amountToman ?? 0)}
              </dd>
            </div>
          ))}
        </dl>
      ) : (
        <Alert tone="warning">دریافت خلاصهٔ مالی انجام نشد.</Alert>
      )}
    </Card>
  );
}

export function ClubOperationsHistory({ report, days }: { report: Report; days: Period }) {
  const href = (page: number) =>
    clubOperationsPath + '?days=' + days + '&page=' + page + '#operation-history';
  return (
    <Card
      id="operation-history"
      className="min-w-0 scroll-mt-20"
      title={<ClubCardTitle icon="clock">تاریخچهٔ عملیات کیف پول</ClubCardTitle>}
      description={'گردش‌های نهایی دفتر در ' + formatAdminInteger(days) + ' روز اخیر'}
    >
      {!report ? (
        <Alert tone="warning">دریافت تاریخچه انجام نشد.</Alert>
      ) : (
        <>
          {report.items.length === 0 ? (
            <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm">
              {report.page === 1
                ? 'در این بازه عملیاتی ثبت نشده است.'
                : 'در این صفحه عملیاتی برای نمایش نیست.'}
            </p>
          ) : (
            <TableScrollRegion label="تاریخچهٔ عملیات دفتر کیف پول">
              <table className="w-full min-w-[33rem] text-sm">
                <caption className="sr-only">تاریخچهٔ عملیات دفتر کیف پول</caption>
                <thead className="bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
                  <tr>
                    {['زمان', 'نوع عملیات', 'مبلغ', 'مرجع ثبت', 'عامل ثبت'].map((label) => (
                      <th key={label} scope="col" className="p-3 text-start">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--admin-color-border)]">
                  {report.items.map((row) => (
                    <tr key={row.id}>
                      <td className="p-3 text-xs">
                        <time dateTime={row.recordedAt}>{formatAdminDateTime(row.recordedAt)}</time>
                      </td>
                      <th scope="row" className="p-3 text-start font-semibold">
                        {
                          clubWalletOperationLabels[
                            row.kind as keyof typeof clubWalletOperationLabels
                          ]
                        }
                      </th>
                      <td className="p-3 whitespace-nowrap tabular-nums">
                        {formatAdminToman(row.amountToman)}
                      </td>
                      <td className="p-3">
                        <bdi title={row.id} className="font-mono text-xs">
                          {row.id.slice(0, 8)}
                        </bdi>
                      </td>
                      <td className="p-3">
                        <Badge tone="neutral">
                          {row.recordedByAdmin ? 'کاربر مدیر' : 'سامانه'}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScrollRegion>
          )}
          {(report.page > 1 || report.hasMore) && (
            <nav
              aria-label="صفحه‌بندی تاریخچهٔ کیف پول"
              className="mt-4 flex flex-wrap items-center gap-2"
            >
              {report.page > 1 && (
                <ButtonLink href={href(report.page - 1)} size="sm" variant="outline">
                  صفحهٔ قبل
                </ButtonLink>
              )}
              <span className="text-xs">صفحهٔ {formatAdminInteger(report.page)}</span>
              {report.hasMore && report.page < 10_000 && (
                <ButtonLink href={href(report.page + 1)} size="sm" variant="outline">
                  صفحهٔ بعد
                </ButtonLink>
              )}
            </nav>
          )}
        </>
      )}
    </Card>
  );
}
