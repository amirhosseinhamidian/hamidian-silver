import { cookies } from 'next/headers';
import { OrderPlanningView } from '@/components/orders/order-planning-view';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import { planningPath, planningStates, type PlanningData } from '@/lib/orders/order-planning-model';
import { isAdminOrderChannel } from '@/lib/orders/orders-model';

export const dynamic = 'force-dynamic';

function queryParams(query: Record<string, string | string[] | undefined>) {
  const params = new URLSearchParams();
  const { state, channel, owner, orderId, q, page } = query;
  if (typeof state === 'string' && planningStates.some(([value]) => state === value))
    params.set('state', state);
  if (isAdminOrderChannel(channel) || channel === 'SOCIAL') params.set('channel', channel);
  const uuid = /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i;
  if (typeof owner === 'string' && uuid.test(owner)) params.set('owner', owner);
  if (typeof orderId === 'string' && uuid.test(orderId)) params.set('orderId', orderId);
  if (typeof q === 'string' && q.trim()) params.set('q', q.trim().slice(0, 120));
  if (typeof page === 'string' && /^\d{1,5}$/.test(page) && +page >= 1 && +page <= 10000)
    params.set('page', page);
  return params;
}

async function loadPlanning(query: string): Promise<PlanningData | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(
      '/api/v1/operations/orders/planning?' + query,
      token,
    );
    return response.ok ? ((await readJsonResponse(response)) as PlanningData | null) : null;
  } catch {
    return null;
  }
}

export default async function OrderPlanningPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const user = await requireAdminSession({ permissions: ['orders.read'], returnTo: planningPath });
  const params = queryParams(await searchParams);
  const query = params.toString();
  const data = await loadPlanning(query);
  return (
    <main className="admin-container space-y-6 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4 border-b border-[var(--admin-color-border)] pb-6">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">برنامه‌ریزی سفارش‌ها</h1>
          <p className="mt-2 text-sm text-[var(--admin-color-muted)]">
            تعیین موعد تأمین و ارسال سفارش‌های سایت و سوشال
          </p>
        </div>
        <ButtonLink variant="secondary" href="/fulfillment">
          مرکز تکمیل سفارش‌ها
        </ButtonLink>
      </header>
      {data ? (
        <OrderPlanningView
          key={query}
          data={data}
          query={query}
          canPlan={user.permissions.includes('orders.status.write')}
          canEditCalendar={user.permissions.includes('settings.write')}
        />
      ) : (
        <Alert tone="danger">دریافت برنامه سفارش‌ها ناموفق بود. دوباره تلاش کنید.</Alert>
      )}
    </main>
  );
}
