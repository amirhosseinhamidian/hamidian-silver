import {
  catalogFacetRanges,
  readCatalogFacetFilters,
  type PublicCatalogFacets,
} from './catalog-filter-state';
import { maxCatalogFacetPage } from './catalog-pagination';
import type { components } from '@hamidian/contracts';

export const giftFinderPath = '/gift-finder';
export const giftFinderPageTitle = 'راهنمای انتخاب هدیه نقره';
export const giftAttributeCodes = {
  occasion: 'gift-occasion',
  recipient: 'intended-for',
  style: 'gift-style',
} as const;
export const maxGiftBudgetToman = catalogFacetRanges[0].ceiling;
const optionCode = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const recipientCode = /^(recipient:)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;
const categorySlug = /^[^\s\p{Cc}](?:[^\p{Cc}]*[^\s\p{Cc}])?$/u;
const requestFields = new Set([
  'budget',
  'minBudget',
  'page',
  'sort',
  'recipient',
  'occasion',
  'category',
  'categories',
  'style',
  'styles',
]);

export const maxGiftSelections = 16;
export type GiftFinderChoices = {
  recipient?: string | null;
  occasion?: string | null;
  categories?: string[];
  styles?: string[];
};
export type GiftFinderRequest = components['schemas']['GiftFinderRecommendationsQueryDto'];
export type ManagedGiftFinder = components['schemas']['PublicGiftFinderSettingsDto'];
export type GiftPreset = components['schemas']['PublicGiftPresetDto'];
export type GiftOption = {
  value: string;
  label: string;
  categoryId?: string;
  categoryIds?: string[];
  mediaUrl?: string;
  mediaMimeType?: string;
  watchCategory?: boolean;
};
export type GiftFinderOptions = Record<
  keyof typeof giftAttributeCodes | 'category',
  readonly GiftOption[]
>;
export type GiftFinderResults = components['schemas']['GiftFinderRecommendationsDto'];

export function readGiftBudget(value: string) {
  const { filters, invalidRange } = readCatalogFacetFilters({ maxPriceToman: value });
  return invalidRange ? null : (filters.maxPriceToman ?? null);
}

function validNumber(value: unknown, maximum: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= maximum;
}

function validCode(value: unknown, pattern: RegExp, maximum: number): value is string {
  return typeof value === 'string' && value.length <= maximum && pattern.test(value);
}

function validList(value: unknown, pattern: RegExp, maximum: number): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxGiftSelections &&
    new Set(value).size === value.length &&
    value.every((entry) => validCode(entry, pattern, maximum))
  );
}

export function parseGiftFinderRequest(input: unknown): GiftFinderRequest | null {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return null;
  if (Object.keys(input).some((field) => !requestFields.has(field))) return null;

  const {
    budget,
    minBudget,
    page = 1,
    sort,
    recipient,
    occasion,
    category,
    categories,
    style,
    styles,
  } = input as Record<string, unknown>;
  if (
    !validNumber(page, maxCatalogFacetPage) ||
    (budget !== undefined && !validNumber(budget, maxGiftBudgetToman)) ||
    (minBudget !== undefined && !validNumber(minBudget, budget ?? maxGiftBudgetToman)) ||
    (recipient !== undefined && !validCode(recipient, recipientCode, 74)) ||
    (occasion !== undefined && !validCode(occasion, optionCode, 64)) ||
    (sort !== undefined && sort !== 'relevance' && sort !== 'price-asc' && sort !== 'price-desc') ||
    (category !== undefined &&
      (categories !== undefined || !validCode(category, categorySlug, 180))) ||
    (style !== undefined && (styles !== undefined || !validCode(style, optionCode, 64))) ||
    (categories !== undefined && !validList(categories, categorySlug, 180)) ||
    (styles !== undefined && !validList(styles, optionCode, 64))
  )
    return null;

  return {
    page,
    minBudget,
    budget,
    sort,
    recipient,
    occasion,
    categories: category === undefined ? categories : [category],
    styles: style === undefined ? styles : [style],
  };
}

export function giftStyleOptions(options: GiftFinderOptions, categories: readonly string[] = []) {
  const active = options.category.filter(({ value }) => categories.includes(value));
  const ids = new Set(active.map(({ categoryId }) => categoryId).filter(Boolean));
  return options.style.filter(
    ({ categoryIds }) => !ids.size || !categoryIds?.length || categoryIds.some((id) => ids.has(id)),
  );
}

export function giftOccasionOptions(
  options: GiftFinderOptions['occasion'],
  priorities: ManagedGiftFinder['priorities'],
  recipient: string | null | undefined,
) {
  const weights = new Map<string, number>();
  for (const { occasion, priority, recipient: target } of priorities) {
    if (!target || target === recipient) {
      weights.set(occasion, Math.max(weights.get(occasion) ?? 0, priority));
    }
  }
  return [...options].sort((a, b) => (weights.get(b.value) ?? 0) - (weights.get(a.value) ?? 0));
}

export function giftFinderOptions(facets: PublicCatalogFacets): GiftFinderOptions {
  function options(code: string) {
    return (
      facets.attributes
        .find(
          (attribute) =>
            attribute.code === code &&
            (attribute.kind === 'SELECT' || attribute.kind === 'MULTI_SELECT'),
        )
        ?.options.filter(({ count }) => count > 0) ?? []
    );
  }
  return {
    occasion: options(giftAttributeCodes.occasion),
    recipient: options(giftAttributeCodes.recipient),
    style: options(giftAttributeCodes.style),
    category: facets.categories.filter(({ count }) => count > 0),
  };
}

export function giftCollectionSlug(value: unknown) {
  return typeof value === 'string' && value.length <= 64 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
    ? value
    : undefined;
}

const giftEntrySources = [
  'homepage',
  'desktop-menu',
  'mobile-menu',
  'catalog',
  'empty-search',
  'footer',
  'article',
  'quick-route',
] as const;
type GiftEntrySource = (typeof giftEntrySources)[number];

export function giftEntrySource(value: unknown): GiftEntrySource | 'direct' {
  return giftEntrySources.find((source) => source === value) ?? 'direct';
}

export function giftEntryHref(source: GiftEntrySource, preset?: string, collection?: string) {
  const search = new URLSearchParams({ gift_source: source });
  if (preset) search.set('preset', preset);
  if (collection) search.set('collection', collection);
  return `${giftFinderPath}?${search}`;
}

export function giftPresetSlug(value: unknown) {
  return typeof value === 'string' && value.length <= 48 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value)
    ? value
    : undefined;
}
