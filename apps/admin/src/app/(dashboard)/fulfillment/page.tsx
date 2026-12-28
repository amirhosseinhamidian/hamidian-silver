import { cookies } from 'next/headers';
import { OrderCompletionDashboard } from '@/components/fulfillment/order-completion-dashboard';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import {
  completionPath,
  completionStates,
  completionViews,
  type CompletionQueue,
} from '@/lib/fulfillment/order-completion-model';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';
import { isAdminOrderChannel } from '@/lib/orders/orders-model';
import { loadActiveShippingCarriers } from '@/lib/shipping/shipping-pricing-data';

export const dynamic = 'force-dynamic';

function readQuery(input: Record<string, string | string[] | undefined>) {
  const { view, state, owner, channel, q, orderId, page } = input;
  const query = new URLSearchParams({
    view:
      typeof view === 'string' && completionViews.some(([key]) => key === view) ? view : 'supply',
  });
  if (typeof state === 'string' && completionStates.some(([key]) => key === state))
    query.set('state', state);
  if (isAdminOrderChannel(channel) || channel === 'SOCIAL') query.set('channel', channel);
  const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
  if (typeof owner === 'string' && uuid.test(owner)) query.set('owner', owner);
  if (typeof orderId === 'string' && uuid.test(orderId)) query.set('orderId', orderId);
  if (typeof q === 'string' && q.trim()) query.set('q', q.trim().slice(0, 120));
  if (typeof page === 'string' && /^\d{1,5}$/.test(page) && +page >= 1 && +page <= 10000)
    query.set('page', page);
  return query.toString();
}

async function loadCompletion(query: string): Promise<CompletionQueue | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(
      '/api/v1/operations/orders/completion?' + query,
      token,
    );
    return response.ok ? ((await readJsonResponse(response)) as CompletionQueue | null) : null;
  } catch {
    return null;
  }
}

export default async function FulfillmentPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAdminSession({
    permissions: ['orders.read'],
    returnTo: completionPath,
  });
  const query = readQuery(await searchParams);
  const canSupply = user.permissions.includes('orders.status.write');
  const canCreateShipment = user.permissions.includes('orders.tracking.write');
  const [data, carriers] = await Promise.all([
    loadCompletion(query),
    canCreateShipment ? loadActiveShippingCarriers() : Promise.resolve([]),
  ]);
  return (
    <main className="admin-container space-y-6 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-[var(--admin-color-border)] pb-5">
        <h1 className="text-2xl font-black sm:text-3xl">تکمیل سفارش‌ها</h1>
        <div className="flex flex-wrap gap-2">
          {isSofAdminNavigationEnabled() &&
            user.permissions.includes('finance.read') &&
            user.permissions.includes('finance.record') && (
              <ButtonLink href="/supplier-transfers?create=1" variant="outline">
                ثبت واریزی تأمین‌کننده
              </ButtonLink>
            )}
          <ButtonLink href="/fulfillment/purchase-list" variant="secondary">
            فهرست خرید روزانه
          </ButtonLink>
          <ButtonLink href="/fulfillment/tracking" variant="outline">
            پیگیری مرسولات
          </ButtonLink>
          <ButtonLink href="/fulfillment/planning" variant="secondary">
            برنامه‌ریزی سفارش‌ها
          </ButtonLink>
          <ButtonLink href="/fulfillment/shipping-tools" variant="outline">
            مدیریت مراحل مرسوله
          </ButtonLink>
        </div>
      </header>
      {data ? (
        <OrderCompletionDashboard
          key={query}
          data={data}
          query={query}
          carriers={carriers}
          permissions={{
            canUpdateStatus: canSupply,
            canCreateShipment,
            canCompletePlating: canSupply && user.permissions.includes('finance.write'),
            canApproveDeposit: canSupply && user.permissions.includes('orders.social.write'),
          }}
        />
      ) : (
        <Alert tone="danger">دریافت صف تأمین و ارسال ناموفق بود. دوباره تلاش کنید.</Alert>
      )}
    </main>
  );
}
