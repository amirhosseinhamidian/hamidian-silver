import { createServerApiClient } from '@/lib/api/server-client';
import { parseGiftFinderRequest } from '@/lib/catalog/gift-finder';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export async function POST(request: Request): Promise<Response> {
  if (!request.headers.get('content-type')?.startsWith('application/json')) {
    return Response.json(null, { status: 415, headers });
  }
  const input = parseGiftFinderRequest(await request.json().catch(() => null));
  if (!input) return Response.json(null, { status: 400, headers });
  try {
    const apiOrigin = process.env.HAMIDIAN_API_ORIGIN;
    if (!apiOrigin) throw new Error('Gift finder API origin is required.');
    const { response, data } = await createServerApiClient({ apiOrigin }).POST(
      '/api/v1/site-settings/public/gift-finder/recommendations',
      { body: input, cache: 'no-store', signal: request.signal },
    );
    if (response.ok && data) return Response.json(data, { headers });
    return Response.json(null, {
      status: [400, 404, 429].includes(response.status) ? response.status : 502,
      headers,
    });
  } catch {
    return Response.json(null, { status: 502, headers });
  }
}
