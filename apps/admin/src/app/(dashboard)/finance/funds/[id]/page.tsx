import { notFound } from 'next/navigation';
import { FinanceFundDetail } from '@/components/finance-funds/finance-fund-detail';
import { requireAdminSession } from '@/lib/auth/session';
import { fundMovementAccess } from '@/lib/finance/funds-access';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export default async function FundDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ status?: string; page?: string }>;
}) {
  const { id } = await params;
  if (
    !isSofAdminNavigationEnabled() ||
    !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id)
  ) {
    notFound();
  }
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/finance/funds/' + id,
  });
  const query = await searchParams;
  const listQuery = new URLSearchParams();
  if (query.status === 'archived') listQuery.set('status', query.status);
  if (typeof query.page === 'string' && /^\d{1,6}$/.test(query.page))
    listQuery.set('page', query.page);
  const backHref = '/finance/funds' + (listQuery.size ? '?' + listQuery.toString() : '');
  return (
    <main className="admin-container py-6 sm:py-8">
      <FinanceFundDetail
        id={id}
        backHref={backHref}
        access={fundMovementAccess(user)}
        canEdit={user.permissions.includes('finance.approve')}
      />
    </main>
  );
}
