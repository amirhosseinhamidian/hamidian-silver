import { forwardSiteSettingsJson } from '@/lib/site-settings/site-settings-bff';

export function PUT(request: Request) {
  return forwardSiteSettingsJson(request, '/api/v1/site-settings/gift-finder', 'PUT');
}
