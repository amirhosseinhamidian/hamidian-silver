import { cookies } from 'next/headers';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

type Context = { params: Promise<{ action: string }> };
const getActions = new Set(['options', 'catalog']);
const postActions = new Set(['customer-lookup', 'images', 'intake']);

async function forward(request: Request, context: Context) {
  const { action } = await context.params;
  const isGet = request.method === 'GET';
  if (!(isGet ? getActions : postActions).has(action)) return new Response(null, { status: 404 });

  const access = evaluateAdminAccess(await getAdminCurrentUser(), ['orders.social.write']);
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token || access !== 'granted') {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      { status: token && access === 'forbidden' ? 403 : 401 },
    );
  }

  try {
    const query = action === 'catalog' ? new URL(request.url).search : '';
    const isJson = action === 'customer-lookup';
    const response = await requestAdminCatalog(`/api/v1/orders/social/${action}${query}`, token, {
      method: request.method,
      ...(isGet
        ? {}
        : {
            body: isJson ? await request.text() : await request.formData(),
            ...(isJson ? { headers: { 'Content-Type': 'application/json' } } : {}),
          }),
    });
    return Response.json(await readJsonResponse(response), {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ message: 'ارتباط با سرویس ثبت سفارش برقرار نشد.' }, { status: 502 });
  }
}

export const GET = forward;
export const POST = forward;
