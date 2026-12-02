import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { CaseReference } from '@/components/referral-policies/referral-risk-cases';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  binaryRiskSignals,
  riskLabels,
  similarityRiskSignals,
  type RiskPolicy,
  type RiskQueueSummary,
} from '@/lib/reward-policies/referral-risk';

const metricTones = {
  warning: 'bg-[var(--admin-color-warning-soft)] text-[var(--admin-color-warning)]',
  info: 'bg-[var(--admin-color-info-soft)] text-[var(--admin-color-info)]',
  danger: 'bg-[var(--admin-color-danger-soft)] text-[var(--admin-color-danger)]',
  success: 'bg-[var(--admin-color-success-soft)] text-[var(--admin-color-success)]',
};

const metrics: readonly [
  keyof RiskQueueSummary,
  string,
  string,
  AdminIconName,
  keyof typeof metricTones,
][] = [
  ['open', 'پرونده‌های باز', 'در صف بررسی یا دارای پاداش معلق', 'alerts', 'warning'],
  ['held', 'پاداش‌های معلق', 'پرونده‌هایی با تصمیم تعلیق پاداش', 'products', 'info'],
  ['overdue', 'مهلت‌گذشته', 'پرونده‌های باز با مهلت پایان‌یافته', 'clock', 'danger'],
  [
    'reviewedLastSevenDays',
    'بررسی دستی در ۷ روز اخیر',
    'پرونده‌های دارای تصمیم دستی در این بازه',
    'audit',
    'success',
  ],
];

export function ReferralRiskMetrics({ summary }: Readonly<{ summary: RiskQueueSummary | null }>) {
  return (
    <dl aria-label="شاخص‌های بررسی ریسک" className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {metrics.map(([key, label, description, icon, tone]) => (
        <div
          key={key}
          className="min-w-0 rounded-[var(--admin-radius-lg)] border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 shadow-[var(--admin-shadow-sm)]"
        >
          <div className="flex items-start justify-between gap-3">
            <dt className="text-sm font-bold leading-6">{label}</dt>
            <span
              className={`grid size-9 shrink-0 place-items-center rounded-lg ${metricTones[tone]}`}
            >
              <AdminIcon name={icon} className="size-5" />
            </span>
          </div>
          <dd className="text-2xl font-black tabular-nums">
            {summary ? (
              formatAdminInteger(summary[key])
            ) : (
              <span className="text-sm font-medium text-[var(--admin-color-muted)]">
                در دسترس نیست
              </span>
            )}
          </dd>
          <dd className="mt-2 text-xs leading-5 text-[var(--admin-color-muted)]">{description}</dd>
        </div>
      ))}
    </dl>
  );
}

export function ReferralRiskPolicySummary({
  policy,
  settingsHref,
}: Readonly<{ policy: RiskPolicy; settingsHref: string }>) {
  const { definition } = policy;
  const signals = definition.signals.filter(({ enabled }) => enabled);
  const exceptions = definition.exceptions;
  return (
    <Card
      title="نسخهٔ فعال سیاست"
      description={
        policy.publishedAt
          ? `نسخهٔ ${formatAdminInteger(policy.version ?? 0)} · ${formatAdminDateTime(policy.publishedAt)}`
          : 'سیاست پیش‌فرض سامانه'
      }
    >
      <div className="grid gap-6 xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div className="min-w-0 space-y-3">
          <h3 className="text-sm font-bold">سیگنال‌های فعال</h3>
          {signals.length ? (
            <TableScrollRegion label="سیگنال‌های فعال سیاست ریسک" className="rounded-lg">
              <table className="w-full min-w-[24rem] border-collapse text-sm">
                <thead className="bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
                  <tr>
                    {['سیگنال', 'بازه', 'آستانه', 'وزن'].map((label) => (
                      <th key={label} scope="col" className="px-3 py-2.5 text-start">
                        {label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[var(--admin-color-border)]">
                  {signals.map(({ code, weight, threshold, windowDays }) => (
                    <tr key={code}>
                      <th scope="row" className="px-3 py-2.5 text-start font-normal">
                        {riskLabels[code]}
                      </th>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {binaryRiskSignals.has(code)
                          ? '—'
                          : `${formatAdminInteger(windowDays)} روز`}
                      </td>
                      <td className="px-3 py-2.5 whitespace-nowrap">
                        {formatAdminInteger(threshold)}
                        {similarityRiskSignals.has(code)
                          ? '٪'
                          : code === 'FAST_PAYMENT'
                            ? ' ثانیه'
                            : ''}
                      </td>
                      <td className="px-3 py-2.5">{formatAdminInteger(weight)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </TableScrollRegion>
          ) : (
            <p className="text-sm text-[var(--admin-color-muted)]">
              هیچ سیگنالی در نسخهٔ جاری فعال نیست.
            </p>
          )}
        </div>
        <div className="min-w-0 space-y-4">
          <h3 className="text-sm font-bold">آستانه‌های امتیاز</h3>
          <dl className="grid grid-cols-3 gap-3 text-sm">
            {(
              [
                ['بررسی', definition.reviewAt],
                ['تعلیق', definition.holdAt],
                ['رد با شاهد قوی', definition.rejectAt],
              ] as const
            ).map(([label, value]) => (
              <div key={label} className="border-s-2 border-[var(--admin-color-border)] ps-2.5">
                <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
                <dd className="mt-1 font-black tabular-nums">{formatAdminInteger(value)}</dd>
              </div>
            ))}
          </dl>
          <p className="text-sm leading-6 text-[var(--admin-color-muted)]">
            حداقل {formatAdminInteger(definition.minSignals)} سیگنال منطبق · مهلت بررسی{' '}
            {formatAdminInteger(definition.reviewHours)} ساعت
          </p>
          <div className="space-y-2 border-t border-[var(--admin-color-border)] pt-4">
            <h3 className="text-sm font-bold">استثناهای موقت ثبت‌شده</h3>
            {exceptions.length ? (
              <ul className="divide-y divide-[var(--admin-color-border)] text-sm">
                {exceptions.map(({ attributionId, codes, reason, until }) => (
                  <li key={attributionId} className="space-y-1 py-2">
                    <p>
                      <CaseReference id={attributionId} /> · تا {formatAdminDateTime(until)}
                    </p>
                    <p className="text-xs text-[var(--admin-color-muted)]">
                      {codes.map((code) => riskLabels[code]).join('، ')}
                    </p>
                    <p className="[overflow-wrap:anywhere]">{reason}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-[var(--admin-color-muted)]">
                استثنایی در این نسخه ثبت نشده است.
              </p>
            )}
          </div>
          <ButtonLink href={settingsHref} size="sm" variant="outline">
            مشاهدهٔ تنظیمات ریسک
          </ButtonLink>
        </div>
      </div>
    </Card>
  );
}
