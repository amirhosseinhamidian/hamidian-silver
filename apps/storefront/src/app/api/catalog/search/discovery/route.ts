import { getPublicCatalogSearchDiscovery } from '@/lib/catalog/public-catalog';

export const revalidate = 300;

export async function GET(): Promise<Response> {
  const headers = { 'X-Robots-Tag': 'noindex, nofollow' };
  try {
    const discovery = await getPublicCatalogSearchDiscovery();
    return Response.json(discovery, {
      headers: { ...headers, 'Cache-Control': 'public, max-age=60, s-maxage=300' },
    });
  } catch {
    return Response.json(
      { message: 'دریافت جست‌وجوهای پیشنهادی انجام نشد.' },
      { status: 502, headers: { ...headers, 'Cache-Control': 'no-store' } },
    );
  }
}
