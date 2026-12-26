import { notFound } from 'next/navigation';

import { OrderDetails } from '@/components/orders/order-detail-view';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadOrderManagement, orderListHref, readOrderListFilters } from '@/lib/orders/orders-data';
import { adminOrderIdPattern } from '@/lib/orders/orders-model';

export const dynamic = 'force-dynamic';

type OrderPageProps = {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function OrderPage({ params, searchParams }: OrderPageProps) {
  const { orderId } = await params;
  if (!adminOrderIdPattern.test(orderId)) notFound();
  const filters = readOrderListFilters(await searchParams);
  const user = await requireAdminSession({
    permissions: ['orders.read'],
    returnTo: orderListHref(filters, `/orders/${orderId}`),
  });
  const data = await loadOrderManagement(orderId);
  const order = data.orders[0];
  if (!data.failed && !order) notFound();
  const canUpdateStatus = user.permissions.includes('orders.status.write');
  const canReadFinance = user.permissions.includes('finance.read');
  const invoiceHref = `/api/orders/${orderId}/invoice`;

  return (
    <main className="admin-container min-w-0 space-y-4 py-6 sm:py-8">
      <ButtonLink href={orderListHref(filters)} variant="outline" size="sm">
        بازگشت به سفارش‌ها
      </ButtonLink>
      <h1 className="break-words text-2xl font-black sm:text-3xl">
        {order ? (
          <>
            سفارش <bdi>{order.orderNumber}</bdi>
          </>
        ) : (
          'جزئیات سفارش'
        )}
      </h1>
      {order && canReadFinance ? (
        <div className="flex flex-wrap gap-2">
          <ButtonLink href={invoiceHref} prefetch={false} target="_blank" rel="noopener" size="sm">
            مشاهده و چاپ فاکتور
          </ButtonLink>
          <ButtonLink
            href={`${invoiceHref}?download=1`}
            prefetch={false}
            download
            variant="outline"
            size="sm"
          >
            دانلود فاکتور PDF
          </ButtonLink>
        </div>
      ) : null}
      {order ? (
        <OrderDetails
          order={order}
          canUpdateStatus={canUpdateStatus}
          canWriteSocialOrders={user.permissions.includes('orders.social.write')}
          canSelectAccounts={user.permissions.includes('finance.accounts.select')}
          canCreateSupplier={user.permissions.includes('pricing.write')}
          canCancel={user.permissions.includes('orders.cancel')}
          canChangeStockSource={
            canUpdateStatus &&
            user.permissions.includes('inventory.write') &&
            (process.env.HAMIDIAN_SOF_DEDICATED_STOCK === 'true' ||
              order.items.some(({ stockSource }) => stockSource === 'DEDICATED'))
          }
          canReadFinance={canReadFinance}
          canRecoverPayment={canUpdateStatus && user.permissions.includes('finance.write')}
        />
      ) : (
        <Alert tone="danger" title="دریافت جزئیات سفارش ناموفق بود">
          صفحه را دوباره بارگذاری کنید.
        </Alert>
      )}
    </main>
  );
}
