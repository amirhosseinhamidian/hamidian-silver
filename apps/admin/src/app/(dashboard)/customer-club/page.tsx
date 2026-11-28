import { cookies } from 'next/headers';
import {
  ClubKeyMetrics,
  ClubOperationsOverview,
  ClubReferralOverview,
} from '@/components/customer-club/club-overview';
import { ClubManagementLinks, ClubWorkflow } from '@/components/customer-club/club-workflow';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { getAdminNavigation } from '@/lib/navigation/admin-navigation';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  clubReportPeriods,
  loadCustomerClubDashboard,
  readClubReportPeriod,
} from '@/lib/reward-policies/customer-club-dashboard';
import { issuanceLabels } from '@/lib/reward-policies/growth-rollout';

export const dynamic = 'force-dynamic';
const path = '/customer-club';
const issuanceTones = {
  LIVE: 'success',
  SHADOW: 'info',
  PAUSED: 'warning',
} as const satisfies Record<keyof typeof issuanceLabels, BadgeTone>;

export default async function CustomerClubPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ days?: string | string[] }>;
}>) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: path });
  const days = readClubReportPeriod((await searchParams).days);
  const periodLabel = `${formatAdminInteger(days)} روز اخیر`;
  const navigation = getAdminNavigation(user);
  const club = navigation.find(({ id }) => id === 'customer-club');
  const items = club?.items.filter(({ href }) => href !== path) ?? [];
  const reconciliationHref = navigation
    .flatMap(({ items }) => items)
    .find(({ id }) => id === 'wallet-reconciliation')?.href;
  const rolloutHref = items.find(({ id }) => id === 'club-operations')?.href;
  const referralHref = items.find(({ id }) => id === 'club-reports')?.href;

  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const data = await loadCustomerClubDashboard(token, days);

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[var(--admin-color-border)] bg-linear-to-bl from-[var(--admin-color-primary-soft)] to-[var(--admin-color-surface)] p-4 sm:p-6">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <AdminIcon
              name="dashboard"
              className="size-10 shrink-0 rounded-xl bg-[var(--admin-color-primary)] p-2 text-white"
            />
            <h1 className="text-2xl font-black sm:text-3xl">داشبورد باشگاه مشتریان</h1>
          </div>
          <p className="text-sm leading-6 text-[var(--admin-color-muted)]">
            وضعیت پاداش خرید، معرفی دوستان و اعتبار مشتریان را ببین و موارد نیازمند پیگیری را پیدا
            کن.
          </p>
          {data.issuance && (
            <Badge dot tone={issuanceTones[data.issuance.mode]}>
              {issuanceLabels[data.issuance.mode]}
            </Badge>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {items.length > 0 && (
            <ButtonLink href="#club-workflow" variant="secondary" size="sm">
              مسیرهای کار باشگاه
            </ButtonLink>
          )}
          {reconciliationHref && (
            <ButtonLink href={reconciliationHref} variant="outline" size="sm">
              تطبیق مالی کیف پول
            </ButtonLink>
          )}
        </div>
      </header>

      <section aria-labelledby="club-metrics-title" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="club-metrics-title" className="text-lg font-bold">
            باشگاه در یک نگاه
          </h2>
          <nav aria-label="بازهٔ آمار معرفی" className="flex flex-wrap items-center gap-1.5">
            <span className="me-1 text-xs text-[var(--admin-color-muted)]">بازهٔ معرفی</span>
            {clubReportPeriods.map((period) => (
              <ButtonLink
                key={period}
                href={`${path}?days=${period}`}
                size="sm"
                variant={period === days ? 'secondary' : 'ghost'}
                aria-current={period === days ? 'true' : undefined}
              >
                {formatAdminInteger(period)} روز
              </ButtonLink>
            ))}
          </nav>
        </div>
        <ClubKeyMetrics data={data} periodLabel={periodLabel} />
      </section>

      <ClubWorkflow items={items} />

      <div className="grid items-start gap-4 xl:grid-cols-2">
        <ClubReferralOverview
          referrals={data.referrals}
          periodLabel={periodLabel}
          reportHref={referralHref ? `${referralHref}?days=${days}` : undefined}
        />
        <ClubOperationsOverview
          data={data}
          rolloutHref={rolloutHref}
          reconciliationHref={reconciliationHref}
        />
      </div>

      <ClubManagementLinks items={items} />
    </main>
  );
}
