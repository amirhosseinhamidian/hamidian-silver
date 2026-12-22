import { notFound } from 'next/navigation';
import { MarketRatesView } from '@/components/market-rates/market-rates-view';
import { requireAdminSession } from '@/lib/auth/session';
import { isSofAdminNavigationEnabled } from '@/lib/navigation/sof-admin-navigation';

export default async function MarketRatesPage() {
  if (!isSofAdminNavigationEnabled()) notFound();
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: '/finance/market-rates',
  });

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8">
      <h1 className="text-2xl font-black sm:text-3xl">نرخ بازار</h1>
      <MarketRatesView canApprove={user.permissions.includes('finance.approve')} />
    </main>
  );
}
