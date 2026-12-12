import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';

export async function POST(
  request: Request,
  { params }: Readonly<{ params: Promise<{ productId: string }> }>,
) {
  const { productId } = await params;
  return forwardCatalogMutation(
    request,
    `/api/v1/catalog/products/${encodeURIComponent(productId)}/duplicates`,
    'POST',
  );
}
