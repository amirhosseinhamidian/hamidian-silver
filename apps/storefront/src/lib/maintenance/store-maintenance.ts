import type { components } from '@hamidian/contracts';
import { createServerApiClient } from '@/lib/api/server-client';
import { renderMaintenancePage } from './maintenance-page';

type StoreStatus = components['schemas']['PublicStoreMaintenanceDto'];

export async function readStoreMaintenance(apiOrigin: string): Promise<StoreStatus | null> {
  const { data, response } = await createServerApiClient({ apiOrigin }).GET(
    '/api/v1/site-settings/public/maintenance',
    { cache: 'no-store', signal: AbortSignal.timeout(1_500) },
  );
  // During a rolling upgrade the previous healthy API does not expose this route.
  if (response.status === 404) return null;
  if (!data || !['NORMAL', 'DRAIN', 'MAINTENANCE'].includes(data.mode)) {
    throw new Error('Store maintenance state is unavailable.');
  }
  return data;
}

export function storefrontUnavailable(status: StoreStatus | null, method: string, title?: string) {
  const headers = new Headers({
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Robots-Tag': 'noindex, nofollow',
  });
  const seconds = status?.until ? Math.ceil((Date.parse(status.until) - Date.now()) / 1000) : 0;
  let returnTime: string | undefined;
  if (seconds > 0 && status?.until) {
    headers.set('Retry-After', String(seconds));
    if (method !== 'HEAD') {
      returnTime = new Intl.DateTimeFormat('fa-IR', {
        timeZone: 'Asia/Tehran',
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(status.until));
    }
  }
  return new Response(
    method === 'HEAD'
      ? null
      : renderMaintenancePage({
          title,
          message: status?.message,
          contactPhone: status?.contactPhone,
          returnTime,
        }),
    { status: 503, headers },
  );
}
