import { forwardCatalogMutation } from '@/lib/catalog/catalog-bff';
import {
  forwardProductDraftRead,
  productFormDraftApi,
  productFormDraftUuid,
} from '@/lib/catalog/product-form-draft-server';

type Route = { params: Promise<{ draftId: string }> };
const invalid = () => Response.json({ message: 'شناسهٔ پیش‌نویس معتبر نیست.' }, { status: 400 });

export async function GET(_request: Request, { params }: Route) {
  const { draftId } = await params;
  return productFormDraftUuid.test(draftId) ? forwardProductDraftRead('/' + draftId) : invalid();
}

export async function PUT(request: Request, { params }: Route) {
  const { draftId } = await params;
  if (!productFormDraftUuid.test(draftId)) return invalid();
  const response = await forwardCatalogMutation(
    request,
    productFormDraftApi + '/' + draftId,
    'PUT',
    (body) =>
      new TextEncoder().encode(body).length > 96 * 1024
        ? Response.json({ message: 'حجم دادهٔ متنی پیش‌نویس بیش از حد مجاز است.' }, { status: 413 })
        : null,
  );
  response.headers.set('Cache-Control', 'private, no-store');
  return response;
}

export async function DELETE(request: Request, { params }: Route) {
  const { draftId } = await params;
  const version = new URL(request.url).searchParams.get('version') ?? '';
  if (!productFormDraftUuid.test(draftId) || !/^\d{1,10}$/u.test(version)) return invalid();
  return forwardCatalogMutation(
    request,
    productFormDraftApi + '/' + draftId + '?version=' + version,
    'DELETE',
  );
}
