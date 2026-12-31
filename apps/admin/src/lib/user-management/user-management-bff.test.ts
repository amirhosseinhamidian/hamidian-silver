import { beforeEach, expect, it, vi } from 'vitest';

const { cookie, upstream, currentUser } = vi.hoisted(() => ({
  cookie: vi.fn(),
  upstream: vi.fn(),
  currentUser: vi.fn(),
}));
vi.mock('next/headers', () => ({ cookies: async () => ({ get: cookie }) }));
vi.mock('@/lib/auth/session', () => ({ getAdminCurrentUser: currentUser }));
vi.mock('@/lib/catalog/catalog-api', () => ({
  requestAdminCatalog: upstream,
  readJsonResponse: (response: Response) => response.json(),
}));

import { POST as createUser } from '@/app/api/admin-users/route';
import { PATCH as editProfile } from '@/app/api/admin-users/[userId]/profile/route';
import { POST as revokeSessions } from '@/app/api/admin-users/[userId]/sessions/revoke/route';

const body = JSON.stringify({ phone: '۰۹۱۲۰۰۰۰۰۰۱', roleCodes: ['ADMIN'] });
const createRequest = () =>
  new Request('http://admin.local/api/admin-users', { method: 'POST', body });

beforeEach(() => {
  cookie.mockReset();
  upstream.mockReset();
  currentUser.mockReset();
});

it('rejects creation without a session and forwards authenticated JSON and conflict status', async () => {
  expect((await createUser(createRequest())).status).toBe(401);
  expect(upstream).not.toHaveBeenCalled();

  cookie.mockReturnValue({ value: 'admin-session' });
  upstream.mockResolvedValue(Response.json({ error: { message: 'Duplicate' } }, { status: 409 }));
  expect((await createUser(createRequest())).status).toBe(409);
  expect(upstream).toHaveBeenCalledWith('/api/v1/admin-users', 'admin-session', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body,
  });
});

it('continues forwarding session revocation without a body', async () => {
  cookie.mockReturnValue({ value: 'admin-session' });
  upstream.mockResolvedValue(Response.json({ revokedSessionCount: 1 }));
  const params = Promise.resolve({ userId: 'sample-user' });
  await revokeSessions(createRequest(), { params });
  expect(upstream).toHaveBeenCalledWith(
    '/api/v1/admin-users/sample-user/sessions/revoke',
    'admin-session',
    { method: 'POST', headers: undefined, body: undefined },
  );
});

it('requires an administrative session with users.write to forward the profile patch', async () => {
  const context = { params: Promise.resolve({ userId: 'sample-user' }) };
  const body = JSON.stringify({ lastName: 'حمیدیان' });
  const patch = () =>
    editProfile(
      new Request('http://admin.local/api/admin-users/sample-user/profile', {
        method: 'PATCH',
        body,
      }),
      context,
    );
  expect((await patch()).status).toBe(401);
  cookie.mockReturnValue({ value: 'admin-session' });
  currentUser.mockResolvedValue(null);
  expect((await patch()).status).toBe(401);
  currentUser.mockResolvedValue({ roles: ['ADMIN'], permissions: ['users.read'] });
  expect((await patch()).status).toBe(403);
  currentUser.mockResolvedValue({ roles: ['USER'], permissions: ['users.write'] });
  expect((await patch()).status).toBe(403);
  expect(upstream).not.toHaveBeenCalled();
  currentUser.mockResolvedValue({ roles: ['ADMIN'], permissions: ['users.write'] });
  upstream.mockResolvedValue(Response.json({ lastName: 'حمیدیان' }));
  const response = await patch();
  expect(response.status).toBe(200);
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  expect(upstream).toHaveBeenCalledWith(
    '/api/v1/admin-users/sample-user/profile',
    'admin-session',
    {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body,
    },
  );
});
