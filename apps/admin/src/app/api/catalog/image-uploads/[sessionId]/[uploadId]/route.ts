import { forwardCatalogMutation, forwardCatalogUpload } from '@/lib/catalog/catalog-bff';

type RouteContext = Readonly<{ params: Promise<{ sessionId: string; uploadId: string }> }>;

async function uploadPath({ params }: RouteContext) {
  const { sessionId, uploadId } = await params;
  return `/api/v1/catalog/image-uploads/${encodeURIComponent(sessionId)}/${encodeURIComponent(uploadId)}`;
}

export async function POST(request: Request, context: RouteContext) {
  const path = await uploadPath(context);
  if (request.headers.get('content-type')?.toLowerCase().startsWith('application/json')) {
    return forwardCatalogMutation(request, `${path}/supplier`, 'POST');
  }
  const productId = new URL(request.url).searchParams.get('productId');
  const query = productId === null ? '' : `?productId=${encodeURIComponent(productId)}`;
  return forwardCatalogUpload(request, `${path}${query}`);
}

export async function DELETE(request: Request, context: RouteContext) {
  return forwardCatalogMutation(request, await uploadPath(context), 'DELETE');
}
