import { notFound } from 'next/navigation';
import { FinanceFundsView } from '@/components/finance-funds/finance-funds-view';
import { fundMovementAccess } from '@/lib/finance/funds-access';
import { requireAdminSession } from '@/lib/auth/session';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export default async function FinanceFundsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  if (!isSofAdminNavigationEnabled()) notFound();
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/finance/funds',
  });
  const query = await searchParams;
  const page = Number(query.page);
  return (
    <main className="admin-container py-6 sm:py-8">
      <FinanceFundsView
        initialStatus={query.status === 'archived' ? 'archived' : 'active'}
        initialPage={Number.isInteger(page) && page >= 1 && page <= 100_000 ? page : 1}
        canApprove={user.permissions.includes('finance.approve')}
        canSelectAccount={user.permissions.includes('finance.accounts.select')}
        movementAccess={fundMovementAccess(user)}
        canApproveAllocation={
          user.roles.includes('MANAGER') && user.permissions.includes('finance.approve')
        }
      />
    </main>
  );
}
