import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';
import { validateProductImageCount } from '@/lib/security/media-upload';

export async function POST(request: Request) {
  return forwardCatalogMutation(
    request,
    '/api/v1/catalog/products',
    'POST',
    validateProductImageCount,
  );
}
