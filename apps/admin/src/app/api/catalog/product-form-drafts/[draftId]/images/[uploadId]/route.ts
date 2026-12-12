import {
  forwardProductDraftRead,
  productFormDraftUuid,
} from '@/lib/catalog/product-form-draft-server';

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ draftId: string; uploadId: string }> },
) {
  const { draftId, uploadId } = await params;
  if (!productFormDraftUuid.test(draftId) || !productFormDraftUuid.test(uploadId))
    return new Response(null, { status: 404 });
  return forwardProductDraftRead(`/${draftId}/images/${uploadId}`, true);
}
