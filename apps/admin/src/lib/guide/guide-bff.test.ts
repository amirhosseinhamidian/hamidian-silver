import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({ send: vi.fn() }));
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: async () => ({ get: () => ({ value: 'test-token' }) }),
}));
vi.mock('@/lib/catalog/catalog-api', () => ({
  requestAdminCatalog: mocks.send,
  readJsonResponse: (response: Response) => response.json(),
}));

import { forwardGuideRequest } from './guide-bff';

beforeEach(() => {
  mocks.send.mockReset();
  mocks.send.mockImplementation(async () => Response.json({ id: 'article' }));
});

const collection = '/api/v1/guide/articles';

function requestWithBody(body: string) {
  return new Request('http://admin.local/api/guide/articles', { method: 'POST', body });
}

it.each([
  ['POST', collection],
  ['PATCH', collection + '/article'],
] as const)('limits %s article JSON by UTF-8 bytes before forwarding', async (method, path) => {
  const limits = ['ن'.repeat(255_999), 'ن'.repeat(256_000), 'ن'.repeat(256_000) + 'x'];
  expect((await forwardGuideRequest(requestWithBody(limits[0]), path, method)).status).toBe(200);
  expect((await forwardGuideRequest(requestWithBody(limits[1]), path, method)).status).toBe(200);
  const rejected = await forwardGuideRequest(requestWithBody(limits[2]), path, method);
  expect(rejected.status).toBe(413);
  expect(await rejected.json()).toEqual({
    message: 'حجم درخواست ذخیرهٔ مقاله نباید از ۵۰۰ کیلوبایت بیشتر باشد.',
  });
  expect(mocks.send).toHaveBeenCalledTimes(2);
  expect(mocks.send).toHaveBeenLastCalledWith(
    path,
    'test-token',
    expect.objectContaining({
      method,
      body: limits[1],
    }),
  );
});

it('keeps the existing body forwarding for the article status route', async () => {
  const result = await forwardGuideRequest(
    requestWithBody('x'.repeat(512_001)),
    collection + '/article/status',
    'PATCH',
  );
  expect(result.status).toBe(200);
  expect(mocks.send).toHaveBeenCalledOnce();
});
