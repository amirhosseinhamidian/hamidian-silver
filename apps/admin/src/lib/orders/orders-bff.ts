import 'server-only';

import { cookies } from 'next/headers';

import { evaluateAdminAccess, type AdminPermission } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';

export async function forwardOrderMutation(
  request: Request,
  apiPath: string,
  method: 'POST' | 'PATCH',
  permission?: AdminPermission | readonly AdminPermission[],
): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'Authentication required.' }, { status: 401 });

  if (permission) {
    const access = evaluateAdminAccess(
      await getAdminCurrentUser(),
      typeof permission === 'string' ? [permission] : permission,
    );
    if (access !== 'granted') {
      return Response.json(
        { message: 'دسترسی لازم را ندارید.' },
        { status: access === 'unauthenticated' ? 401 : 403 },
      );
    }
  }

  try {
    const response = await requestAdminCatalog(apiPath, token, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: await request.text(),
    });

    return Response.json((await readJsonResponse(response)) ?? null, { status: response.status });
  } catch {
    return Response.json({ message: 'Order service is unavailable.' }, { status: 502 });
  }
}
