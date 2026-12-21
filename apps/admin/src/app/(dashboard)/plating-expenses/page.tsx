import { PlatingExpensesView } from '@/components/plating-expenses/plating-expenses-view';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function PlatingExpensesPage() {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/plating-expenses',
  });
  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <PlatingExpensesView permissions={user.permissions} />
    </main>
  );
}
