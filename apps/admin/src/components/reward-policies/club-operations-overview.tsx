import type { ReactNode } from 'react';
import { ClubCardTitle } from '@/components/customer-club/club-overview';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import {
  isClubOperationsCount,
  type ClubOperationsData,
} from '@/lib/reward-policies/club-operations';
import { apiFlagLabels, type ApiFlag } from '@/lib/reward-policies/growth-rollout';

const unavailable = 'در دسترس نیست';
const count = (value?: number | null) => (value == null ? unavailable : formatAdminInteger(value));
const money = (value?: number | null) => (value == null ? unavailable : formatAdminToman(value));
const measure = (value: unknown) =>
  isClubOperationsCount(value) ? formatAdminInteger(value) : unavailable;
const countQueue = (queue: { hasMore: boolean; length: number } | null) =>
  queue ? (queue.hasMore ? 'بیش از ' : '') + count(queue.length) : unavailable;
const metricTones = {
  success: 'bg-[var(--admin-color-success-soft)] text-[var(--admin-color-success)]',
  warning: 'bg-[var(--admin-color-warning-soft)] text-[var(--admin-color-warning)]',
  danger: 'bg-[var(--admin-color-danger-soft)] text-[var(--admin-color-danger)]',
  info: 'bg-[var(--admin-color-info-soft)] text-[var(--admin-color-info)]',
} as const;

export function ClubOperationsMetrics({ data }: { data: ClubOperationsData }) {
  const { wallet, risks, referrals, report } = data;
  const metrics: {
    label: string;
    value: string;
    description: string;
    icon: AdminIconName;
    tone: keyof typeof metricTones;
  }[] = [
    {
      label: 'اعتبار فعال',
      value: money(wallet?.totals.availableToman),
      description: 'ماندهٔ قابل مصرف مشتریان',
      icon: 'finance',
      tone: 'success',
    },
    {
      label: 'در انتظار فعال‌سازی',
      value: money(wallet?.totals.pendingToman),
      description: 'ماندهٔ پاداش فعال‌نشده',
      icon: 'clock',
      tone: 'warning',
    },
    {
      label: 'پرونده‌های نیازمند بررسی',
      value: countQueue(risks && { length: risks.items.length, hasMore: risks.hasMore }),
      description: 'پرونده‌های باز ریسک معرفی',
      icon: 'audit',
      tone: 'danger',
    },
    {
      label: 'پاداش معرفیِ در انتظار',
      value: count(referrals?.pending),
      description: 'از معرفی‌های ثبت‌شده در ۳۰ روز اخیر',
      icon: 'gift',
      tone: 'info',
    },
    {
      label: 'اعتبار نزدیک به انقضا',
      value: report ? count(report.expiringCustomers) + ' مشتری' : unavailable,
      description: 'ماندهٔ قابل مصرف با سررسید در ۷ روز آینده',
      icon: 'clock',
      tone: 'warning',
    },
  ];

  return (
    <dl
      aria-label="شاخص‌های عملیات باشگاه"
      className="grid gap-4 min-[27rem]:grid-cols-2 md:grid-cols-3 min-[90rem]:grid-cols-5"
    >
      {metrics.map(({ label, value, description, icon, tone }) => (
        <div
          key={label}
          className="min-w-0 space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 shadow-[var(--admin-shadow-sm)]"
        >
          <div className="flex items-center gap-2.5">
            <AdminIcon
              name={icon}
              className={'size-8 shrink-0 rounded-lg p-1.5 ' + metricTones[tone]}
            />
            <dt className="text-sm font-bold leading-5">{label}</dt>
          </div>
          <dd className="break-words text-lg font-black tabular-nums">{value}</dd>
          <dd className="text-xs leading-5 text-[var(--admin-color-muted)]">{description}</dd>
        </div>
      ))}
    </dl>
  );
}

