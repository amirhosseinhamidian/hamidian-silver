import 'server-only';

import { cookies } from 'next/headers';
import type { AdminPermission } from '@/lib/auth/access-control';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

type Action = 'preview' | 'confirm' | 'adjustments' | 'transition';

const actionPermissions: Record<Action, AdminPermission> = {
  preview: 'finance.approve',
  confirm: 'finance.approve',
  adjustments: 'finance.correct',
  transition: 'finance.approve',
};

export async function forwardFinanceOpening(request: Request, action?: Action) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });
  const user = await getAdminCurrentUser();
  const permissions: AdminPermission[] = ['finance.read'];
  if (action) permissions.push(actionPermissions[action]);
  const access = evaluateAdminAccess(user, permissions);
  if (access === 'unauthenticated') {
    return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });
  }
  if (
    access === 'forbidden' ||
    (action && action !== 'adjustments' && !user?.roles.includes('MANAGER'))
  ) {
    return Response.json({ message: 'دسترسی لازم را ندارید.' }, { status: 403 });
  }

  try {
    const path = `${action ? `/${action}` : ''}${new URL(request.url).search}`;
    const response = await requestAdminCatalog(`/api/v1/finance/opening${path}`, token, {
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
    return Response.json({ message: 'ارتباط با بخش افتتاحیه برقرار نشد.' }, { status: 502 });
  }
}
