import {
  forwardPrivateCatalogRead,
  privateCatalogHeaders,
  productFormDraftUuid,
} from '@/lib/catalog/product-form-draft-server';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ productId: string }> },
) {
  const { productId } = await params;
  if (!productFormDraftUuid.test(productId))
    return new Response(null, { status: 404, headers: privateCatalogHeaders });
  return forwardPrivateCatalogRead(`/api/v1/catalog/products/${productId}/storefront-preview`);
}
