import { ShipmentTrackingReport } from '@/components/fulfillment/shipment-tracking-report';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadOperationalReport } from '@/lib/fulfillment/operations-reports-data';
import {
  reportDay,
  trackingPath,
  trackingStates,
  type ShipmentTrackingView,
} from '@/lib/fulfillment/operations-reports-model';
import { isAdminOrderChannel } from '@/lib/orders/orders-model';

export const dynamic = 'force-dynamic';

export default async function TrackingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminSession({ permissions: ['orders.read'], returnTo: trackingPath });
  const { state, channel, method, owner, from, to, q, page } = await searchParams;
  const params = new URLSearchParams();
  if (typeof state === 'string' && trackingStates.some(([key]) => key === state))
    params.set('state', state);
  if (isAdminOrderChannel(channel) || channel === 'SOCIAL') params.set('channel', channel);
  if (method === 'POST' || method === 'COURIER') params.set('method', method);
  if (
    typeof owner === 'string' &&
    /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(owner)
  )
    params.set('owner', owner);
  if (reportDay(from)) params.set('from', from);
  if (reportDay(to)) params.set('to', to);
  if (typeof q === 'string' && q.trim()) params.set('q', q.trim().slice(0, 120));
  if (typeof page === 'string' && /^\d{1,5}$/.test(page) && +page >= 1 && +page <= 10000)
    params.set('page', page);
  const invalidRange = reportDay(from) && reportDay(to) && from > to;
  const data = invalidRange
    ? null
    : await loadOperationalReport<ShipmentTrackingView>('/api/v1/shipping/tracking', params);
  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-color-border)] pb-5">
        <h1 className="text-2xl font-black sm:text-3xl">پیگیری مرسولات</h1>
        <ButtonLink href="/fulfillment" variant="outline">
          بازگشت به تکمیل سفارش‌ها
        </ButtonLink>
      </header>
      {data ? (
        <ShipmentTrackingReport data={data} query={params.toString()} />
      ) : (
        <Alert
          tone="danger"
          action={
            <ButtonLink href={trackingPath} variant="outline" size="sm">
              پاک کردن فیلترها
            </ButtonLink>
          }
        >
          {invalidRange
            ? 'تاریخ شروع باید قبل از تاریخ پایان یا همان روز باشد.'
            : 'دریافت گزارش مرسولات ناموفق بود.'}
        </Alert>
      )}
    </main>
  );
}
