import { validRecord } from '@/lib/finance/report-record';
import { CurrentExpensesView } from '@/components/current-expenses/current-expenses-view';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function CurrentExpensesPage({
  searchParams,
}: {
  searchParams: Promise<{ record?: string | string[] }>;
}) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/current-expenses',
  });
  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <CurrentExpensesView
        permissions={user.permissions}
        initialRecord={validRecord((await searchParams).record)}
      />
    </main>
  );
}
