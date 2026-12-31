import 'server-only';

import { cookies } from 'next/headers';

import { evaluateAdminAccess, type AdminPermission } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';

export async function forwardUserManagementMutation(
  request: Request,
  path: string,
  method: 'PATCH' | 'PUT' | 'POST',
  options: Readonly<{ bodyless?: boolean; permission?: AdminPermission }> = {},
): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const headers = options.permission ? { 'Cache-Control': 'private, no-store' } : undefined;
  if (!token)
    return Response.json({ message: 'Authentication required.' }, { status: 401, headers });
  try {
    if (options.permission) {
      const access = evaluateAdminAccess(await getAdminCurrentUser(), [options.permission]);
      if (access === 'unauthenticated') {
        return Response.json({ message: 'Authentication required.' }, { status: 401, headers });
      }
      if (access === 'forbidden') {
        return Response.json(
          { message: 'Required permission is missing.' },
          { status: 403, headers },
        );
      }
    }
    const body = options.bodyless ? undefined : await request.text();
    const response = await requestAdminCatalog(path, token, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body,
    });
    return Response.json((await readJsonResponse(response)) ?? null, {
      status: response.status,
      headers,
    });
  } catch {
    return Response.json(
      { message: 'User management service is unavailable.' },
      { status: 502, headers },
    );
  }
}
