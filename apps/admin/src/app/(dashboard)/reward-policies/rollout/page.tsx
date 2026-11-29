import { cookies } from 'next/headers';
import { ClubCardTitle } from '@/components/customer-club/club-overview';
import {
  ClubOperationsFinance,
  ClubOperationsHistory,
  ClubOperationsTrend,
} from '@/components/reward-policies/club-operations-ledger';
import {
  ClubEnvironmentFlags,
  ClubGrowthReport,
  ClubOperationsMetrics,
  ClubOperationsWarnings,
  ClubProcessingQueue,
  ClubServiceHealth,
} from '@/components/reward-policies/club-operations-overview';
import { ClubOperationsRefresh } from '@/components/reward-policies/club-operations-refresh';
import { GrowthIssuanceForm } from '@/components/reward-policies/growth-issuance-form';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { getAdminNavigation } from '@/lib/navigation/admin-navigation';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  clubOperationsPath,
  clubOperationsPeriods,
  loadClubOperations,
  readClubOperationsFilters,
} from '@/lib/reward-policies/club-operations';

export const dynamic = 'force-dynamic';

export default async function ClubOperationsPage({
  searchParams,
}: Readonly<{
  searchParams: Promise<{ days?: string | string[]; page?: string | string[] }>;
}>) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: clubOperationsPath,
  });
  const filters = readClubOperationsFilters(await searchParams);
  const { days } = filters;
  const links = getAdminNavigation(user).flatMap(({ items }) => items);
  const href = (id: string) => links.find((item) => item.id === id)?.href;
  const riskHref = href('club-referral-risk');
  const walletHref = href('wallet-reconciliation');
  const referralHref = href('club-reports');
  const paymentHref = href('reconciliations');
  const growthHref = links.find((item) => item.href === '/growth')?.href;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const data = await loadClubOperations(token, filters, Boolean(paymentHref), Boolean(growthHref));

  return (
    <main className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-black sm:text-3xl">مرکز عملیات باشگاه</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            وضعیت صدور و پردازش پاداش‌ها، موارد نیازمند رسیدگی و سلامت سرویس‌های باشگاه.
          </p>
          {data.report && (
            <p className="mt-2 text-xs text-[var(--admin-color-muted)]">
              زمان گزارش دفتر کیف پول{' '}
              <time dateTime={data.report.asOf}>{formatAdminDateTime(data.report.asOf)}</time>
            </p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <nav
            aria-label="بازهٔ گزارش دفتر کیف پول"
            className="flex flex-wrap gap-1 rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-1"
          >
            {clubOperationsPeriods.map((period) => (
              <ButtonLink
                key={period}
                href={clubOperationsPath + '?days=' + period}
                aria-current={period === days ? 'true' : undefined}
                variant={period === days ? 'secondary' : 'ghost'}
                size="sm"
              >
                {formatAdminInteger(period)} روز اخیر
              </ButtonLink>
            ))}
          </nav>
          <ButtonLink
            href={
              clubOperationsPath +
              '/issuance?' +
              new URLSearchParams({
                days: String(filters.days),
                operationPage: String(filters.page),
              })
            }
            size="sm"
            variant="primary"
          >
            وضعیت و خطاهای صدور پاداش
          </ButtonLink>
          <ClubOperationsRefresh />
        </div>
      </header>

      <ClubOperationsMetrics data={data} />

      <div className="grid items-start gap-6 min-[90rem]:grid-cols-[minmax(0,2.65fr)_minmax(17rem,1fr)]">
        <div className="grid min-w-0 gap-5">
          <Card
            className="min-w-0"
            title={<ClubCardTitle icon="finance">وضعیت صدور اعتبار</ClubCardTitle>}
            description="حالت صدور پاداش جدید را انتخاب و ثبت کن. رسیدگی به اعتبارهای قبلی مستقل ادامه دارد."
          >
            {data.issuance ? (
              <GrowthIssuanceForm
                key={data.issuance.version}
                initial={data.issuance}
                canWrite={user.permissions.includes('finance.write')}
              />
            ) : (
              <Alert tone="danger">دریافت وضعیت صدور انجام نشد. وضعیت را دوباره بارگیری کن.</Alert>
            )}
          </Card>

          <div className="grid items-start gap-5 lg:grid-cols-2">
            <ClubProcessingQueue
              data={data}
              riskHref={riskHref}
              walletHref={walletHref}
              referralHref={referralHref}
            />
            <ClubOperationsFinance report={data.report} days={days} />
          </div>

          <ClubOperationsHistory report={data.report} days={days} />
          <ClubOperationsTrend report={data.report} days={days} />
        </div>

        <aside
          aria-label="تنظیمات، هشدارها و سلامت باشگاه"
          className="grid min-w-0 items-start gap-5 md:grid-cols-2 min-[90rem]:grid-cols-1"
        >
          <ClubEnvironmentFlags flags={data.flags} />
          <ClubOperationsWarnings data={data} riskHref={riskHref} paymentHref={paymentHref} />
          <ClubServiceHealth data={data} />
          {growthHref && <ClubGrowthReport href={growthHref} growth={data.growth} />}
        </aside>
      </div>
    </main>
  );
}
