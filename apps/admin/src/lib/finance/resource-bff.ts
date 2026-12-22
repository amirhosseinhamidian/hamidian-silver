import 'server-only';

import { cookies } from 'next/headers';
import type { AdminPermission } from '@/lib/auth/access-control';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog } from '@/lib/catalog/catalog-api';

export type FinanceRoute = {
  method: string;
  path: RegExp;
  permission?: AdminPermission;
  additionalPermission?: AdminPermission;
  multipart?: boolean;
  managerOnly?: boolean;
};
export const financeUuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';

export async function forwardFinanceResource(
  request: Request,
  segments: string[],
  resource:
    | 'supplier-transfers'
    | 'plating-expenses'
    | 'current-expenses'
    | 'cash-flow'
    | 'refund-queue'
    | 'period-accounting'
    | 'reports-v2'
    | 'market-rates'
    | 'funds',
  routes: readonly FinanceRoute[],
) {
  if (segments.some((segment) => !/^[a-z0-9-]+$/i.test(segment))) {
    return Response.json({ message: 'مسیر پیدا نشد.' }, { status: 404 });
  }
  const path = segments.join('/');
  const route = routes.find((item) => item.method === request.method && item.path.test(path));
  if (!route) return Response.json({ message: 'مسیر پیدا نشد.' }, { status: 404 });
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });

  const permissions: AdminPermission[] = ['finance.read'];
  if (route.permission) permissions.push(route.permission);
  if (route.additionalPermission) permissions.push(route.additionalPermission);
  const user = await getAdminCurrentUser();
  const access = evaluateAdminAccess(user, permissions);
  if (access !== 'granted' || (route.managerOnly && !user?.roles.includes('MANAGER'))) {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      { status: access === 'unauthenticated' ? 401 : 403 },
    );
  }

  const sourceType = request.headers.get('Content-Type') ?? '';
  if (route.multipart && !sourceType.startsWith('multipart/form-data;')) {
    return Response.json({ message: 'درخواست پیوست معتبر نیست.' }, { status: 400 });
  }
  try {
    const response = await requestAdminCatalog(
      `/api/v1/finance/${resource}${path ? `/${path}` : ''}${new URL(request.url).search}`,
      token,
      request.method === 'GET'
        ? {}
        : route.multipart
          ? {
              method: request.method,
              body: request.body,
              headers: { 'Content-Type': sourceType },
              ...{ duplex: 'half' },
            }
          : {
              method: request.method,
              headers: { 'Content-Type': 'application/json' },
              body: await request.text(),
            },
    );
    const headers = new Headers({
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    for (const key of ['Content-Type', 'Content-Disposition', 'Content-Security-Policy']) {
      const value = response.headers.get(key);
      if (value) headers.set(key, value);
    }
    return new Response(response.body, { status: response.status, headers });
  } catch {
    return Response.json({ message: 'ارتباط با بخش مالی برقرار نشد.' }, { status: 502 });
  }
}
