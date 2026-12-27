import type { IncomingMessage } from 'node:http';

export const guideArticleBodyLimit = 500 * 1024;
export const guideArticleBodyMessage = 'حجم درخواست ذخیرهٔ مقاله نباید از ۵۰۰ کیلوبایت بیشتر باشد.';

export function isGuideArticleWrite(request: Pick<IncomingMessage, 'method' | 'url'>): boolean {
  const path = request.url?.split('?')[0] ?? '';
  return (
    (request.method === 'POST' && /^\/api\/v1\/guide\/articles\/?$/i.test(path)) ||
    (request.method === 'PATCH' && /^\/api\/v1\/guide\/articles\/[^/]+\/?$/i.test(path))
  );
}

export function acceptsGuideArticleJson(request: IncomingMessage): boolean {
  return (
    isGuideArticleWrite(request) &&
    /^application\/json(?:\s*;|$)/i.test(request.headers['content-type'] ?? '')
  );
}
