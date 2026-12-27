import { redirect } from 'next/navigation';
import { StoreMaintenanceView } from '@/components/site-settings/store-maintenance-view';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';

export const dynamic = 'force-dynamic';

export default async function StoreMaintenancePage() {
  const user = await requireAdminSession({
    permissions: ['settings.read'],
    returnTo: '/settings/maintenance',
  });
  if (!user.roles.includes('MANAGER')) redirect('/access-denied');

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black">حالت تعمیرات فروشگاه</h1>
        <ButtonLink variant="outline" href="/settings">
          بازگشت به تنظیمات سایت
        </ButtonLink>
      </header>
      <StoreMaintenanceView
        canWrite={user.permissions.includes('settings.write')}
        canReadAudit={user.permissions.includes('audit.read')}
      />
    </main>
  );
}
