import type { ReactNode } from 'react';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { DonutChart } from '@/components/ui/donut-chart';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import type { CustomerClubDashboard } from '@/lib/reward-policies/customer-club-dashboard';
import { issuanceLabels } from '@/lib/reward-policies/growth-rollout';
import { actionLabels } from '@/lib/reward-policies/referral-risk';
import { walletIssueLabels } from '@/lib/reward-policies/wallet-maintenance';
import { cn } from '@/lib/ui/cn';

const percent = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 1 });
const unavailable = 'در دسترس نیست';
const count = (value: number | null | undefined) =>
  value == null ? unavailable : formatAdminInteger(value);
const amount = (value: number | null | undefined) =>
  value == null ? unavailable : formatAdminToman(value);

const metricTones = {
  primary:
    'border-[var(--admin-color-primary)] bg-[var(--admin-color-primary-soft)] text-[var(--admin-color-primary)]',
  success:
    'border-[var(--admin-color-border)] bg-[var(--admin-color-success-soft)] text-[var(--admin-color-success)]',
  warning:
    'border-[var(--admin-color-border)] bg-[var(--admin-color-warning-soft)] text-[var(--admin-color-warning)]',
  info: 'border-[var(--admin-color-border)] bg-[var(--admin-color-info-soft)] text-[var(--admin-color-info)]',
  neutral:
    'border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] text-[var(--admin-color-muted)]',
};

export function ClubCardTitle({
  icon,
  children,
}: Readonly<{ icon: AdminIconName; children: ReactNode }>) {
  return (
    <span className="flex items-center gap-2">
      <AdminIcon name={icon} className="size-4 shrink-0 text-[var(--admin-color-primary)]" />
      <span>{children}</span>
    </span>
  );
}

function Metric({
  label,
  value,
  scope,
  icon,
  unit,
  tone = 'neutral',
}: Readonly<{
  label: string;
  value?: number | string;
  scope: ReactNode;
  icon: AdminIconName;
  unit?: string;
  tone?: keyof typeof metricTones;
}>) {
  const valueSize =
    typeof value === 'number' && unit === 'تومان'
      ? value >= 100_000_000_000
        ? 'text-sm'
        : 'text-base'
      : value === undefined
        ? 'text-sm'
        : 'text-xl';
  return (
    <div
      className={cn(
        'flex min-w-0 flex-col gap-1.5 rounded-xl border p-3 shadow-[var(--admin-shadow-sm)]',
        metricTones[tone],
      )}
    >
      <AdminIcon name={icon} className="size-5 shrink-0" />
      <dt className="min-h-9 text-xs font-bold leading-5 text-[var(--admin-color-ink)]">{label}</dt>
      <dd className="flex flex-wrap items-baseline gap-x-1.5 text-[var(--admin-color-ink)]">
        <bdi
          className={cn('max-w-full font-black [overflow-wrap:anywhere] tabular-nums', valueSize)}
        >
          {typeof value === 'number' ? formatAdminInteger(value) : (value ?? unavailable)}
        </bdi>
        {unit && value !== undefined && <span className="text-xs font-semibold">{unit}</span>}
      </dd>
      <dd className="mt-auto pt-1 text-xs leading-5 text-[var(--admin-color-muted)]">{scope}</dd>
    </div>
  );
}

export function ClubKeyMetrics({
  data,
  periodLabel,
  riskHref,
}: Readonly<{ data: CustomerClubDashboard; periodLabel: string; riskHref?: string }>) {
  const riskCount = data.risks?.items.length;
  return (
    <dl
      aria-label="شاخص‌های باشگاه"
      className="grid gap-3 min-[26.25rem]:grid-cols-2 md:grid-cols-3 min-[87.5rem]:grid-cols-6"
    >
      <Metric
        icon="finance"
        label="اعتبار قابل استفاده"
        value={data.wallet?.totals.availableToman}
        unit="تومان"
        tone="primary"
        scope="آمادهٔ مصرف در خرید"
      />
      <Metric
        icon="inventory"
        label="اعتبار در انتظار فعال‌سازی"
        value={data.wallet?.totals.pendingToman}
        unit="تومان"
        tone="info"
        scope="ماندهٔ پاداش‌های فعال‌نشده"
      />
      <Metric
        icon="users"
        label="مشتریان دارای اعتبار فعال"
        value={data.activity?.activeCustomers}
        unit="نفر"
        scope="با ماندهٔ قابل مصرف"
      />
      <Metric
        icon="clock"
        label="اعتبار نزدیک به انقضا"
        value={data.activity?.expiringInSevenDaysToman}
        unit="تومان"
        tone="warning"
        scope="در ۷ روز آینده"
      />
      <Metric
        icon="gift"
        label="معرفی موفق"
        value={data.referrals?.converted}
        tone="success"
        scope={periodLabel}
      />
      <Metric
        icon="audit"
        label="پرونده‌های باز ریسک معرفی"
        value={
          riskCount !== undefined && data.risks?.hasMore ? 'بیش از ' + count(riskCount) : riskCount
        }
        scope={
          riskHref ? (
            <ButtonLink href={riskHref} variant="ghost" size="sm" className="min-h-0 px-0 text-xs">
              مشاهدهٔ پرونده‌ها
            </ButtonLink>
          ) : (
            'صف بررسی ریسک'
          )
        }
      />
    </dl>
  );
}

