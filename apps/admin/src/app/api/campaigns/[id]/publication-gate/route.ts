import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { readSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return Response.json({ message: 'Invalid campaign ID.' }, { status: 400 });
  const query = new URL(request.url).searchParams;
  return readSiteSettingsJson(`/api/v1/campaigns/${id}/publication-gate?${query}`, 'settings.read');
}
