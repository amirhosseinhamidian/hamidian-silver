import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';

export async function PATCH(
  request: Request,
  { params }: Readonly<{ params: Promise<{ templateId: string }> }>,
) {
  const { templateId } = await params;
  return forwardCatalogMutation(
    request,
    `/api/v1/catalog/product-form-templates/${encodeURIComponent(templateId)}`,
    'PATCH',
  );
}
