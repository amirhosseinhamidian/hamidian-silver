import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';
import { validateProductImageCount } from '@/lib/security/media-upload';

type RouteContext = Readonly<{ params: Promise<{ productId: string }> }>;

export async function POST(request: Request, { params }: RouteContext) {
  const { productId } = await params;
  return forwardCatalogMutation(
    request,
    `/api/v1/catalog/products/${encodeURIComponent(productId)}/media-uploads`,
    'POST',
    (body) => validateProductImageCount(body, 'images'),
  );
}
