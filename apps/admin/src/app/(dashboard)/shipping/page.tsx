import { ShippingManagementView } from '@/components/shipping/shipping-management-view';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadOrderManagement } from '@/lib/orders/orders-data';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { loadActiveShippingCarriers } from '@/lib/shipping/shipping-pricing-data';

export const dynamic = 'force-dynamic';

export default async function ShippingPage({
  searchParams,
}: {
  searchParams: Promise<{ orderId?: string }>;
}) {
  const user = await requireAdminSession({ permissions: ['orders.read'], returnTo: '/shipping' });
  const { orderId } = await searchParams;
  const selected =
    typeof orderId === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(orderId)
      ? orderId
      : undefined;
  const data = await loadOrderManagement(selected);
  const carriers = user.permissions.includes('orders.tracking.write')
    ? await loadActiveShippingCarriers()
    : [];
  return (
    <main className="admin-container py-6 sm:py-8 lg:py-10">
      <header className="border-b border-[var(--admin-color-border)] pb-6">
        <Badge tone="info">مرحله {formatAdminInteger(17)}</Badge>
        <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-black sm:text-3xl">مدیریت ارسال</h1>
          <ButtonLink href="/fulfillment/tracking" variant="outline">
            نمای پیگیری مرسولات
          </ButtonLink>
        </div>
      </header>
      <div className="pt-6">
        <ShippingManagementView
          orders={data.orders}
          failed={data.failed}
          canCreate={user.permissions.includes('orders.tracking.write')}
          canUpdateStatus={user.permissions.includes('orders.status.write')}
          carriers={carriers}
        />
      </div>
    </main>
  );
}
