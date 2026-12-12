import 'server-only';

import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';

export async function forwardProductStockRead(request: Request): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'Authentication required.' }, { status: 401 });
  const query = new URL(request.url).searchParams;
  const warehouseId = query.get('warehouseId');
  const productId = query.get('productId');
  if (!warehouseId || !productId) {
    return Response.json({ message: 'شناسهٔ انبار و محصول را مشخص کنید.' }, { status: 400 });
  }
  try {
    const params = new URLSearchParams({ warehouseId, productId });
    const response = await requestAdminCatalog(`/api/v1/inventory/stock/catalog?${params}`, token);
    return Response.json((await readJsonResponse(response)) ?? null, { status: response.status });
  } catch {
    return Response.json({ message: 'دریافت موجودی امکان‌پذیر نبود.' }, { status: 502 });
  }
}

export async function forwardInventoryMutation(
  request: Request,
  apiPath: string,
  method: 'POST' | 'PATCH',
): Promise<Response> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'Authentication required.' }, { status: 401 });
  try {
    const response = await requestAdminCatalog(apiPath, token, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: await request.text(),
    });
    return Response.json((await readJsonResponse(response)) ?? null, { status: response.status });
  } catch {
    return Response.json({ message: 'Inventory service is unavailable.' }, { status: 502 });
  }
}
