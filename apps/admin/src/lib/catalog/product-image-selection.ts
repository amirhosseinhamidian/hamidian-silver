import { ADMIN_IMAGE_TYPES, ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';

export { ADMIN_PRODUCT_IMAGE_LIMIT as PRODUCT_IMAGE_LIMIT } from '@/lib/security/media-upload';

export type LocalProductImage = Readonly<{
  id: string;
  kind: 'local';
  file: File;
  altText?: string;
}>;
export type DraftProductImage =
  | LocalProductImage
  | Readonly<{
      id: string;
      kind: 'supplier';
      url: string;
      draftId: string;
      index: number;
      altText?: string;
    }>;

export function localProductImage(file: File): LocalProductImage {
  return { id: crypto.randomUUID(), kind: 'local', file };
}

export function moveProductImage<T extends { id: string }>(
  images: readonly T[],
  id: string,
  position: number,
): readonly T[] {
  const index = images.findIndex((image) => image.id === id);
  if (index < 0 || index === position || position < 0 || position >= images.length) return images;
  const next = [...images];
  const [image] = next.splice(index, 1);
  next.splice(position, 0, image!);
  return next;
}

export function selectProductImageFiles(files: readonly File[], slots: number) {
  const accepted: File[] = [];
  const rejected: { name: string; error: string }[] = [];
  for (const file of files) {
    let error = '';
    if (!ADMIN_IMAGE_TYPES.some((type) => type === file.type.toLowerCase())) {
      error = 'فرمت فایل باید JPEG، PNG، WebP یا AVIF باشد.';
    } else if (file.size === 0) {
      error = 'فایل خالی است.';
    } else if (file.size > ADMIN_MEDIA_UPLOAD_LIMIT_BYTES) {
      error = 'حجم فایل از ۱۰ مگابایت بیشتر است.';
    } else if (accepted.length >= slots) {
      error = 'ظرفیت گالری تکمیل است.';
    }
    if (error) rejected.push({ name: file.name, error });
    else accepted.push(file);
  }
  return { accepted, rejected };
}

export function productImageError(payload: unknown): string {
  if (typeof payload === 'object' && payload !== null) {
    const body = payload as { message?: unknown; error?: { message?: unknown } };
    const message = body.message ?? body.error?.message;
    if (typeof message === 'string') {
      const translations: Record<string, string> = {
        'Uploaded image MIME type does not match its contents.':
          'فرمت فایل با محتوای آن سازگار نیست.',
        'Only JPEG, PNG, WebP, and AVIF images are supported.': 'فرمت تصویر معتبر نیست.',
        'Product image was not found.': 'این تصویر دیگر به محصول متصل نیست. صفحه را تازه کنید.',
        'A product can have at most 12 images.': 'ظرفیت گالری تکمیل است.',
      };
      return translations[message] ?? message;
    }
  }
  return 'عملیات تصویر انجام نشد. دوباره تلاش کنید.';
}

export async function uploadCatalogImage(
  path: string,
  file: File,
  altText?: string,
): Promise<unknown> {
  const body = new FormData();
  body.set('file', file);
  if (altText) body.set('altText', altText);
  const response = await fetch(path, { method: 'POST', body });
  const result = await response.json().catch(() => null);
  if (!response.ok) throw new Error(productImageError(result));
  return result;
}

export function supplierProductImagePath(draftId: string, index: number) {
  return `/api/supplier-imports/drafts/${encodeURIComponent(draftId)}/images/${index}/download`;
}

export async function draftProductImageFile(image: DraftProductImage): Promise<File> {
  if (image.kind === 'local') return image.file;
  const response = await fetch(supplierProductImagePath(image.draftId, image.index));
  if (!response.ok) throw new Error(productImageError(await response.json().catch(() => null)));
  const blob = await response.blob();
  const types = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'image/avif': 'avif',
  };
  const extension = types[blob.type as keyof typeof types] ?? 'image';
  const file = new File([blob], `supplier-image-${image.index + 1}.${extension}`, {
    type: blob.type,
  });
  const invalid = selectProductImageFiles([file], 1).rejected[0];
  if (invalid) throw new Error(invalid.error);
  return file;
}
