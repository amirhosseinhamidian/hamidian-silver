import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  getAdminCurrentUser: vi.fn(),
  requestAdminCatalog: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookieGet }) }));
vi.mock('@/lib/auth/session', () => ({ getAdminCurrentUser: mocks.getAdminCurrentUser }));
vi.mock('@/lib/catalog/catalog-api', () => ({
  requestAdminCatalog: mocks.requestAdminCatalog,
  readJsonResponse: (response: Response) => response.json(),
}));

import { GET as listCampaigns, POST as createCampaign } from '@/app/api/campaigns/route';
import {
  GET as readDetails,
  PATCH as updateCampaign,
  DELETE as discardCampaign,
} from '@/app/api/campaigns/[id]/route';
import {
  GET as readRelationships,
  PATCH as updateRelationships,
} from '@/app/api/campaigns/[id]/relationships/route';
import { POST as previewDesign } from '@/app/api/campaigns/[id]/design/preview/route';
import { POST as transitionCampaign } from '@/app/api/campaigns/[id]/transitions/route';
import { GET as readQuota } from '@/app/api/campaigns/[id]/quota/route';
import { PUT as saveQuotas } from '@/app/api/campaigns/[id]/quotas/route';

const id = '10000000-0000-4000-8000-000000000001';
const context = { params: Promise.resolve({ id }) };
const uri = `http://admin.local/api/campaigns/${id}`;

describe('shared campaign BFF', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.cookieGet.mockReturnValue({ value: 'session' });
  });

  it('requires an authenticated principal and settings.read before forwarding', async () => {
    mocks.cookieGet.mockReturnValueOnce(undefined);
    expect((await listCampaigns(new Request('http://admin.local/api/campaigns'))).status).toBe(401);
    mocks.getAdminCurrentUser
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ permissions: ['settings.write'] });
    expect((await readDetails(new Request(uri), context)).status).toBe(401);
    expect((await readRelationships(new Request(`${uri}/relationships`), context)).status).toBe(
      403,
    );
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('keeps unsaved festival preview private and permits a read-only principal', async () => {
    const body = JSON.stringify({ timing: 'ACTIVE', sections: [] });
    const request = () => new Request(`${uri}/design/preview`, { method: 'POST', body });
    mocks.cookieGet.mockReturnValueOnce(undefined);
    mocks.getAdminCurrentUser
      .mockResolvedValueOnce({ permissions: ['settings.write'] })
      .mockResolvedValueOnce({ permissions: ['settings.read'] });
    for (const [status, target] of [
      [400, { params: Promise.resolve({ id: 'bad' }) }],
      [401, context],
      [403, context],
    ] as const) {
      const response = await previewDesign(request(), target);
      expect(response.status).toBe(status);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    }
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
    mocks.requestAdminCatalog.mockResolvedValueOnce(Response.json({ timing: 'ACTIVE' }));
    const response = await previewDesign(request(), context);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.requestAdminCatalog).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/campaigns/${id}/design/preview`,
      'session',
      { method: 'POST', headers: { 'Content-Type': 'application/json' }, body },
    );
  });

  it('forwards a relationship page with private caching and rejects invalid IDs', async () => {
    mocks.getAdminCurrentUser.mockResolvedValue({ permissions: ['settings.read'] });
    mocks.requestAdminCatalog.mockResolvedValueOnce(
      Response.json({ items: [], page: 2, hasMore: false }),
    );
    const response = await readRelationships(new Request(`${uri}/relationships?page=2`), context);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ page: 2 });
    expect(mocks.requestAdminCatalog).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/campaigns/${id}/relationships?page=2`,
      'session',
    );
    expect(
      (await readDetails(new Request(uri), { params: Promise.resolve({ id: 'bad' }) })).status,
    ).toBe(400);
    expect(mocks.requestAdminCatalog).toHaveBeenCalledTimes(1);
  });

  it('keeps the dedicated sales view and filters in the read-only list request', async () => {
    mocks.getAdminCurrentUser.mockResolvedValue({ permissions: ['settings.read'] });
    mocks.requestAdminCatalog.mockResolvedValueOnce(Response.json({ items: [], page: 2 }));
    const query = 'view=sales&status=ACTIVE&sort=oldest&page=2';
    const response = await listCampaigns(new Request(`http://admin.local/api/campaigns?${query}`));
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toMatchObject({ page: 2 });
    const [path, token] = mocks.requestAdminCatalog.mock.calls[0];
    expect(token).toBe('session');
    const forwarded = new URL(path, 'http://api.local');
    expect(forwarded.pathname).toBe('/api/v1/campaigns');
    expect(Object.fromEntries(forwarded.searchParams)).toMatchObject({
      view: 'sales',
      status: 'ACTIVE',
      sort: 'oldest',
      page: '2',
    });
  });

  it('blocks campaign mutations for a read-only principal', async () => {
    mocks.getAdminCurrentUser.mockResolvedValue({ permissions: ['settings.read'] });
    expect((await createCampaign(new Request(uri, { method: 'POST' }))).status).toBe(403);
    expect((await updateCampaign(new Request(uri, { method: 'PATCH' }), context)).status).toBe(403);
    expect((await updateRelationships(new Request(uri, { method: 'PATCH' }), context)).status).toBe(
      403,
    );
    expect((await discardCampaign(new Request(uri, { method: 'DELETE' }), context)).status).toBe(
      403,
    );
    expect((await transitionCampaign(new Request(uri, { method: 'POST' }), context)).status).toBe(
      403,
    );
    expect(
      (await saveQuotas(new Request(`${uri}/quotas`, { method: 'PUT' }), context)).status,
    ).toBe(403);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('forwards a valid variant quota lookup with settings.read', async () => {
    const variantId = '10000000-0000-4000-8000-000000000002';
    mocks.getAdminCurrentUser.mockResolvedValue({ permissions: ['settings.read'] });
    mocks.requestAdminCatalog.mockResolvedValueOnce(Response.json({ variantId }));
    const invalid = await readQuota(new Request(`${uri}/quota?slug=ring&variantId=bad`), context);
    expect(invalid.status).toBe(400);
    const query = `slug=ring&variantId=${variantId}`;
    const response = await readQuota(new Request(`${uri}/quota?${query}`), context);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({ variantId });
    expect(mocks.requestAdminCatalog).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/campaigns/${id}/quota?${query}`,
      'session',
    );
  });

  it('reports an unavailable auth service without forwarding the mutation', async () => {
    mocks.getAdminCurrentUser.mockRejectedValue(new Error('Unavailable'));
    const response = await discardCampaign(new Request(uri, { method: 'DELETE' }), context);
    expect(response.status).toBe(502);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('forwards explicit nulls and preserves API conflicts for a writer', async () => {
    mocks.getAdminCurrentUser.mockResolvedValue({ permissions: ['settings.write'] });
    mocks.requestAdminCatalog.mockResolvedValue(
      Response.json({ message: 'Conflict' }, { status: 409 }),
    );
    const body = JSON.stringify({
      salesFestivalId: null,
      expectedRevision: 7,
      reason: 'اصلاح مالک',
    });
    const response = await updateRelationships(
      new Request(`${uri}/relationships`, { method: 'PATCH', body }),
      context,
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ message: 'Conflict' });
    expect(mocks.requestAdminCatalog).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/campaigns/${id}/relationships`,
      'session',
      {
        body,
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
      },
    );
  });
});
