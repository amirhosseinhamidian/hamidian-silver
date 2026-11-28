import { cookies } from 'next/headers';
import { createHmac, randomBytes } from 'node:crypto';
import { isIP } from 'node:net';
import { normalizeApiOrigin } from '@/lib/api/server-client';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import {
  referralCodePattern,
  referralError,
  referralErrorCode,
  referralErrorMessage,
  type ReferralLinkResult,
} from './presentation';

const deviceCookie = '__Host-hamidian-referral-device';
const linkCookie = '__Host-hamidian-referral-link';
const riskHeader = 'x-referral-risk-context';
const noStore = { 'Cache-Control': 'private, no-store' };
const privateCookie = { secure: true, httpOnly: true, sameSite: 'lax', path: '/' } as const;
const rejectedLinkCodes = new Set([
  'REFERRAL_INVALID_CODE',
  'REFERRAL_SELF',
  'REFERRAL_ALREADY_CLAIMED',
  'REFERRAL_FIRST_PURCHASE_EXISTS',
  'REFERRAL_ACCOUNT_INELIGIBLE',
  'REFERRAL_REFERRER_PURCHASE_REQUIRED',
]);

export async function getReferralCheckoutAvailability(): Promise<boolean> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const origin = process.env.HAMIDIAN_API_ORIGIN;
  if (!token || !origin) return false;
  try {
    const response = await fetch(`${normalizeApiOrigin(origin)}/api/v1/referrals/checkout`, {
      headers: { Authorization: `Bearer ${token}` },
      cache: 'no-store',
      signal: AbortSignal.timeout(2_500),
    });
    if (!response.ok) return false;
    return ((await response.json()) as { available?: boolean }).available === true;
  } catch {
    return false;
  }
}

function sealRiskContext(request: Request, secret: string, device: string, token: string) {
  const hash = (value: string) => createHmac('sha256', secret).update(value).digest('hex');
  const deviceHash = hash(`referral-device:${device}`);
  const suppliedIp =
    process.env.REFERRAL_RISK_TRUST_PROXY_IP === 'true'
      ? (request.headers.get('x-real-ip')?.trim().toLowerCase() ?? '')
      : '';
  const ip = suppliedIp.replace(/^::ffff:(?=\d+\.)/, '');
  const networkHash = isIP(ip) ? hash(`referral-network:${ip}`) : '-';
  const payload = `${Date.now()}.${deviceHash}.${networkHash}`;
  return `${payload}.${hash(`referral-context:${payload}.${token}`)}`;
}

type CookieJar = Awaited<ReturnType<typeof cookies>>;
type ReferralAction = 'overview' | 'code' | 'claim';

async function requestReferral(
  request: Request,
  jar: CookieJar,
  origin: string,
  token: string,
  action: ReferralAction,
  body?: string,
  signal = request.signal,
) {
  const page = new URL(request.url).searchParams.get('page') ?? '1';
  const path = action === 'overview' ? `?page=${encodeURIComponent(page)}` : `/${action}`;
  const secret = process.env.REFERRAL_RISK_CONTEXT_SECRET;
  const previousDevice = jar.get(deviceCookie)?.value ?? '';
  const validDevice = /^[a-f0-9]{32}$/.test(previousDevice);
  const device =
    action !== 'overview' && secret && secret.length >= 32
      ? validDevice
        ? previousDevice
        : randomBytes(16).toString('hex')
      : null;
  const upstream = await fetch(`${normalizeApiOrigin(origin)}/api/v1/referrals${path}`, {
    method: action === 'overview' ? 'GET' : 'POST',
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json',
      ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(device && secret
        ? { [riskHeader]: sealRiskContext(request, secret, device, token) }
        : {}),
    },
    body,
    signal,
  });
  if (upstream.ok && device && !validDevice) {
    jar.set(deviceCookie, device, { ...privateCookie, maxAge: 90 * 24 * 60 * 60 });
  }
  return upstream;
}

function clearReferralLink(jar: CookieJar) {
  jar.set(linkCookie, '', { ...privateCookie, maxAge: 0 });
}

