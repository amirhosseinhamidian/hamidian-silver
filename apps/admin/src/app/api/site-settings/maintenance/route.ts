import {
  forwardSiteSettingsJson,
  readSiteSettingsJson,
} from '@/lib/site-settings/site-settings-bff';

const endpoint = '/api/v1/site-settings/maintenance';

export function GET() {
  return readSiteSettingsJson(endpoint, 'settings.read', true);
}

export function PUT(request: Request) {
  return forwardSiteSettingsJson(request, endpoint, 'PUT', 'settings.write', true);
}
