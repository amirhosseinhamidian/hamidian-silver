import { FinanceAccountsView } from '@/components/finance-accounts/finance-accounts-view';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function FinanceAccountsPage() {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/settings/finance-accounts',
  });

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <h1 className="text-2xl font-black sm:text-3xl">حساب‌های مالی</h1>
      <FinanceAccountsView canManage={user.permissions.includes('finance.accounts.manage')} />
    </main>
  );
}
