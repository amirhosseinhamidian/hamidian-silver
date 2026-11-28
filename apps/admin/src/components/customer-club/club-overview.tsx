import type { ReactNode } from 'react';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DonutChart } from '@/components/ui/donut-chart';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import type { CustomerClubDashboard } from '@/lib/reward-policies/customer-club-dashboard';
import { issuanceLabels } from '@/lib/reward-policies/growth-rollout';

const percent = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 1 });
const unavailable = 'در دسترس نیست';
const count = (value: number | null | undefined) =>
  value == null ? unavailable : formatAdminInteger(value);
const amount = (value: number | null | undefined) =>
  value == null ? unavailable : formatAdminToman(value);

function Metric({
  label,
  value,
  scope,
  icon,
}: Readonly<{ label: string; value: string; scope: string; icon: AdminIconName }>) {
  return (
    <div className="min-w-0 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 shadow-[var(--admin-shadow-sm)]">
      <div className="flex items-center gap-2.5">
        <AdminIcon
          name={icon}
          className="size-8 shrink-0 rounded-lg bg-[var(--admin-color-primary-soft)] p-1.5 text-[var(--admin-color-primary)]"
        />
        <dt className="text-sm font-semibold">{label}</dt>
      </div>
      <dd className="mt-3 break-words text-lg font-black tabular-nums text-[var(--admin-color-ink)] sm:text-xl">
        {value}
      </dd>
      <dd className="mt-1 text-xs text-[var(--admin-color-muted)]">{scope}</dd>
    </div>
  );
}

export function ClubKeyMetrics({
  data,
  periodLabel,
}: Readonly<{ data: CustomerClubDashboard; periodLabel: string }>) {
  return (
    <dl aria-label="شاخص‌های باشگاه" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Metric
        icon="finance"
        label="ماندهٔ فعال ثبت‌شده"
        value={amount(data.wallet?.totals.availableToman)}
        scope="وضعیت فعلی دفتر کیف پول"
      />
      <Metric
        icon="users"
        label="معرفی ثبت‌شده"
        value={count(data.referrals?.registered)}
        scope={periodLabel}
      />
      <Metric
        icon="orders"
        label="تبدیل معرفی به خرید"
        value={
          data.referrals
            ? data.referrals.registered
              ? percent.format(data.referrals.converted / data.referrals.registered)
              : 'بدون معرفی'
            : unavailable
        }
        scope={periodLabel}
      />
      <Metric
        icon="pulse"
        label="کارهای سررسیدشدهٔ پاداش خرید"
        value={count(data.queue?.due)}
        scope="وضعیت فعلی صف پردازش"
      />
    </dl>
  );
}

export function ClubReferralOverview({
  referrals,
  periodLabel,
  reportHref,
}: Readonly<{
  referrals: CustomerClubDashboard['referrals'];
  periodLabel: string;
  reportHref?: string;
}>) {
  return (
    <Card title="عملکرد معرفی دوستان" description={`معرفی‌های ثبت‌شده در ${periodLabel}`}>
      {!referrals ? (
        <Alert tone="warning">دریافت گزارش معرفی انجام نشد.</Alert>
      ) : !referrals.registered ? (
        <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm">
          در این بازه معرفی‌ای ثبت نشده است.
        </p>
      ) : (
        <div className="space-y-4">
          <DonutChart
            title="وضعیت معرفی‌ها به تفکیک نتیجه"
            centerLabel="معرفی ثبت‌شده"
            segments={[
              { label: 'تأییدشده', value: referrals.approved, color: 'var(--admin-color-success)' },
              { label: 'در انتظار', value: referrals.pending, color: 'var(--admin-color-primary)' },
              { label: 'ردشده', value: referrals.rejected, color: 'var(--admin-color-danger)' },
              { label: 'منقضی‌شده', value: referrals.expired, color: 'var(--admin-color-subtle)' },
            ]}
          />
          <dl className="grid gap-x-4 gap-y-3 border-t border-[var(--admin-color-border)] pt-4 text-sm sm:grid-cols-2">
            <Value label="خرید اول واجد شرایط و تحویل‌شده" value={count(referrals.converted)} />
            <Value label="معرفی دارای پرچم ریسک" value={count(referrals.flagged)} />
            <Value label="اعتبار صادرشده" value={amount(referrals.grantedToman)} />
            <Value label="هدیهٔ کسرشده از خرید اول" value={amount(referrals.buyerDiscountToman)} />
          </dl>
        </div>
      )}
      {reportHref && (
        <ButtonLink className="mt-4" href={reportHref} size="sm" variant="outline">
          گزارش کامل معرفی
        </ButtonLink>
      )}
    </Card>
  );
}

