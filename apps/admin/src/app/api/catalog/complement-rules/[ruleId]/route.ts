import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';

export async function PUT(request: Request, { params }: { params: Promise<{ ruleId: string }> }) {
  const { ruleId } = await params;
  return forwardCatalogMutation(
    request,
    `/api/v1/catalog/complement-rules/${encodeURIComponent(ruleId)}`,
    'PUT',
  );
}
