import { cookies } from 'next/headers';
import { getAdminCurrentUser } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { isCampaignId } from '@/lib/campaigns/campaign-model';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';

const headers = { 'Cache-Control': 'private, no-store' };

export async function GET(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCampaignId(id))
    return Response.json({ message: 'Invalid campaign ID.' }, { status: 400, headers });
  try {
    const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
    const user = token ? await getAdminCurrentUser() : null;
    if (!token || !user)
      return Response.json({ message: 'Authentication required.' }, { status: 401, headers });
    if (!user.permissions.includes('settings.read') || !user.permissions.includes('orders.read'))
      return Response.json(
        { message: 'Required permission is missing.' },
        { status: 403, headers },
      );
    const query = new URL(request.url).searchParams;
    const result = await requestAdminCatalog(
      `/api/v1/campaigns/${id}/operations/health?${query}`,
      token,
      { signal: request.signal },
    );
    return Response.json(await readJsonResponse(result), { headers, status: result.status });
  } catch {
    return Response.json({ message: 'Campaign health is unavailable.' }, { status: 502, headers });
  }
}
