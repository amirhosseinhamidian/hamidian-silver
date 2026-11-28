import { cookies } from 'next/headers';
import { ClubCreditTrend } from '@/components/customer-club/club-credit-trend';
import {
  ClubCreditSources,
  ClubKeyMetrics,
  ClubOperationsOverview,
  ClubRecentActivity,
  ClubReferralOverview,
  ClubRiskCases,
} from '@/components/customer-club/club-overview';
import { ClubQuickActions, ClubWorkflow } from '@/components/customer-club/club-workflow';
import { AdminIcon } from '@/components/layout/admin-icon';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { getAdminNavigation } from '@/lib/navigation/admin-navigation';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  clubReportPeriods,
  loadCustomerClubDashboard,
  readClubReportPeriod,
} from '@/lib/reward-policies/customer-club-dashboard';

export const dynamic = 'force-dynamic';
const path = '/customer-club';

export default async function CustomerClubPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ days?: string | string[] }>;
}>) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: path });
  const days = readClubReportPeriod((await searchParams).days);
  const periodLabel = formatAdminInteger(days) + ' روز اخیر';
  const navigation = getAdminNavigation(user);
  const club = navigation.find(({ id }) => id === 'customer-club');
  const items = club?.items.filter(({ href }) => href !== path) ?? [];
  const reconciliationHref = navigation
    .flatMap(({ items }) => items)
    .find(({ id }) => id === 'wallet-reconciliation')?.href;
  const rolloutHref = items.find(({ id }) => id === 'club-operations')?.href;
  const referralHref = items.find(({ id }) => id === 'club-reports')?.href;
  const riskHref = items.find(({ id }) => id === 'club-referral-risk')?.href;

  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const data = await loadCustomerClubDashboard(token, days);
  const asOf = data.wallet?.asOf ?? data.activity?.asOf;

  const periodControl = (
    <nav aria-label="بازهٔ آمار معرفی" className="flex flex-wrap gap-1">
      {clubReportPeriods.map((period) => (
        <ButtonLink
          key={period}
          href={path + '?days=' + period}
          size="sm"
          className="px-2 text-xs"
          variant={period === days ? 'secondary' : 'ghost'}
          aria-current={period === days ? 'true' : undefined}
        >
          {formatAdminInteger(period)} روز
        </ButtonLink>
      ))}
    </nav>
  );

  return (
    <main className="admin-container space-y-4 py-5 sm:py-7">
      <header className="flex flex-wrap items-start justify-between gap-x-5 gap-y-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-black sm:text-3xl">داشبورد باشگاه مشتریان</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            ماندهٔ اعتبار مشتریان، عملکرد معرفی دوستان و مواردی که نیاز به پیگیری دارند.
          </p>
        </div>
        {asOf && (
          <p className="flex items-center gap-2 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-3 py-2 text-xs text-[var(--admin-color-muted)]">
            <AdminIcon name="clock" className="size-4" />
            گزارش کیف پول
            <time dateTime={asOf}>{formatAdminDateTime(asOf)}</time>
          </p>
        )}
      </header>

      <ClubKeyMetrics data={data} periodLabel={periodLabel} riskHref={riskHref} />

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.65fr)]">
        <ClubOperationsOverview
          data={data}
          rolloutHref={rolloutHref}
          reconciliationHref={reconciliationHref}
        />
        <ClubCreditSources activity={data.activity} />
        <div className="min-w-0 sm:col-span-2 xl:col-span-1 [&>section]:h-full">
          <ClubCreditTrend activity={data.activity} />
        </div>
      </div>

      <div className="grid items-start gap-3 xl:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
        <div className="grid min-w-0 gap-3">
          <ClubReferralOverview
            referrals={data.referrals}
            periodLabel={periodLabel}
            reportHref={referralHref ? referralHref + '?days=' + days : undefined}
            periodControl={periodControl}
          />
          <div className="grid items-start gap-3 md:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
            <ClubRiskCases
              risks={data.risks}
              wallet={data.wallet}
              riskHref={riskHref}
              reconciliationHref={reconciliationHref}
            />
            <ClubRecentActivity activity={data.activity} />
          </div>
        </div>
        <ClubQuickActions items={items} />
      </div>

      <ClubWorkflow items={items} />
    </main>
  );
}
