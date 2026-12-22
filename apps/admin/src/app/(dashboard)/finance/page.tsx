import Link from 'next/link';
import { PeriodAccountingView } from '@/components/financial-reports/period-accounting-view';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';
import { FinancialReportsView } from '@/components/financial-reports/financial-reports-view';
import { requireAdminSession } from '@/lib/auth/session';
import { loadAdminFinancialReports } from '@/lib/financial-reports/financial-reports-data';
import { parseFinancialReportPeriod } from '@/lib/financial-reports/financial-reports-model';

type FinancialReportsPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export const dynamic = 'force-dynamic';

export default async function FinancialReportsPage({ searchParams }: FinancialReportsPageProps) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: '/finance' });
  const query = await searchParams;
  const enabled = isSofAdminNavigationEnabled();
  if (enabled && query.view === 'period') {
    return <PeriodAccountingView permissions={user.permissions} />;
  }
  const period = parseFinancialReportPeriod(query.period);
  const data = await loadAdminFinancialReports(period);

  return (
    <>
      {enabled && (
        <div className="admin-container pt-6">
          <Link className="text-sm font-semibold underline" href="/finance?view=period">
            محاسبات و بستن دوره
          </Link>
        </div>
      )}
      <FinancialReportsView data={data} canReadOrders={user.permissions.includes('orders.read')} />
    </>
  );
}
