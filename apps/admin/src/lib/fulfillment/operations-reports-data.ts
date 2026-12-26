import 'server-only';

import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

export async function loadOperationalReport<T>(
  apiPath: '/api/v1/operations/orders/purchase-list' | '/api/v1/shipping/tracking',
  query: URLSearchParams,
): Promise<T | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(apiPath + '?' + query, token);
    return response.ok ? ((await readJsonResponse(response)) as T | null) : null;
  } catch {
    return null;
  }
}
