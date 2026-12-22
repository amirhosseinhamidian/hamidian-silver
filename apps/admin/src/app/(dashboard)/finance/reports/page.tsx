import { notFound } from 'next/navigation';
import { FinanceReportsV2View } from '@/components/financial-reports/finance-reports-v2-view';
import { requireAdminSession } from '@/lib/auth/session';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export const dynamic = 'force-dynamic';

export default async function FinanceReportsPage() {
  if (!isSofAdminNavigationEnabled()) notFound();
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/finance/reports',
  });
  return <FinanceReportsV2View permissions={user.permissions} />;
}
