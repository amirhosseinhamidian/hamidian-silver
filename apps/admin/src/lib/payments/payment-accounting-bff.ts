import 'server-only';

import { cookies } from 'next/headers';
import type { AdminPermission } from '@/lib/auth/access-control';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

export async function forwardPaymentAccounting(
  request: Request,
  path: string,
  permissions: AdminPermission[],
) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const access = token
    ? evaluateAdminAccess(await getAdminCurrentUser(), permissions)
    : 'unauthenticated';
  if (!token || access !== 'granted') {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      {
        status: access === 'forbidden' ? 403 : 401,
      },
    );
  }

  try {
    const response = await requestAdminCatalog(`/api/v1/payments${path}`, token, {
      method: request.method,
      ...(request.method === 'POST'
        ? { headers: { 'Content-Type': 'application/json' }, body: await request.text() }
        : {}),
    });
    return Response.json(await readJsonResponse(response), {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ message: 'ارتباط با بخش پرداخت برقرار نشد.' }, { status: 502 });
  }
}
