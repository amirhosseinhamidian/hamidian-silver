import 'server-only';

import { cookies } from 'next/headers';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';

const articleBodyLimit = 500 * 1024;
const articleBodyMessage = 'حجم درخواست ذخیرهٔ مقاله نباید از ۵۰۰ کیلوبایت بیشتر باشد.';

function isArticleWrite(path: string, method: string) {
  return (
    (method === 'POST' && path === '/api/v1/guide/articles') ||
    (method === 'PATCH' && /^\/api\/v1\/guide\/articles\/[^/?]+$/.test(path))
  );
}

async function readArticleBody(request: Request): Promise<string | null> {
  const reader = request.body?.getReader();
  if (!reader) return '';

  const decoder = new TextDecoder();
  const chunks: string[] = [];
  let size = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) return chunks.join('') + decoder.decode();
      size += value.byteLength;
      if (size > articleBodyLimit) {
        void reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(decoder.decode(value, { stream: true }));
    }
  } finally {
    reader.releaseLock();
  }
}

async function upstream(response: Response): Promise<Response> {
  if (response.status === 204) return new Response(null, { status: 204 });
  return Response.json((await readJsonResponse(response)) ?? null, { status: response.status });
}

export async function forwardGuideRequest(
  request: Request,
  apiPath: string,
  method: 'POST' | 'PATCH' | 'DELETE',
): Promise<Response> {
  const accessToken = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!accessToken) return Response.json({ message: 'Authentication required.' }, { status: 401 });
  try {
    const articleWrite = isArticleWrite(apiPath, method);
    let body: string | null | undefined;
    if (method !== 'DELETE') {
      body = articleWrite ? await readArticleBody(request) : await request.text();
    }
    if (body === null) return Response.json({ message: articleBodyMessage }, { status: 413 });
    const response = await requestAdminCatalog(apiPath, accessToken, {
      method,
      headers: body === undefined ? undefined : { 'Content-Type': 'application/json' },
      body,
    });
    return upstream(response);
  } catch {
    return Response.json({ message: 'Guide service is unavailable.' }, { status: 502 });
  }
}
