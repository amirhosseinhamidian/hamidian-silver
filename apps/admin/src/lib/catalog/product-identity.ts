import type { components } from '@hamidian/contracts';

export type ProductIdentityRequest = components['schemas']['ProductIdentityCheckDto'];
export type ProductIdentityResult = components['schemas']['ProductIdentityCheckResultDto'];

export const INVALID_PRODUCT_SLUG = 'اسلاگ انگلیسی با حروف کوچک، رقم و خط تیره وارد کنید.';
export const PRODUCT_SLUG_CONFLICT = 'این اسلاگ برای محصول دیگری ثبت یا رزرو شده است.';
export const PRODUCT_SOURCE_CONFLICT =
  'این پیش‌نویس تأمین‌کننده قبلاً به محصول دیگری متصل شده است.';

export function isValidProductSlug(slug: string): boolean {
  return slug.length <= 220 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/u.test(slug);
}

export function productIdentityKey(input: ProductIdentityRequest) {
  return JSON.stringify(input);
}

export async function loadProductIdentity(
  input: ProductIdentityRequest,
): Promise<ProductIdentityResult | null> {
  const skus = input.skus ?? [];
  let combined: ProductIdentityResult | null = null;
  for (let offset = 0; offset < Math.max(skus.length, 1); offset += 100) {
    try {
      const response = await fetch('/api/catalog/products/identity-check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, skus: skus.slice(offset, offset + 100) }),
        signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) return null;
      const result = (await response.json()) as ProductIdentityResult | null;
      if (
        !result ||
        !Array.isArray(result.similarProducts) ||
        !Array.isArray(result.conflictingSkus) ||
        typeof result.slugConflict !== 'boolean' ||
        typeof result.supplierConflict !== 'boolean'
      )
        return null;
      combined = combined
        ? {
            similarProducts: result.similarProducts,
            conflictingSkus: [...new Set([...combined.conflictingSkus, ...result.conflictingSkus])],
            slugConflict: combined.slugConflict || result.slugConflict,
            supplierConflict: combined.supplierConflict || result.supplierConflict,
          }
        : result;
    } catch {
      return null;
    }
  }
  return combined;
}