async function claimStoredLink(
  request: Request,
  jar: CookieJar,
  origin: string,
  code: string,
  token: string | undefined,
): Promise<ReferralLinkResult> {
  if (!token) return { status: 'pending' };
  try {
    const upstream = await requestReferral(
      request,
      jar,
      origin,
      token,
      'claim',
      JSON.stringify({ code }),
      AbortSignal.any([request.signal, AbortSignal.timeout(2_500)]),
    );
    if (upstream.ok) {
      const attribution = (await upstream.json()) as { id?: string };
      if (!attribution?.id) throw new Error('Missing referral attribution');
      clearReferralLink(jar);
      return { status: 'registered' };
    }
    if (upstream.status === 401) return { status: 'pending' };
    if (upstream.status === 429)
      return { status: 'pending', message: await referralError(upstream) };
    const errorCode = await referralErrorCode(upstream);
    return {
      status: errorCode && rejectedLinkCodes.has(errorCode) ? 'invalid' : 'pending',
      message: referralErrorMessage(errorCode),
    };
  } catch {
    return { status: 'pending', message: referralErrorMessage() };
  }
}

export async function claimReferralLinkAfterLogin(request: Request, token: string) {
  const jar = await cookies();
  const code = jar.get(linkCookie)?.value;
  const origin = process.env.HAMIDIAN_API_ORIGIN;
  if (origin && code && referralCodePattern.test(code)) {
    await claimStoredLink(request, jar, origin, code, token);
  }
}

export async function handleReferralLink(request: Request) {
  const respond = (result: ReferralLinkResult, status = 200) =>
    Response.json(result, { status, headers: noStore });
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return respond({ status: 'unavailable' }, 415);
  }
  const body: unknown = await request.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return respond({ status: 'unavailable' }, 400);
  }
  const suppliedCode = 'code' in body ? body.code : undefined;
  const jar = await cookies();
  const stored = jar.get(linkCookie)?.value;
  const existing = stored && referralCodePattern.test(stored) ? stored : undefined;
  const origin = process.env.HAMIDIAN_API_ORIGIN;
  if (!origin) return respond({ status: existing ? 'pending' : 'unavailable' });
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  let code = existing;

  if (suppliedCode !== undefined && suppliedCode !== existing) {
    const invalid = () =>
      respond({ status: 'invalid', message: referralErrorMessage('REFERRAL_INVALID_CODE') });
    if (typeof suppliedCode !== 'string' || !referralCodePattern.test(suppliedCode)) {
      if (!existing) return invalid();
    } else {
      try {
        const upstream = await fetch(
          `${normalizeApiOrigin(origin)}/api/v1/referrals/link/validate`,
          {
            method: 'POST',
            cache: 'no-store',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ code: suppliedCode }),
            signal: AbortSignal.any([request.signal, AbortSignal.timeout(2_500)]),
          },
        );
        if (!upstream.ok) throw new Error('Referral link validation unavailable');
        const validity = (await upstream.json()) as { valid?: boolean };
        if (typeof validity.valid !== 'boolean')
          throw new Error('Invalid link validation response');
        if (validity.valid) {
          code = suppliedCode;
          jar.set(linkCookie, code, privateCookie);
        } else if (!existing) {
          return invalid();
        }
      } catch {
        if (!existing) return respond({ status: 'unavailable', message: referralErrorMessage() });
      }
    }
  }

  return respond(
    code ? await claimStoredLink(request, jar, origin, code, token) : { status: 'none' },
  );
}

export async function forwardReferral(request: Request, action: ReferralAction) {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE_NAME)?.value;
  if (!token) return Response.json(null, { status: 401, headers: noStore });
  const origin = process.env.HAMIDIAN_API_ORIGIN;
  if (!origin) return Response.json(null, { status: 503, headers: noStore });
  if (
    action !== 'overview' &&
    !request.headers.get('content-type')?.startsWith('application/json')
  ) {
    return Response.json(null, { status: 415, headers: noStore });
  }
  try {
    const upstream = await requestReferral(
      request,
      jar,
      origin,
      token,
      action,
      action === 'claim' ? await request.text() : undefined,
    );
    const result = await upstream.arrayBuffer();
    if (upstream.ok && action === 'claim' && jar.has(linkCookie)) clearReferralLink(jar);
    return new Response(result, {
      status: upstream.status,
      headers: {
        ...noStore,
        'Content-Type': upstream.headers.get('content-type') ?? 'application/json',
      },
    });
  } catch {
    return Response.json(null, { status: 502, headers: noStore });
  }
}
