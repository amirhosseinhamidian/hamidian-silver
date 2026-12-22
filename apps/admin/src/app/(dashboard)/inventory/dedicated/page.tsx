import { notFound } from 'next/navigation';
import { DedicatedInventoryView } from '@/components/inventory/dedicated-inventory-view';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadInventoryWarehouses } from '@/lib/inventory/inventory-data';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export default async function DedicatedInventoryPage() {
  if (!isSofAdminNavigationEnabled()) notFound();
  const user = await requireAdminSession({
    permissions: ['inventory.read'],
    returnTo: '/inventory/dedicated',
  });
  const warehouses = await loadInventoryWarehouses();
  const canEditCatalog = user.permissions.includes('catalog.write');

  return (
    <main className="admin-container py-6 sm:py-8">
      <header className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">موجودی اختصاصی گالری</h1>
        {canEditCatalog && (
          <ButtonLink variant="outline" href="/products/new">
            ایجاد محصول در کاتالوگ
          </ButtonLink>
        )}
      </header>
      <DedicatedInventoryView
        warehouses={warehouses}
        canWrite={user.permissions.includes('inventory.write')}
        canEditCatalog={canEditCatalog}
      />
    </main>
  );
}
