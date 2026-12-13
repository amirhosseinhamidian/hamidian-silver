import 'server-only';

import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from './catalog-api';
import type { ProductDraftPage, ServerProductDraft } from './product-form-draft';

export const productFormDraftApi = '/api/v1/catalog/product-form-drafts';
export const productFormDraftUuid =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu;

async function token() {
  return (await cookies()).get(SESSION_COOKIE_NAME)?.value;
}

export function forwardProductDraftRead(path: string, image = false): Promise<Response> {
  return forwardPrivateCatalogRead(productFormDraftApi + path, image);
}

export const privateCatalogHeaders = {
  'Cache-Control': 'private, no-store',
  'X-Robots-Tag': 'noindex, nofollow',
};

export async function forwardPrivateCatalogRead(path: string, image = false): Promise<Response> {
  const credential = await token();
  const headers = privateCatalogHeaders;
  if (!credential)
    return Response.json(
      { message: 'دسترسی به پیش‌نویس نیاز به ورود دارد.' },
      { status: 401, headers },
    );

  try {
    const response = await requestAdminCatalog(path, credential);
    if (!image || !response.ok) {
      return Response.json((await readJsonResponse(response)) ?? null, {
        status: response.status,
        headers,
      });
    }
    const mimeType = response.headers.get('Content-Type');
    if (!mimeType || !/^image\/(jpeg|png|webp|avif)$/u.test(mimeType)) {
      return new Response(null, { status: 502, headers });
    }
    return new Response(response.body, {
      headers: { ...headers, 'Content-Type': mimeType, 'X-Content-Type-Options': 'nosniff' },
    });
  } catch {
    return Response.json({ message: 'دریافت پیش‌نویس ناموفق بود.' }, { status: 502, headers });
  }
}

export async function loadProductFormDraft(id: string) {
  const response = await forwardProductDraftRead('/' + id);
  return response.ok ? ((await response.json()) as ServerProductDraft) : null;
}

export async function loadProductFormDrafts(page: number) {
  const response = await forwardProductDraftRead('?page=' + page);
  return response.ok ? ((await response.json()) as ProductDraftPage) : null;
}
