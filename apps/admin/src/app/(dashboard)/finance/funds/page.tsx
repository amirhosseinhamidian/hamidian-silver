import { notFound } from 'next/navigation';
import { FinanceFundsView } from '@/components/finance-funds/finance-funds-view';
import { requireAdminSession } from '@/lib/auth/session';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export default async function FinanceFundsPage() {
  if (!isSofAdminNavigationEnabled()) notFound();
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/finance/funds',
  });
  return (
    <main className="admin-container py-6 sm:py-8">
      <FinanceFundsView
        canApprove={user.permissions.includes('finance.approve')}
        canSelectAccount={user.permissions.includes('finance.accounts.select')}
        movementAccess={{
          canRecord: user.permissions.includes('finance.record'),
          canCorrect: user.permissions.includes('finance.correct'),
          canReadDocuments: user.permissions.includes('finance.documents.read'),
          canWriteDocuments: user.permissions.includes('finance.documents.write'),
          canSelectAccount: user.permissions.includes('finance.accounts.select'),
          canManageAccounts: user.permissions.includes('finance.accounts.manage'),
        }}
      />
    </main>
  );
}
