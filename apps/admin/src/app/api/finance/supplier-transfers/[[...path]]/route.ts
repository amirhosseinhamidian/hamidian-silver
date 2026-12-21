import { cookies } from 'next/headers';
import type { AdminPermission } from '@/lib/auth/access-control';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog } from '@/lib/catalog/catalog-api';

type Context = { params: Promise<{ path?: string[] }> };
const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const routes: {
  method: string;
  path: RegExp;
  permission?: AdminPermission;
  multipart?: boolean;
}[] = [
  { method: 'GET', path: /^(|suppliers|report)$/ },
  { method: 'GET', path: /^report\/export$/, permission: 'finance.export' },
  { method: 'GET', path: new RegExp(`^${uuid}$`, 'i') },
  {
    method: 'GET',
    path: new RegExp(`^${uuid}/documents(?:/${uuid})?$`, 'i'),
    permission: 'finance.documents.read',
  },
  { method: 'POST', path: /^$/, permission: 'finance.record' },
  { method: 'POST', path: new RegExp(`^${uuid}/returns$`, 'i'), permission: 'finance.record' },
  {
    method: 'POST',
    path: new RegExp(`^${uuid}/documents/(RECEIPT|INVOICE)$`),
    permission: 'finance.documents.write',
    multipart: true,
  },
  { method: 'PATCH', path: new RegExp(`^${uuid}$`, 'i'), permission: 'finance.correct' },
];

async function forward(request: Request, { params }: Context) {
  const segments = (await params).path ?? [];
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
  const access = evaluateAdminAccess(await getAdminCurrentUser(), permissions);
  if (access !== 'granted') {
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
      `/api/v1/finance/supplier-transfers${path ? `/${path}` : ''}${new URL(request.url).search}`,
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
    return Response.json(
      { message: 'ارتباط با بخش واریزی تأمین‌کنندگان برقرار نشد.' },
      { status: 502 },
    );
  }
}

export { forward as GET, forward as PATCH, forward as POST };
