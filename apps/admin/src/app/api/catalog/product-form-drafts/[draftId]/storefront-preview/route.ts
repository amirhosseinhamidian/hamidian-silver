import {
  forwardProductDraftRead,
  privateCatalogHeaders,
  productFormDraftUuid,
} from '@/lib/catalog/product-form-draft-server';

export async function GET(request: Request, { params }: { params: Promise<{ draftId: string }> }) {
  const { draftId } = await params;
  if (!productFormDraftUuid.test(draftId))
    return new Response(null, { status: 404, headers: privateCatalogHeaders });
  const query = new URL(request.url).searchParams;
  return forwardProductDraftRead(`/${draftId}/storefront-preview?${query}`);
}
