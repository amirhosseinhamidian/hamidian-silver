import { readSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export async function GET(request: Request) {
  const response = await readSiteSettingsJson(
    `/api/v1/growth-attribution/gift-finder${new URL(request.url).search}`,
  );
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}
