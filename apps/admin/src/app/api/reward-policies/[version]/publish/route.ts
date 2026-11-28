import { getAdminCurrentUser } from '@/lib/auth/session';
import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';

export async function POST(request: Request, { params }: { params: Promise<{ version: string }> }) {
  const user = await getAdminCurrentUser();
  if (!user) return Response.json({ message: 'Authentication required.' }, { status: 401 });
  if (!user.permissions.includes('finance.read') || !user.permissions.includes('finance.write')) {
    return Response.json({ message: 'Required permission is missing.' }, { status: 403 });
  }
  const { version } = await params;
  if (!/^[1-9]\d{0,9}$/.test(version) || Number(version) > 2_147_483_647) {
    return Response.json({ message: 'Invalid policy version.' }, { status: 400 });
  }
  return forwardCatalogMutation(request, `/api/v1/reward-policies/${version}/publish`, 'POST');
}
