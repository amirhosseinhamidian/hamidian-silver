import type { components } from '@hamidian/contracts';

export type PublicationQuality = components['schemas']['ProductPublicationQualityDto'];
export type PublicationIssue = components['schemas']['PublicationIssueDto'];
export type PublicationPreview = components['schemas']['PreviewProductPublicationDto'];

const locations: Record<string, string> = {
  kind: 'product-kind',
  name: 'product-name',
  slug: 'product-slug',
  category: 'product-publication-categories',
  price: 'product-sale-price',
  media: 'product-publication-gallery',
  variants: 'product-publication-variants',
  attribute: 'product-publication-attributes',
  gift: 'product-publication-gift',
};

const variantLocations: Record<string, string> = {
  sku: '-sku',
  'variant-price': '-sale-price',
  size: '-size',
  weight: '-weight',
  length: '-length',
  stock: '-stock-quantity',
  recipe: '-inventory-mode',
};

function record(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readIssue(value: unknown): value is PublicationIssue {
  const item = record(value);
  return Boolean(
    item &&
    typeof item.code === 'string' &&
    typeof item.target === 'string' &&
    typeof item.message === 'string' &&
    (item.variantId === undefined || typeof item.variantId === 'string') &&
    (item.attributeCode === undefined || typeof item.attributeCode === 'string'),
  );
}

export function readPublicationQuality(value: unknown): PublicationQuality | null {
  const result = record(value);
  if (
    !result ||
    typeof result.completed !== 'number' ||
    typeof result.total !== 'number' ||
    typeof result.percent !== 'number' ||
    !Array.isArray(result.blockers) ||
    !result.blockers.every(readIssue) ||
    !Array.isArray(result.warnings) ||
    !result.warnings.every(readIssue)
  )
    return null;
  return {
    completed: result.completed,
    total: result.total,
    percent: result.percent,
    blockers: result.blockers,
    warnings: result.warnings,
  };
}

export function publicationError(value: unknown) {
  return readPublicationQuality(record(record(value)?.error)?.details);
}

export async function fetchPublicationQuality(
  path: string,
  preview?: PublicationPreview,
): Promise<PublicationQuality> {
  const response = preview
    ? await fetch(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(preview),
      })
    : await fetch(path, { cache: 'no-store' });
  const body: unknown = await response.json().catch(() => null);
  const quality = response.ok ? readPublicationQuality(body) : publicationError(body);
  if (quality) return quality;
  throw new Error('بررسی شرایط انتشار در دسترس نیست. دوباره تلاش کنید.');
}

export function publicationTarget(issue: PublicationIssue, existing: boolean) {
  if (issue.variantId) {
    return existing
      ? 'product-publication-variants'
      : `product-variant-${issue.variantId}${variantLocations[issue.target] ?? ''}`;
  }
  if (issue.target === 'attribute' && issue.attributeCode)
    return `product-typed-${issue.attributeCode}`;
  return locations[issue.target];
}
