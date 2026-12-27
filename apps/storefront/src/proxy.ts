import { NextResponse, type NextRequest } from 'next/server';

import { CAMPAIGN_PARAMETERS } from '@/lib/analytics/campaign-parameters';
import { createServerApiClient } from '@/lib/api/server-client';
import { readStoreMaintenance, storefrontUnavailable } from '@/lib/maintenance/store-maintenance';

const festivalPath = /^\/campaigns\/([a-z0-9]+(?:-[a-z0-9]+)*)$/;

export async function proxy(request: NextRequest) {
  const apiOrigin = process.env.HAMIDIAN_API_ORIGIN;
  if (!apiOrigin || !['GET', 'HEAD'].includes(request.method)) return NextResponse.next();
  const path = request.nextUrl.pathname;
  // Payment return and result remain readable during a storefront shutdown.
  if (path === '/payment/result') return NextResponse.next();

  try {
    const maintenance = await readStoreMaintenance(apiOrigin);
    if (maintenance?.mode === 'MAINTENANCE')
      return storefrontUnavailable(maintenance, request.method);
    if (path === '/checkout' && maintenance?.websiteOrdersPaused)
      return storefrontUnavailable(maintenance, request.method, 'ثبت سفارش موقتاً متوقف است');
  } catch {
    return storefrontUnavailable(null, request.method);
  }

  const match = festivalPath.exec(path);
  if (!match || match[1].length > 64) return NextResponse.next();
  try {
    const { data } = await createServerApiClient({ apiOrigin }).GET(
      '/api/v1/campaigns/public/landing-redirect/{slug}',
      {
        params: { path: { slug: match[1] } },
        cache: 'no-store',
        signal: AbortSignal.timeout(1_500),
      },
    );
    if (
      !data ||
      !festivalPath.test(data.destinationPath) ||
      data.destinationPath === request.nextUrl.pathname
    )
      return NextResponse.next();

    // Preserve public attribution across the move without copying arbitrary query parameters.
    const destination = new URL(data.destinationPath, request.url);
    for (const [key, value] of request.nextUrl.searchParams) {
      if (
        CAMPAIGN_PARAMETERS.has(key.toLowerCase()) ||
        (key === 'page' && /^[1-9]\d{0,3}$/.test(value) && Number(value) <= 1000)
      )
        destination.searchParams.append(key, value);
    }
    return NextResponse.redirect(destination, {
      status: 301,
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch {
    // A redirect lookup failure must not block an otherwise healthy landing.
    return NextResponse.next();
  }
}

export const config = { matcher: '/((?!api(?:/|$)|_next(?:/|$)|media(?:/|$)|.*\\.).*)' };
