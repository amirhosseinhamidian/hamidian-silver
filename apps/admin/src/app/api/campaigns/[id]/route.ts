import { isCampaignId } from '@/lib/campaigns/campaign-model';
import {
  forwardSiteSettingsJson,
  readSiteSettingsJson,
} from '@/lib/site-settings/site-settings-bff';

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return Response.json({ message: 'Invalid campaign ID.' }, { status: 400 });
  const query = new URL(request.url).searchParams;
  return readSiteSettingsJson(`/api/v1/campaigns/${id}?${query}`, 'settings.read');
}

export async function PATCH(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return Response.json({ message: 'Invalid campaign ID.' }, { status: 400 });
  return forwardSiteSettingsJson(request, `/api/v1/campaigns/${id}`, 'PATCH', 'settings.write');
}

export async function DELETE(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id)) return Response.json({ message: 'Invalid campaign ID.' }, { status: 400 });
  return forwardSiteSettingsJson(request, `/api/v1/campaigns/${id}`, 'DELETE', 'settings.write');
}
