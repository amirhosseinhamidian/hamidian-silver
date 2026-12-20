import 'server-only';

import { cookies } from 'next/headers';
import type { AdminPermission } from '@/lib/auth/access-control';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

export async function forwardFinanceAccounts(
  request: Request,
  permission: AdminPermission,
  path = '',
) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });
  const access = evaluateAdminAccess(await getAdminCurrentUser(), [permission]);
  if (access !== 'granted') {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      { status: access === 'unauthenticated' ? 401 : 403 },
    );
  }

  try {
    const response = await requestAdminCatalog(`/api/v1/finance/accounts${path}`, token, {
      method: request.method,
      ...(request.method === 'GET'
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: await request.text() }),
    });
    return Response.json(await readJsonResponse(response), {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ message: 'ارتباط با بخش حساب‌های مالی برقرار نشد.' }, { status: 502 });
  }
}
