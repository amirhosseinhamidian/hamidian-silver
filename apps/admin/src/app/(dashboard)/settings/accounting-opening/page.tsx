import { FinanceOpeningView } from '@/components/finance-opening/finance-opening-view';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function FinanceOpeningPage() {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/settings/accounting-opening',
  });

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <h1 className="text-2xl font-black sm:text-3xl">افتتاحیهٔ حسابداری</h1>
      <FinanceOpeningView
        canApprove={user.roles.includes('MANAGER') && user.permissions.includes('finance.approve')}
        canCorrect={user.permissions.includes('finance.correct')}
      />
    </main>
  );
}
