import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import {
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';
import type { CustomerClubDashboard } from '@/lib/reward-policies/customer-club-dashboard';
import { ClubCardTitle } from './club-overview';

const months = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];
const issuedColor = 'var(--admin-color-primary)';
const capturedColor = 'var(--admin-color-success)';
const chart = { right: 472, left: 66, top: 14, bottom: 141 };
const compactNumber = new Intl.NumberFormat('fa-IR', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

function monthName(key: string) {
  return months[Number(key.slice(-2)) - 1];
}

export function ClubCreditTrend({
  activity,
}: Readonly<{ activity: CustomerClubDashboard['activity'] }>) {
  const rows = activity?.months ?? [];
  const maximum = Math.max(
    0,
    ...rows.flatMap(({ issuedToman, capturedToman }) => [issuedToman, capturedToman]),
  );
  const base = 10 ** Math.floor(Math.log10(Math.max(1, maximum / 4)));
  const step = ([1, 2, 5, 10].find((tick) => tick * base >= maximum / 4) ?? 10) * base;
  const x = (index: number) => chart.left + (index * (chart.right - chart.left)) / 11;
  const y = (amount: number) => chart.bottom - (amount / (step * 4)) * (chart.bottom - chart.top);
  const series = [
    { key: 'issuedToman', label: 'اعتبار صادرشده', color: issuedColor, dash: undefined },
    { key: 'capturedToman', label: 'اعتبار مصرف‌شده', color: capturedColor, dash: '5 3' },
  ] as const;

  return (
    <Card
      title={<ClubCardTitle icon="pulse">روند صدور و مصرف اعتبار</ClubCardTitle>}
      description="۱۲ ماه شمسی اخیر · تومان"
      className="min-w-0"
    >
      {!activity ? (
        <Alert tone="warning">دریافت روند اعتبار انجام نشد.</Alert>
      ) : maximum === 0 ? (
        <p className="grid min-h-36 place-items-center rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-center text-sm text-[var(--admin-color-muted)]">
          در این بازه صدور یا مصرف اعتباری ثبت نشده است.
        </p>
      ) : (
        <>
          <figure>
            <svg
              viewBox="0 0 490 168"
              className="mx-auto block w-full max-w-[42rem]"
              role="img"
              aria-label="روند ماهانهٔ مبلغ صدور و مصرف اعتبار کیف پول"
            >
              {[0, 1, 2, 3, 4].map((tick) => (
                <g key={tick}>
                  <line
                    x1={chart.left}
                    x2={chart.right}
                    y1={y(tick * step)}
                    y2={y(tick * step)}
                    stroke="var(--admin-color-border)"
                  />
                  <text
                    x="58"
                    y={y(tick * step) + 3}
                    direction="ltr"
                    textAnchor="end"
                    fill="var(--admin-color-muted)"
                    fontSize="10"
                  >
                    {compactNumber.format(tick * step)}
                  </text>
                </g>
              ))}
              {rows.map(
                ({ month }, index) =>
                  (index % 2 === 0 || index === 11) && (
                    <text
                      key={month}
                      x={x(index)}
                      y="161"
                      textAnchor="middle"
                      fill="var(--admin-color-muted)"
                      fontSize="10"
                    >
                      {monthName(month)}
                    </text>
                  ),
              )}
              {series.map(({ key, label, color, dash }) => (
                <g key={key}>
                  <polyline
                    fill="none"
                    stroke={color}
                    strokeWidth="2.5"
                    strokeDasharray={dash}
                    strokeLinejoin="round"
                    points={rows.map((row, index) => [x(index), y(row[key])].join(',')).join(' ')}
                  />
                  {rows.map((row, index) => (
                    <circle
                      key={row.month}
                      cx={x(index)}
                      cy={y(row[key])}
                      r="3"
                      fill="var(--admin-color-surface)"
                      stroke={color}
                      strokeWidth="1.7"
                    >
                      <title>{`${monthName(row.month)} · ${label} · ${formatAdminToman(row[key])}`}</title>
                    </circle>
                  ))}
                </g>
              ))}
            </svg>
            <figcaption className="mt-2 flex flex-wrap justify-center gap-x-4 gap-y-2 text-xs text-[var(--admin-color-muted)]">
              {series.map(({ key, label, color, dash }) => (
                <span key={key} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="w-4 border-t-2"
                    style={{ borderColor: color, borderTopStyle: dash ? 'dashed' : 'solid' }}
                  />
                  {label}
                </span>
              ))}
            </figcaption>
          </figure>
          <details className="mt-3 border-t border-[var(--admin-color-border)] pt-2 text-xs">
            <summary className="w-fit cursor-pointer rounded font-semibold text-[var(--admin-color-primary)]">
              مبالغ دقیق ماهانه
            </summary>
            <TableScrollRegion label="مبالغ ماهانهٔ صدور و مصرف" className="mt-2">
              <table className="w-full min-w-60">
                <caption className="sr-only">مبالغ به تومان</caption>
                <thead className="bg-[var(--admin-color-surface-subtle)]">
                  <tr>
                    <th scope="col" className="p-2 text-start">
                      ماه
                    </th>
                    <th scope="col" className="p-2 text-start">
                      صادرشده
                    </th>
                    <th scope="col" className="p-2 text-start">
                      مصرف‌شده
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--admin-color-border)]">
                  {rows.map(({ month, issuedToman, capturedToman }) => (
                    <tr key={month}>
                      <th scope="row" className="p-2 text-start font-semibold">
                        {monthName(month)} {toPersianDigits(month.slice(0, 4))}
                      </th>
                      <td className="p-2 tabular-nums">{formatAdminInteger(issuedToman)}</td>
                      <td className="p-2 tabular-nums">{formatAdminInteger(capturedToman)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScrollRegion>
          </details>
        </>
      )}
    </Card>
  );
}
