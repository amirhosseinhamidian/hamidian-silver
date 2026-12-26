import { cookies } from 'next/headers';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog } from '@/lib/catalog/catalog-api';

const uuid = '[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}';
const reads = new RegExp(
  `^(?:summary|activity|performance|variants/${uuid}/lots|lots/${uuid}/movements)?$`,
  'i',
);
const preference = new RegExp(`^variants/${uuid}/preference$`, 'i');

async function forward(request: Request, { params }: { params: Promise<{ path?: string[] }> }) {
  const segments = (await params).path ?? [];
  const route = segments.join('/');
  const read = request.method === 'GET';
  if (
    segments.some((part) => !/^[a-z0-9-]+$/i.test(part)) ||
    !(read
      ? reads.test(route)
      : request.method === 'POST'
        ? route === 'movements'
        : route === 'goal' || preference.test(route))
  ) {
    return Response.json({ message: 'مسیر پیدا نشد.' }, { status: 404 });
  }
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });
  const permissions = read
    ? route === 'performance'
      ? (['inventory.read', 'finance.read'] as const)
      : (['inventory.read'] as const)
    : (['inventory.read', 'inventory.write'] as const);
  const access = evaluateAdminAccess(await getAdminCurrentUser(), permissions);
  if (access !== 'granted') {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      { status: access === 'unauthenticated' ? 401 : 403 },
    );
  }
  const query = new URL(request.url).search;
  try {
    const response = await requestAdminCatalog(
      '/api/v1/inventory/dedicated' + (route ? '/' + route : '') + query,
      token,
      read
        ? {}
        : {
            method: request.method,
            headers: { 'Content-Type': 'application/json' },
            body: await request.text(),
          },
    );
    return new Response(response.body, {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' },
    });
  } catch {
    return Response.json({ message: 'ارتباط با بخش موجودی ممکن نشد.' }, { status: 502 });
  }
}
export { forward as GET, forward as POST, forward as PATCH };
