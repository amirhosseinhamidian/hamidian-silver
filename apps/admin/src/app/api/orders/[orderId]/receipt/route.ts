import { cookies } from 'next/headers';
import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

export async function POST(request: Request, { params }: { params: Promise<{ orderId: string }> }) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'احراز هویت لازم است.' }, { status: 401 });
  const access = evaluateAdminAccess(await getAdminCurrentUser(), [
    'orders.social.write',
    'finance.accounts.select',
  ]);
  if (access !== 'granted') {
    return Response.json(
      { message: 'دسترسی لازم را ندارید.' },
      {
        status: access === 'forbidden' ? 403 : 401,
      },
    );
  }
  const { orderId } = await params;
  try {
    const result = await requestAdminCatalog(
      `/api/v1/payments/orders/${encodeURIComponent(orderId)}/social-receipt/supplemental`,
      token,
      { method: 'POST', body: await request.formData() },
    );
    return Response.json(await readJsonResponse(result), { status: result.status });
  } catch {
    return Response.json({ message: 'ارتباط با سرویس رسید برقرار نشد.' }, { status: 502 });
  }
}
