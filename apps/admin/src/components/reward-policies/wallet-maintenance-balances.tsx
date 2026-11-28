import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import { Card } from '@/components/ui/card';
import { formatAdminToman } from '@/lib/presentation/formatters';
import {
  walletTotalLabels,
  type WalletMaintenanceReport,
} from '@/lib/reward-policies/wallet-maintenance';

type BalanceKey = keyof WalletMaintenanceReport['totals'];
type Tone = 'success' | 'info' | 'primary' | 'warning' | 'neutral' | 'danger';
const tones = {
  success: { surface: 'var(--admin-color-success-soft)', ink: 'var(--admin-color-success)' },
  info: { surface: 'var(--admin-color-info-soft)', ink: 'var(--admin-color-info)' },
  primary: { surface: 'var(--admin-color-primary-soft)', ink: 'var(--admin-color-primary)' },
  warning: { surface: 'var(--admin-color-warning-soft)', ink: 'var(--admin-color-warning)' },
  neutral: { surface: 'var(--admin-color-surface-hover)', ink: 'var(--admin-color-muted)' },
  danger: { surface: 'var(--admin-color-danger-soft)', ink: 'var(--admin-color-danger)' },
} satisfies Record<Tone, { surface: string; ink: string }>;

const balanceDetails = {
  availableToman: {
    label: 'ماندهٔ فعال ثبت‌شده',
    tone: 'success',
    icon: 'finance',
    description: 'اعتبار منقضی‌نشده در سرفصل فعال. قابلیت مصرف هر مشتری در کیف پول او مشخص می‌شود.',
  },
  pendingToman: {
    label: 'در انتظار فعال‌سازی',
    tone: 'info',
    icon: 'pulse',
    description: 'اعتبار ثبت‌شده‌ای که پس از احراز شرایط سیاست برای مشتری قابل استفاده می‌شود.',
  },
  reservedToman: {
    label: 'رزروشده برای سفارش',
    tone: 'primary',
    icon: 'orders',
    description:
      'اعتبار کنارگذاشته‌شده برای سفارشی که تسویه یا آزادسازی رزرو آن هنوز ثبت نشده است.',
  },
  awaitingExpiryToman: {
    label: 'در انتظار ثبت انقضا',
    tone: 'warning',
    icon: 'alerts',
    description: 'مهلت مانده تمام شده است و ثبت انقضا در دفتر کیف پول هنوز انجام نشده.',
  },
  capturedToman: {
    label: walletTotalLabels.capturedToman,
    tone: 'primary',
    icon: 'orders',
    description: 'اعتبار کسرشده برای سفارش‌های تسویه‌شده، پس از اعمال اصلاحات ثبت‌شده.',
  },
  expiredToman: {
    label: walletTotalLabels.expiredToman,
    tone: 'neutral',
    icon: 'audit',
    description: 'اعتباری که مهلت آن گذشته و انقضایش در دفتر ثبت شده است.',
  },
  revokedToman: {
    label: walletTotalLabels.revokedToman,
    tone: 'danger',
    icon: 'audit',
    description: 'اعتبار لغوشده‌ای که اثر آن با رویداد اصلاحی در دفتر ثبت شده است.',
  },
} satisfies Record<
  BalanceKey,
  { label: string; tone: Tone; icon: AdminIconName; description: string }
>;

const currentKeys = [
  'availableToman',
  'pendingToman',
  'reservedToman',
  'awaitingExpiryToman',
] as const;
const historicalKeys = ['capturedToman', 'expiredToman', 'revokedToman'] as const;

function BalanceCard({ balance, value }: Readonly<{ balance: BalanceKey; value: number }>) {
  const { label, description, icon, tone } = balanceDetails[balance];
  const color = tones[tone];
  return (
    <div
      className="min-w-0 rounded-xl border border-[var(--admin-color-border)] border-s-4 p-4"
      style={{ backgroundColor: color.surface, borderInlineStartColor: color.ink }}
    >
      <dt className="flex items-center gap-2 text-sm font-semibold" style={{ color: color.ink }}>
        <AdminIcon name={icon} className="size-5 shrink-0" />
        {label}
      </dt>
      <dd className="mt-3 break-words text-xl font-black tabular-nums sm:text-2xl">
        {formatAdminToman(value)}
      </dd>
      <dd className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">{description}</dd>
    </div>
  );
}

export function WalletMaintenanceBalances({
  totals,
}: Readonly<{ totals: WalletMaintenanceReport['totals'] }>) {
  const maxCurrent = Math.max(...currentKeys.map((key) => totals[key]));
  return (
    <section aria-labelledby="wallet-balances-title" className="space-y-4">
      <div>
        <h2 id="wallet-balances-title" className="text-lg font-black">
          مانده‌های جاری کیف پول
        </h2>
        <p className="mt-1 text-sm text-[var(--admin-color-muted)]">
          جمع اعتبارهای ثبت‌شدهٔ همهٔ مشتریان، به تومان
        </p>
      </div>
      <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {currentKeys.map((key) => (
          <BalanceCard key={key} balance={key} value={totals[key]} />
        ))}
      </dl>
      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <Card
          title="مقایسهٔ مانده‌های جاری"
          description="هر میله در مقیاس بزرگ‌ترین ماندهٔ فعلی نمایش داده می‌شود."
        >
          {maxCurrent > 0 ? (
            <ul aria-label="نمودار مقایسهٔ مانده‌های جاری به تومان" className="space-y-3">
              {currentKeys.map((key) => (
                <li key={key} className="space-y-1.5">
                  <div className="flex flex-wrap justify-between gap-x-2 text-xs">
                    <span>{balanceDetails[key].label}</span>
                    <strong className="tabular-nums">{formatAdminToman(totals[key])}</strong>
                  </div>
                  <div
                    aria-hidden="true"
                    className="h-2 overflow-hidden rounded-full bg-[var(--admin-color-surface-hover)]"
                  >
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${(totals[key] / maxCurrent) * 100}%`,
                        backgroundColor: tones[balanceDetails[key].tone].ink,
                      }}
                    />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm text-[var(--admin-color-muted)]">
              همهٔ مانده‌های جاری در این گزارش صفرند.
            </p>
          )}
        </Card>
        <Card
          title="نتیجهٔ ثبت‌شده در دفتر کیف پول"
          description="اعتبارهایی که مصرف، منقضی یا لغو شده‌اند."
        >
          <dl className="grid gap-3 sm:grid-cols-3">
            {historicalKeys.map((key) => (
              <BalanceCard key={key} balance={key} value={totals[key]} />
            ))}
          </dl>
        </Card>
      </div>
    </section>
  );
}
