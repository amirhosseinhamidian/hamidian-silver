import { cookies } from 'next/headers';

import { evaluateAdminAccess } from '@/lib/auth/access-control';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog } from '@/lib/catalog/catalog-api';

type RouteContext = Readonly<{ params: Promise<{ orderId: string }> }>;

export async function GET(request: Request, { params }: RouteContext): Promise<Response> {
  const headers = {
    'Cache-Control': 'private, no-store',
    'X-Robots-Tag': 'noindex, nofollow',
    'X-Content-Type-Options': 'nosniff',
  };
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token)
    return Response.json({ message: 'Authentication required.' }, { status: 401, headers });

  try {
    const access = evaluateAdminAccess(await getAdminCurrentUser(), [
      'orders.read',
      'finance.read',
    ]);
    if (access !== 'granted') {
      return Response.json(
        { message: 'دسترسی لازم را ندارید.' },
        { status: access === 'unauthenticated' ? 401 : 403, headers },
      );
    }
    const { orderId } = await params;
    const response = await requestAdminCatalog(
      `/api/v1/orders/${encodeURIComponent(orderId)}/invoice`,
      token,
      { headers: { Accept: 'application/pdf' } },
    );
    if (!response.ok) {
      return Response.json(
        { message: 'دریافت فاکتور امکان‌پذیر نیست.' },
        { status: response.status, headers },
      );
    }
    const download = new URL(request.url).searchParams.get('download') === '1';
    const disposition = response.headers.get('content-disposition') ?? 'inline';
    return new Response(response.body, {
      headers: {
        ...headers,
        'Content-Type': 'application/pdf',
        'Content-Disposition': download
          ? disposition.replace(/^inline\b/, 'attachment')
          : disposition,
      },
    });
  } catch {
    return Response.json({ message: 'دریافت فاکتور امکان‌پذیر نیست.' }, { status: 502, headers });
  }
}