type Measurement = {
  label: string;
  value: ReactNode;
  detail?: string;
  href?: string;
  action?: string;
};
function Measurements({ rows }: { rows: readonly Measurement[] }) {
  return (
    <dl className="divide-y divide-[var(--admin-color-border)]">
      {rows.map(({ label, value, detail, href, action }) => (
        <div
          key={label}
          className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 py-3 first:pt-0 last:pb-0"
        >
          <dt className="min-w-0 text-sm font-semibold">
            {label}
            {detail && (
              <span className="mt-1 block text-xs font-normal leading-5 text-[var(--admin-color-muted)]">
                {detail}
              </span>
            )}
          </dt>
          <dd className="flex min-w-0 flex-wrap items-center gap-2.5 text-sm font-bold tabular-nums">
            <span className="min-w-0 break-words">{value}</span>
            {href && (
              <ButtonLink href={href} size="sm" variant="outline">
                {action}
              </ButtonLink>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}

export function ClubProcessingQueue({
  data,
  riskHref,
  referralHref,
  walletHref,
}: {
  data: ClubOperationsData;
  riskHref?: string;
  referralHref?: string;
  walletHref?: string;
}) {
  const { queue, oldestDueAt, referrals, risks, wallet } = data;
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="pulse">صف پردازش و عملیات</ClubCardTitle>}
      description="کارهای سررسیدشده و موارد قابل پیگیری"
    >
      <Measurements
        rows={[
          {
            label: 'کارهای سررسیدشدهٔ پاداش خرید',
            value: count(queue?.due),
            detail: oldestDueAt
              ? 'قدیمی‌ترین سررسید ' + formatAdminDateTime(oldestDueAt)
              : undefined,
          },
          {
            label: 'پاداش معرفی در انتظار',
            value: count(referrals?.pending),
            detail: 'معرفی‌های ۳۰ روز اخیر',
            href: referralHref ? referralHref + '?days=30&status=PENDING' : undefined,
            action: 'گزارش معرفی',
          },
          {
            label: 'پرونده‌های باز ریسک معرفی',
            value: countQueue(risks && { length: risks.items.length, hasMore: risks.hasMore }),
            href: riskHref,
            action: 'بررسی پرونده‌ها',
          },
          {
            label: 'موارد باز تطبیق کیف پول',
            value: countQueue(wallet && { length: wallet.issues.length, hasMore: wallet.hasMore }),
            href: walletHref,
            action: 'گزارش تطبیق',
          },
          {
            label: 'اعتبار سررسیدگذشته',
            value: money(wallet?.totals.awaitingExpiryToman),
            detail: 'در انتظار ثبت انقضا در دفتر کیف پول',
          },
        ]}
      />
    </Card>
  );
}

const visibleFlags: readonly ApiFlag[] = [
  'walletCheckoutEnabled',
  'referralsEnabled',
  'walletActivationSmsEnabled',
  'purchaseRewardWorkerEnabled',
  'referralGrantWorkerEnabled',
  'referralRiskWorkerEnabled',
  'walletMaintenanceEnabled',
  'campaignPromotionsEnabled',
];

export function ClubEnvironmentFlags({ flags }: { flags: ClubOperationsData['flags'] }) {
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="settings">وضعیت تنظیمات API</ClubCardTitle>}
      description="پرچم‌های فقط‌خواندنی از پیکربندی سرویس"
    >
      <Measurements
        rows={visibleFlags.map((key) => ({
          label: apiFlagLabels[key],
          value:
            typeof flags?.[key] === 'boolean' ? (
              <Badge dot tone={flags[key] ? 'success' : 'neutral'}>
                {flags[key] ? 'روشن' : 'خاموش'}
              </Badge>
            ) : (
              unavailable
            ),
        }))}
      />
    </Card>
  );
}

export function ClubOperationsWarnings({
  data,
  riskHref,
  paymentHref,
}: {
  data: ClubOperationsData;
  riskHref?: string;
  paymentHref?: string;
}) {
  const { queue, risks, payments, report } = data;
  const late = risks?.items.filter(({ overdue }) => overdue).length;
  const warningTotal = (value: number | undefined, tone: BadgeTone) =>
    value === undefined ? (
      unavailable
    ) : (
      <Badge tone={value > 0 ? tone : 'neutral'}>{count(value)}</Badge>
    );
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="alerts">هشدارها و ریسک</ClubCardTitle>}
      description="مواردی که مدیر باید بررسی کند"
    >
      <Measurements
        rows={[
          { label: 'خطای نهایی صف پاداش خرید', value: warningTotal(queue?.failed, 'danger') },
          {
            label: 'پروندهٔ ریسک با مهلت گذشته',
            value: warningTotal(late, 'danger'),
            detail: risks?.hasMore ? 'در صفحهٔ اول صف' : undefined,
            href: riskHref,
            action: 'رسیدگی',
          },
          {
            label: 'ماندهٔ نزدیک به انقضا',
            value: money(report?.expiringToman),
            detail: '۷ روز آینده',
          },
          ...(paymentHref
            ? [
                { label: 'تطبیق‌های باز پرداخت', value: measure(payments?.openReconciliations) },
                { label: 'تلاش‌های معطل آغاز پرداخت', value: measure(payments?.stuckInitiations) },
                {
                  label: 'تلاش‌های پرداخت نیازمند پیگیری فوری',
                  value: measure(payments?.escalatedInitiations),
                  detail: 'طبق خلاصهٔ عملیاتی پرداخت',
                  href: paymentHref,
                  action: 'پرونده‌های پرداخت',
                },
              ]
            : []),
        ]}
      />
    </Card>
  );
}

