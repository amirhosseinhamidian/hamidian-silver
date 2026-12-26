import { getAdminCurrentUser } from '@/lib/auth/session';
import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { forwardSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export async function PUT(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return Response.json(null, { status: 404 });

  const user = await getAdminCurrentUser();
  if (
    !user ||
    !user.permissions.includes('settings.write') ||
    !user.permissions.includes('cms.write')
  ) {
    return Response.json(null, {
      status: user ? 403 : 401,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  }
  return forwardSiteSettingsJson(
    request,
    `/api/v1/campaigns/${id}/public-page`,
    'PUT',
    'settings.write',
  );
}
