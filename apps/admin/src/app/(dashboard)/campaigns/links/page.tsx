import { CampaignLinkBuilder } from '@/components/site-settings/campaign-link-builder';
import { ButtonLink } from '@/components/ui/button';
import { requireAdminSession } from '@/lib/auth/session';

export default async function CampaignLinksPage() {
  const user = await requireAdminSession({
    permissions: ['settings.read', 'settings.write'],
    returnTo: '/campaigns/links',
  });

  return (
    <main className="admin-container min-w-0 space-y-5 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">لینک‌های ردیابی</h1>
        <ButtonLink href="/campaigns" variant="outline">
          بازگشت به فهرست کمپین‌ها
        </ButtonLink>
      </header>
      <CampaignLinkBuilder canReadReports={user.permissions.includes('finance.read')} />
    </main>
  );
}
