import { getPublicComplements } from '@/lib/catalog/public-catalog';

const headers = { 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex, nofollow' };

function slugs(value: unknown, limit: number): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= limit &&
    value.every(
      (slug) =>
        typeof slug === 'string' && slug.length > 0 && slug.length <= 220 && !slug.includes('\0'),
    )
  );
}

export async function POST(request: Request) {
  const input = (await request.json().catch(() => null)) as {
    sources?: unknown;
    excluded?: unknown;
  } | null;
  if (!input || !slugs(input.sources, 3) || !input.sources.length || !slugs(input.excluded, 100)) {
    return Response.json([], { status: 400, headers });
  }
  try {
    const data = await getPublicComplements(
      {
        sources: [...new Set(input.sources)],
        excluded: [...new Set(input.excluded)],
      },
      request.signal,
    );
    return Response.json(data, { headers });
  } catch {
    return Response.json([], { status: 502, headers });
  }
}
