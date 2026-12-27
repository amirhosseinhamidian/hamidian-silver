import { readSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams.get('q')?.trim().slice(0, 120) ?? '';
  const params = new URLSearchParams({ q: query, limit: '20' });
  return readSiteSettingsJson(`/api/v1/guide/public/articles?${params}`, 'settings.read');
}
