import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { claimReferralLinkAfterLogin, handleReferralLink } from './bff';

const { cookies } = vi.hoisted(() => ({ cookies: vi.fn() }));
vi.mock('next/headers', () => ({ cookies }));

const invite = 'ABCDEFGHIJKLMNOPQRSTUVWX';
const linkCookie = '__Host-hamidian-referral-link';
const values = new Map<string, string>();
const setCookie = vi.fn((name: string, value: string, options: { maxAge?: number }) => {
  if (options.maxAge === 0) values.delete(name);
  else values.set(name, value);
});
const upstream = vi.fn<typeof fetch>();

beforeEach(() => {
  values.clear();
  setCookie.mockClear();
  upstream.mockReset();
  cookies.mockResolvedValue({
    get: (name: string) => (values.has(name) ? { value: values.get(name) } : undefined),
    set: setCookie,
  });
  vi.stubEnv('HAMIDIAN_API_ORIGIN', 'https://api.example.test');
  vi.stubEnv('REFERRAL_RISK_CONTEXT_SECRET', '');
  vi.stubGlobal('fetch', upstream);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function linkRequest(body: { code?: string } = {}) {
  return new Request('https://store.example.test/api/referrals/link', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

it.each([invite, 'AB7X9K2M'])(
  'keeps invite %s in the session until login confirms it',
  async (code) => {
    upstream.mockResolvedValueOnce(Response.json({ valid: true }));
    const captured = await handleReferralLink(linkRequest({ code }));
    await expect(captured.json()).resolves.toEqual({ status: 'pending' });
    expect(setCookie).toHaveBeenCalledWith(linkCookie, code, {
      httpOnly: true,
      secure: true,
      sameSite: 'lax',
      path: '/',
    });
    expect(upstream).toHaveBeenCalledTimes(1);
    expect(upstream).toHaveBeenCalledWith(
      'https://api.example.test/api/v1/referrals/link/validate',
      expect.objectContaining({ body: JSON.stringify({ code }) }),
    );

    upstream.mockResolvedValueOnce(Response.json({ id: 'existing-or-new' }));
    await claimReferralLinkAfterLogin(linkRequest(), 'fresh-token');
    expect(upstream).toHaveBeenLastCalledWith(
      'https://api.example.test/api/v1/referrals/claim',
      expect.objectContaining({
        body: JSON.stringify({ code }),
        headers: expect.objectContaining({ Authorization: 'Bearer fresh-token' }),
      }),
    );
    expect(setCookie).toHaveBeenLastCalledWith(
      linkCookie,
      '',
      expect.objectContaining({ maxAge: 0 }),
    );
    expect(values.has(linkCookie)).toBe(false);
  },
);

it('does not store an unknown or malformed invite', async () => {
  upstream.mockResolvedValueOnce(Response.json({ valid: false }));
  const unknown = await handleReferralLink(linkRequest({ code: invite }));
  const malformed = await handleReferralLink(linkRequest({ code: 'bad' }));
  await expect(unknown.json()).resolves.toMatchObject({ status: 'invalid' });
  await expect(malformed.json()).resolves.toMatchObject({ status: 'invalid' });
  expect(upstream).toHaveBeenCalledTimes(1);
  expect(setCookie).not.toHaveBeenCalled();
});

it('preserves the invite on a temporary failure and restores the manual path after self-referral', async () => {
  values.set(linkCookie, invite);
  values.set(SESSION_COOKIE_NAME, 'customer-token');
  upstream
    .mockRejectedValueOnce(new Error('offline'))
    .mockResolvedValueOnce(Response.json({ error: { code: 'REFERRAL_SELF' } }, { status: 409 }));
  const unavailable = await handleReferralLink(linkRequest());
  await expect(unavailable.json()).resolves.toMatchObject({ status: 'pending' });
  const rejected = await handleReferralLink(linkRequest());
  await expect(rejected.json()).resolves.toMatchObject({ status: 'invalid' });
  expect(values.get(linkCookie)).toBe(invite);
  expect(setCookie).not.toHaveBeenCalled();
});
