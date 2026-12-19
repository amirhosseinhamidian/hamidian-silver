import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

import { FestivalPublicPageSettings } from '@/components/campaigns/festival-public-page-settings';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { createAdminApiClient } from '@/lib/auth/server-api';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { festivalManagementPath } from '@/lib/campaigns/campaign-routes';

export const dynamic = 'force-dynamic';

export default async function FestivalSeoPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) notFound();
  const management = festivalManagementPath(id);
  const user = await requireAdminSession({
    permissions: ['settings.read'],
    returnTo: `${management}/seo`,
  });
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const response = await createAdminApiClient(token)
    .GET('/api/v1/campaigns/{id}/public-page', {
      params: { path: { id } },
      cache: 'no-store',
    })
    .catch(() => null);
  if (response?.response.status === 404) notFound();

  return (
    <main className="admin-container space-y-4 py-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-black">صفحهٔ عمومی و سئو</h1>
        <ButtonLink href={management} variant="outline">
          مدیریت جشنواره
        </ButtonLink>
      </header>
      {response?.data ? (
        <FestivalPublicPageSettings
          id={id}
          initial={response.data}
          canWrite={
            user.permissions.includes('settings.write') && user.permissions.includes('cms.write')
          }
        />
      ) : (
        <Alert tone="danger">دریافت تنظیمات صفحهٔ عمومی ممکن نشد. صفحه را تازه کنید.</Alert>
      )}
    </main>
  );
}