export function ClubServiceHealth({ data }: { data: ClubOperationsData }) {
  const status = (health: ClubOperationsData['apiHealth']) =>
    health ? (
      <Badge dot tone={health.ok ? 'success' : 'danger'}>
        {health.ok ? 'پاسخ موفق' : 'پاسخ ناموفق'}
      </Badge>
    ) : (
      'تنظیم نشده'
    );
  const latency = (health: ClubOperationsData['apiHealth']) =>
    health?.elapsed == null ? unavailable : formatAdminInteger(health.elapsed) + ' میلی‌ثانیه';
  return (
    <Card
      className="min-w-0"
      title={<ClubCardTitle icon="pulse">سلامت سرویس‌ها</ClubCardTitle>}
      description="نتیجهٔ یک نمونهٔ پاسخ هنگام بارگیری همین صفحه"
    >
      <Measurements
        rows={[
          { label: 'آمادگی API', value: status(data.apiHealth), detail: latency(data.apiHealth) },
          {
            label: 'پاسخ سلامت فروشگاه',
            value: status(data.storefrontHealth),
            detail: data.storefrontHealth ? latency(data.storefrontHealth) : undefined,
          },
        ]}
      />
    </Card>
  );
}

export function ClubGrowthReport({
  growth,
  href,
}: {
  growth: ClubOperationsData['growth'];
  href: string;
}) {
  const growthMoney = (value: unknown) =>
    isClubOperationsCount(value) ? money(value) : unavailable;
  return (
    <Card title={<ClubCardTitle icon="orders">گزارش بازاریابی و رشد</ClubCardTitle>}>
      <details className="text-sm">
        <summary className="w-fit cursor-pointer font-semibold">خلاصهٔ ۳۰ روز اخیر</summary>
        <div className="mt-4">
          <Measurements
            rows={[
              {
                label: 'تخفیف ثبت‌شده در خرید قطعی',
                value: growthMoney(growth?.orderDiscountToman),
              },
              {
                label: 'اعتبار مصرف‌شده در خرید قطعی',
                value: growthMoney(growth?.walletAppliedToman),
              },
              { label: 'نشست‌های سنجیده‌شده', value: measure(growth?.measuredVisits) },
            ]}
          />
        </div>
      </details>
      <ButtonLink href={href} className="mt-3" size="sm" variant="outline">
        گزارش کامل رشد
      </ButtonLink>
    </Card>
  );
}