function SummaryValue({
  label,
  value,
  icon,
}: Readonly<{ label: string; value: string; icon: AdminIconName }>) {
  return (
    <div className="min-w-0 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3">
      <AdminIcon name={icon} className="mb-2 size-4 text-[var(--admin-color-primary)]" />
      <dt className="text-xs leading-5 text-[var(--admin-color-muted)]">{label}</dt>
      <dd className="mt-1 break-words text-sm font-black tabular-nums">{value}</dd>
    </div>
  );
}

export function ClubReferralOverview({
  referrals,
  periodLabel,
  reportHref,
  periodControl,
}: Readonly<{
  referrals: CustomerClubDashboard['referrals'];
  periodLabel: string;
  reportHref?: string;
  periodControl: ReactNode;
}>) {
  return (
    <Card
      title={<ClubCardTitle icon="users">معرفی دوستان</ClubCardTitle>}
      description={'ثبت‌شده در ' + periodLabel}
    >
      <div className="mb-2">{periodControl}</div>
      {!referrals ? (
        <Alert tone="warning">دریافت گزارش معرفی انجام نشد.</Alert>
      ) : (
        <>
          <dl className="grid gap-2 min-[420px]:grid-cols-2 xl:grid-cols-4">
            <SummaryValue icon="users" label="کل معرفی‌ها" value={count(referrals.registered)} />
            <SummaryValue icon="orders" label="معرفی موفق" value={count(referrals.converted)} />
            <SummaryValue
              icon="clock"
              label="پاداش در انتظار تعیین‌تکلیف"
              value={count(referrals.pending)}
            />
            <SummaryValue
              icon="gift"
              label="اعتبار پاداش صادرشده"
              value={amount(referrals.grantedToman)}
            />
          </dl>
          <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs leading-5 text-[var(--admin-color-muted)]">
            {referrals.registered > 0 ? (
              <span>نرخ تبدیل {percent.format(referrals.converted / referrals.registered)}</span>
            ) : (
              <span>در این بازه معرفی‌ای ثبت نشده است.</span>
            )}
            <span>هدیهٔ کسرشده از خرید اول {amount(referrals.buyerDiscountToman)}</span>
            {reportHref && (
              <ButtonLink className="ms-auto" href={reportHref} size="sm" variant="ghost">
                گزارش کامل معرفی
              </ButtonLink>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

export function ClubCreditSources({
  activity,
}: Readonly<{ activity: CustomerClubDashboard['activity'] }>) {
  const hasCredits =
    activity && (activity.purchaseIssuedToman > 0 || activity.referralIssuedToman > 0);
  return (
    <Card
      title={<ClubCardTitle icon="products">منابع اعتبار</ClubCardTitle>}
      description="کل اعتبار صادرشده از آغاز برنامه"
      className="min-w-0"
    >
      {activity ? (
        <>
          <DonutChart
            title="منابع اعتبار صادرشده به تومان"
            centerLabel="مجموع به تومان"
            compact
            segments={[
              {
                label: 'پاداش خرید',
                value: activity.purchaseIssuedToman,
                color: 'var(--admin-color-primary)',
              },
              {
                label: 'معرفی دوستان',
                value: activity.referralIssuedToman,
                color: 'var(--admin-color-info)',
              },
            ]}
          />
          {!hasCredits && (
            <p className="mt-3 text-xs text-[var(--admin-color-muted)]">
              هنوز اعتباری صادر نشده است.
            </p>
          )}
        </>
      ) : (
        <Alert tone="warning">دریافت منابع اعتبار انجام نشد.</Alert>
      )}
    </Card>
  );
}

export function ClubOperationsOverview({
  data,
  rolloutHref,
  reconciliationHref,
}: Readonly<{ data: CustomerClubDashboard; rolloutHref?: string; reconciliationHref?: string }>) {
  const { wallet, queue, issuance } = data;
  const modeTones = {
    LIVE: 'success',
    SHADOW: 'info',
    PAUSED: 'warning',
  } as const satisfies Record<keyof typeof issuanceLabels, BadgeTone>;
  const rows: { label: string; detail: string; value: ReactNode; icon: AdminIconName }[] = [
    {
      label: 'تعهد فعال کیف پول',
      detail: 'قابل مصرف در خرید',
      value: amount(wallet?.totals.availableToman),
      icon: 'finance',
    },
    {
      label: 'اعتبار رزروشده',
      detail: 'برای سفارش‌های باز',
      value: amount(wallet?.totals.reservedToman),
      icon: 'orders',
    },
    {
      label: 'پاداش آمادهٔ پردازش',
      detail: 'در صف پاداش خرید',
      value: count(queue?.due),
      icon: 'pulse',
    },
  ];
  return (
    <Card
      title={<ClubCardTitle icon="finance">تعهدات و صف پردازش</ClubCardTitle>}
      description={
        wallet
          ? 'گزارش مانده‌ها در ' + formatAdminDateTime(wallet.asOf)
          : 'مانده‌های کیف پول و وضعیت صدور'
      }
      className="min-w-0"
    >
      <dl className="grid gap-2">
        {rows.map(({ label, detail, value, icon }) => (
          <div
            key={label}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-2 gap-y-1 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)] p-2.5 min-[87.5rem]:grid-cols-[auto_minmax(0,1fr)_minmax(0,0.85fr)]"
          >
            <AdminIcon
              name={icon}
              className="row-span-2 mt-0.5 size-4 shrink-0 text-[var(--admin-color-primary)]"
            />
            <dt className="text-xs font-bold">
              {label}
              <span className="block pt-1 font-normal leading-5 text-[var(--admin-color-muted)]">
                {detail}
              </span>
            </dt>
            <dd className="text-sm font-bold tabular-nums [overflow-wrap:anywhere] min-[87.5rem]:self-center min-[87.5rem]:text-end min-[87.5rem]:text-xs">
              {value}
            </dd>
          </div>
        ))}
      </dl>
      <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
        {issuance ? (
          <Badge tone={modeTones[issuance.mode]} dot>
            {issuanceLabels[issuance.mode]}
          </Badge>
        ) : (
          <span className="text-[var(--admin-color-muted)]">وضعیت صدور در دسترس نیست</span>
        )}
        {queue && queue.failed > 0 && <Badge tone="danger">{count(queue.failed)} خطای نهایی</Badge>}
        {rolloutHref && (
          <ButtonLink href={rolloutHref} size="sm" variant="ghost">
            مرکز عملیات
          </ButtonLink>
        )}
        {reconciliationHref && (
          <ButtonLink href={reconciliationHref} size="sm" variant="ghost">
            تطبیق مالی
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}

export function ClubRiskCases({
  risks,
  wallet,
  riskHref,
  reconciliationHref,
}: Readonly<{
  risks: CustomerClubDashboard['risks'];
  wallet: CustomerClubDashboard['wallet'];
  riskHref?: string;
  reconciliationHref?: string;
}>) {
  return (
    <Card
      title={<ClubCardTitle icon="audit">پرونده‌های نیازمند بررسی</ClubCardTitle>}
      description="صف باز ریسک معرفی، به‌ترتیب مهلت رسیدگی"
      className="min-w-0"
    >
      {!risks ? (
        <Alert tone="warning">دریافت صف ریسک انجام نشد.</Alert>
      ) : risks.items.length ? (
        <TableScrollRegion label="پرونده‌های باز ریسک معرفی">
          <table className="w-full min-w-64 text-start text-xs">
            <caption className="sr-only">پرونده‌های باز ریسک معرفی</caption>
            <thead className="bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]">
              <tr>
                <th scope="col" className="px-2 py-2 text-start">
                  وضعیت پرونده
                </th>
                <th scope="col" className="px-2 py-2 text-start">
                  مهلت رسیدگی
                </th>
                {riskHref && (
                  <th scope="col" className="px-2 py-2 text-start">
                    اقدام
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--admin-color-border)]">
              {risks.items.slice(0, 4).map((item) => (
                <tr key={item.attributionId}>
                  <td className="px-2 py-2">
                    <Badge tone={item.action === 'HOLD' ? 'warning' : 'info'}>
                      {actionLabels[item.action]}
                    </Badge>
                  </td>
                  <td className="px-2 py-2">
                    {item.dueAt ? (
                      <time dateTime={item.dueAt}>{formatAdminDateTime(item.dueAt)}</time>
                    ) : (
                      '—'
                    )}
                    {item.overdue && (
                      <span className="mt-1 block text-[var(--admin-color-danger)]">
                        مهلت گذشته
                      </span>
                    )}
                  </td>
                  {riskHref && (
                    <td className="px-2 py-2">
                      <ButtonLink
                        aria-label={'بررسی پروندهٔ ' + item.attributionId}
                        href={riskHref + '?case=' + item.attributionId + '#risk-case'}
                        variant="outline"
                        size="sm"
                      >
                        بررسی
                      </ButtonLink>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </TableScrollRegion>
      ) : (
        <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm">
          پروندهٔ بازی در صف ریسک نیست.
        </p>
      )}
      {risks && risks.items.length > 4 && riskHref && (
        <ButtonLink className="mt-2" href={riskHref} variant="ghost" size="sm">
          مشاهدهٔ همهٔ پرونده‌ها
        </ButtonLink>
      )}
      <div className="mt-3 border-t border-[var(--admin-color-border)] pt-3 text-xs leading-5 text-[var(--admin-color-muted)]">
        {wallet?.issues.length ? (
          <>
            <p className="font-bold">
              موارد باز تطبیق کیف پول {wallet.hasMore ? 'بیش از ' : ''}
              {count(wallet.issues.length)}
            </p>
            <p className="mt-1">{walletIssueLabels[wallet.issues[0].code]}</p>
          </>
        ) : (
          <p>
            {wallet ? 'مورد بازی در تطبیق کیف پول نیست.' : 'گزارش تطبیق کیف پول در دسترس نیست.'}
          </p>
        )}
        {reconciliationHref && (
          <ButtonLink href={reconciliationHref} size="sm" variant="ghost">
            گزارش موارد تطبیق
          </ButtonLink>
        )}
      </div>
    </Card>
  );
}

const activityLabels = {
  GRANT: 'اعتبار صادر شد',
  ACTIVATE: 'اعتبار فعال شد',
  RESERVE: 'اعتبار رزرو شد',
  RELEASE: 'رزرو آزاد شد',
  CAPTURE: 'اعتبار در خرید مصرف شد',
  EXPIRE: 'اعتبار منقضی شد',
  REVOKE_GRANT: 'پاداش لغو شد',
  REVERSE_CAPTURE: 'اعتبار مصرفی بازگشت',
};

export function ClubRecentActivity({
  activity,
}: Readonly<{ activity: CustomerClubDashboard['activity'] }>) {
  return (
    <Card
      title={<ClubCardTitle icon="clock">آخرین رویدادها</ClubCardTitle>}
      description="گردش‌های اخیر دفتر کیف پول"
      className="min-w-0"
    >
      {!activity ? (
        <Alert tone="warning">دریافت رویدادهای کیف پول انجام نشد.</Alert>
      ) : activity.activity.length ? (
        <ol className="divide-y divide-[var(--admin-color-border)]">
          {activity.activity.map((item) => (
            <li key={item.id} className="flex items-start gap-2.5 py-2.5 first:pt-0">
              <span
                className="mt-1 size-2 shrink-0 rounded-full bg-[var(--admin-color-primary)]"
                aria-hidden="true"
              />
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-baseline justify-between gap-x-2">
                  <p className="text-xs font-bold">{activityLabels[item.kind]}</p>
                  <time
                    dateTime={item.recordedAt}
                    className="text-[0.7rem] leading-5 text-[var(--admin-color-muted)]"
                  >
                    {formatAdminDateTime(item.recordedAt)}
                  </time>
                </div>
                <p className="mt-1 break-words text-xs tabular-nums">{amount(item.amountToman)}</p>
              </div>
            </li>
          ))}
        </ol>
      ) : (
        <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm">
          هنوز رویدادی در دفتر کیف پول ثبت نشده است.
        </p>
      )}
    </Card>
  );
}
