import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { adminOrderIdPattern } from '@/lib/orders/orders-model';

type RouteContext = Readonly<{ params: Promise<{ orderId: string }> }>;

export async function GET(_request: Request, { params }: RouteContext) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'Authentication required.' }, { status: 401 });

  const { orderId } = await params;
  if (!adminOrderIdPattern.test(orderId)) {
    return Response.json({ message: 'Invalid order ID.' }, { status: 400 });
  }

  try {
    const query = new URLSearchParams({ orderId });
    const response = await requestAdminCatalog(`/api/v1/payments/reconciliations?${query}`, token);
    return Response.json((await readJsonResponse(response)) ?? null, { status: response.status });
  } catch {
    return Response.json({ message: 'Payment service is unavailable.' }, { status: 502 });
  }
}
