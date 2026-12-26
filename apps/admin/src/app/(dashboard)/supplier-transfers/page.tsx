import { validRecord } from '@/lib/finance/report-record';
import { SupplierTransfersView } from '@/components/supplier-transfers/supplier-transfers-view';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function SupplierTransfersPage({
  searchParams,
}: {
  searchParams: Promise<{
    supplierId?: string | string[];
    create?: string | string[];
    record?: string | string[];
  }>;
}) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/supplier-transfers',
  });

  const { supplierId, create, record } = await searchParams;
  const initialSupplier =
    typeof supplierId === 'string' &&
    /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(supplierId)
      ? supplierId
      : '';

  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <SupplierTransfersView
        permissions={user.permissions}
        initialSupplier={initialSupplier}
        initialRecord={validRecord(record)}
        initialCreate={create === '1' && user.permissions.includes('finance.record')}
      />
    </main>
  );
}
