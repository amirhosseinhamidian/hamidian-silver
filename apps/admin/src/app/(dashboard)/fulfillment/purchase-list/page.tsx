import { DailyPurchaseListView } from '@/components/fulfillment/daily-purchase-list-view';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';
import { loadOperationalReport } from '@/lib/fulfillment/operations-reports-data';
import {
  purchasePath,
  purchaseWindows,
  reportDay,
  type DailyPurchaseList,
} from '@/lib/fulfillment/operations-reports-model';

export const dynamic = 'force-dynamic';

export default async function PurchaseListPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireAdminSession({ permissions: ['orders.read'], returnTo: purchasePath });
  const { day, window, q, supplier } = await searchParams;
  const params = new URLSearchParams();
  if (reportDay(day)) params.set('day', day);
  if (typeof window === 'string' && purchaseWindows.some(([value]) => value === window))
    params.set('window', window);
  if (
    typeof supplier === 'string' &&
    /^(unassigned|[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/i.test(supplier)
  )
    params.set('supplier', supplier.toLowerCase());
  if (typeof q === 'string' && q.trim()) params.set('q', q.trim().slice(0, 120));
  const data = await loadOperationalReport<DailyPurchaseList>(
    '/api/v1/operations/orders/purchase-list',
    params,
  );
  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--admin-color-border)] pb-5">
        <h1 className="text-2xl font-black sm:text-3xl">فهرست خرید روزانه</h1>
        <ButtonLink href="/fulfillment" variant="outline">
          بازگشت به تکمیل سفارش‌ها
        </ButtonLink>
      </header>
      {data ? (
        <DailyPurchaseListView data={data} query={params.toString()} />
      ) : (
        <Alert tone="danger">دریافت فهرست خرید ناموفق بود. دوباره تلاش کنید.</Alert>
      )}
    </main>
  );
}