function Value({ label, value }: Readonly<{ label: string; value: string }>) {
  return (
    <div className="space-y-1">
      <dt className="text-xs text-[var(--admin-color-muted)]">{label}</dt>
      <dd className="font-semibold tabular-nums">{value}</dd>
    </div>
  );
}

type Row = Readonly<{ label: string; value: ReactNode; href?: string; action?: string }>;

export function ClubOperationsOverview({
  data,
  rolloutHref,
  reconciliationHref,
}: Readonly<{
  data: CustomerClubDashboard;
  rolloutHref?: string;
  reconciliationHref?: string;
}>) {
  const { wallet, queue, issuance } = data;
  const issueCount = wallet
    ? `${wallet.hasMore ? 'بیش از ' : ''}${count(wallet.issues.length)}`
    : unavailable;
  const modeTone: BadgeTone = issuance?.mode === 'LIVE' ? 'success' : 'warning';
  const rows: Row[] = [
    {
      label: 'وضعیت صدور اعتبار جدید',
      value: issuance ? (
        <Badge tone={modeTone} dot>
          {issuanceLabels[issuance.mode]}
        </Badge>
      ) : (
        unavailable
      ),
      href: rolloutHref,
      action: 'کنترل صدور',
    },
    {
      label: 'پاداش خرید با خطای نهایی',
      value:
        queue && queue.failed > 0 ? (
          <Badge tone="danger">{count(queue.failed)}</Badge>
        ) : (
          count(queue?.failed)
        ),
      href: rolloutHref,
      action: 'پیگیری صف',
    },
    {
      label: 'موارد باز در تطبیق کیف پول',
      value: issueCount,
      href: reconciliationHref,
      action: 'مشاهدهٔ گزارش',
    },
  ];

  return (
    <Card
      title="وضعیت عملیات و تعهد کیف پول"
      description="برای پیگیری صف، صدور یا اختلاف مالی از مقصد هر ردیف وارد شو."
    >
      <table className="w-full table-fixed text-start text-sm">
        <caption className="sr-only">وضعیت فعلی عملیات باشگاه</caption>
        <thead className="border-b border-[var(--admin-color-border)] text-xs text-[var(--admin-color-muted)]">
          <tr>
            <th scope="col" className="w-1/2 pb-2 text-start font-semibold">
              موضوع
            </th>
            <th scope="col" className="pb-2 text-start font-semibold">
              وضعیت فعلی
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[var(--admin-color-border)]">
          {rows.map(({ label, value, href, action }) => (
            <tr key={label} className="align-top">
              <th scope="row" className="py-2.5 pe-2 text-start font-semibold">
                {label}
              </th>
              <td className="py-2.5">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <span>{value}</span>
                  {href && (
                    <ButtonLink href={href} size="sm" variant="ghost">
                      {action}
                    </ButtonLink>
                  )}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="mt-3 border-t border-[var(--admin-color-border)] pt-4">
        <dl className="grid gap-3 sm:grid-cols-2">
          <Value label="در انتظار فعال‌سازی" value={amount(wallet?.totals.pendingToman)} />
          <Value label="رزروشده برای سفارش‌ها" value={amount(wallet?.totals.reservedToman)} />
        </dl>
        {wallet && (
          <p className="mt-3 text-xs text-[var(--admin-color-muted)]">
            زمان ثبت مانده‌ها {formatAdminDateTime(wallet.asOf)}
          </p>
        )}
      </div>
    </Card>
  );
}
