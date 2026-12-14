import { ADMIN_IMAGE_TYPES, ADMIN_MEDIA_UPLOAD_LIMIT_BYTES } from '@/lib/security/media-upload';
import type { DraftImage } from './product-form-draft';

export { ADMIN_PRODUCT_IMAGE_LIMIT as PRODUCT_IMAGE_LIMIT } from '@/lib/security/media-upload';

export type LocalProductImage = Readonly<{
  id: string;
  kind: 'local';
  file: File;
  altText?: string;
}>;
export type DraftProductImage =
  | LocalProductImage
  | Readonly<{ id: string; kind: 'saved'; entry: DraftImage; url?: string; altText?: string }>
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
        'Prepared image was cancelled, expired, or already attached.':
          'مهلت تصویر موقت تمام شده یا تصویر لغو یا پیوست شده است.',
        'Prepared image was not found for this form.': 'تصویر موقت برای این فرم پیدا نشد.',
      };
      return translations[message] ?? message;
    }
  }
  return 'عملیات تصویر انجام نشد. دوباره تلاش کنید.';
}

export function supplierProductImagePath(draftId: string, index: number) {
  return `/api/supplier-imports/drafts/${encodeURIComponent(draftId)}/images/${index}/download`;
}
