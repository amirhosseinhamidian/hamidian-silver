import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json({ message: 'ورود به حساب لازم است.' }, { status: 401 });
  const { productId } = await params;
  try {
    const response = await requestAdminCatalog(
      `/api/v1/catalog/products/${encodeURIComponent(productId)}/publication-quality`,
      token,
    );
    return Response.json((await readJsonResponse(response)) ?? null, {
      status: response.status,
      headers: { 'Cache-Control': 'private, no-store' },
    });
  } catch {
    return Response.json({ message: 'بررسی شرایط انتشار در دسترس نیست.' }, { status: 502 });
  }
}
