import { redirect } from 'next/navigation';

import { OrderManagementView } from '@/components/orders/order-management-view';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadOrderOverview, orderListHref, readOrderListFilters } from '@/lib/orders/orders-data';
import { adminOrderIdPattern } from '@/lib/orders/orders-model';

export const dynamic = 'force-dynamic';

type OrdersPageProps = Readonly<{
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

export default async function OrdersPage({ searchParams }: OrdersPageProps) {
  const query = await searchParams;
  const filters = readOrderListFilters(query);
  const orderId =
    typeof query.orderId === 'string' && adminOrderIdPattern.test(query.orderId)
      ? query.orderId
      : undefined;
  if (orderId) redirect(orderListHref(filters, `/orders/${orderId}`));
  const user = await requireAdminSession({
    permissions: ['orders.read'],
    returnTo: orderListHref(filters),
  });
  const data = await loadOrderOverview(filters);

  return (
    <main className="admin-container py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black sm:text-3xl">سفارش‌ها</h1>
        {user.permissions.includes('orders.social.write') && (
          <ButtonLink href="/orders/social/new">ثبت سفارش سوشال</ButtonLink>
        )}
      </header>
      <OrderManagementView
        key={orderListHref(filters)}
        data={data}
        filters={filters}
        canUpdateStatus={user.permissions.includes('orders.status.write')}
        canReadFinance={user.permissions.includes('finance.read')}
      />
    </main>
  );
}
