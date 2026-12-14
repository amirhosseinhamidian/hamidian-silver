import type { ProductStorefrontPreview } from '@hamidian/contracts';
import {
  normalizeAttributeAlias,
  resolveLegacyAttribute,
  type AttributeDefinition,
} from './catalog-attribute-model';
import type { ProductFormData } from './catalog-data';
import type { DraftSnapshot } from './product-form-draft';
import type { DraftProductImage } from './product-image-selection';
import type { PublicationPreview } from './product-publication';
import { ADMIN_IMAGE_TYPES } from '@/lib/security/media-upload';

type Product = ProductStorefrontPreview['product'];
type Variant = Product['variants'][number];

export async function readProductPreview<T>(url: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', signal });
  if (!response.ok)
    throw new Error(
      response.status === 409
        ? 'نسخهٔ پیش‌نویس تغییر کرده است. ابتدا نسخهٔ فرم را بازبینی کنید.'
        : 'این نسخهٔ پیش‌نمایش در دسترس نیست. نشست و دسترسی پنل را بررسی کنید.',
    );
  return response.json() as Promise<T>;
}

export function projectProductForm({
  id,
  snapshot,
  data,
  preview,
  definitions,
}: {
  id: string;
  snapshot: DraftSnapshot;
  data: ProductFormData;
  preview: PublicationPreview;
  definitions: readonly AttributeDefinition[];
}): Product {
  const { main, settings, attributes, variants: rows } = snapshot.payload;
  const { sizeMode, purchaseMode } = settings;
  const salePriceToman = preview.salePriceToman ?? null;
  const compareAtPriceToman = preview.compareAtPriceToman ?? null;
  const rowsById = new Map(rows.map((row) => [row.id, row]));
  const sizesById = new Map(data.sizes.map((size) => [size.id, size]));
  const activeSize = (id?: string) => {
    const size = id ? sizesById.get(id) : undefined;
    return size?.active && size.group.active && size.groupId === settings.sizeGroupId ? size : null;
  };
  const quantityById = new Map(
    preview.variants.map((row) => [
      row.id,
      row.active !== false &&
      row.inventoryMode === 'OWN' &&
      row.stockWarehouseId &&
      (sizeMode !== 'SIZED' || activeSize(row.sizeId))
        ? (row.stockQuantity ?? 0)
        : 0,
    ]),
  );
  const variants = preview.variants.flatMap((row): Variant[] => {
    if (row.active === false) return [];
    const size = activeSize(row.sizeId);
    const input = rowsById.get(row.id);
    const components = row.components ?? [];
    const availableQuantity =
      row.inventoryMode === 'COMPONENTS' &&
      purchaseMode === 'COMPOSITE' &&
      components.length > 0 &&
      components.length === input?.components.length &&
      (sizeMode !== 'SIZED' || size)
        ? Math.min(
            ...components.map(({ variantId, quantity }) =>
              Math.floor((quantityById.get(variantId) ?? 0) / quantity),
            ),
          )
        : (quantityById.get(row.id) ?? 0);

    return [
      {
        id: row.id,
        sku: '',
        name: input?.name.trim() || null,
        size,
        weightGrams: row.weightGrams ?? null,
        lengthMm: row.lengthMm ?? null,
        salePriceToman: row.salePriceToman ?? salePriceToman,
        compareAtPriceToman: row.compareAtPriceToman ?? compareAtPriceToman,
        inventoryMode: row.inventoryMode,
        isAvailable: availableQuantity > 0,
        availableQuantity,
        platingOptions: [],
      },
    ];
  });
  const availableQuantity = variants.reduce(
    (total, variant) =>
      purchaseMode === 'COMPOSITE'
        ? Math.max(total, variant.availableQuantity)
        : total + variant.availableQuantity,
    0,
  );
  const textAttributes = attributes.flatMap(({ key, value }, sortOrder) => {
    key = key.trim().replace(/\s+/gu, ' ');
    value = value.trim();
    return key && value ? [{ key, value, sortOrder }] : [];
  });
  const definitionsByCode = new Map(definitions.map((definition) => [definition.code, definition]));
  const typedAttributes = preview.typedAttributes.flatMap((entry) => {
    const definition = definitionsByCode.get(entry.code);
    if (!definition?.showOnProductPage) return [];
    const legacy = entry.legacyValue;
    let value = entry.value;
    if (legacy) {
      const mapping = definition.legacyMappings.find(
        ({ legacyValue }) =>
          normalizeAttributeAlias(legacyValue) === normalizeAttributeAlias(legacy),
      );
      value = mapping?.value;
    }
    return value
      ? [
          {
            code: entry.code,
            definitionVersion: definition.version,
            label: definition.label,
            kind: definition.kind,
            unit: definition.unit,
            options: definition.options,
            showOnProductPage: true,
            replacesTextKeys: textAttributes
              .filter(({ key }) => resolveLegacyAttribute(key, definitions)?.code === entry.code)
              .map(({ key }) => key),
            value,
          },
        ]
      : [];
  });
  const brand = data.brands.find(({ id }) => id === main.brandId);
  const country = data.countries.find(({ id }) => id === main.countryId);
  const plating = main.defaultPlatingType;
  return {
    id,
    name: preview.name || 'پیش‌نویس بدون نام',
    slug: preview.slug,
    salePriceToman,
    compareAtPriceToman,
    shortDescription: main.shortDescription.trim() || null,
    description: main.description.trim() || null,
    purchaseMode,
    sizeMode,
    defaultPlatingType:
      plating === 'GOLD' || plating === 'ROSE_GOLD' || plating === 'RHODIUM' ? plating : null,
    brand: brand
      ? { ...brand, description: null, slug: '', image: null, originCountry: null }
      : null,
    country: country ? { ...country, slug: '', isoCode: '' } : null,
    categories: data.categories
      .filter(({ id, active }) => active && settings.categoryIds.includes(id))
      .map(({ id, name, parentId, sortOrder }) => ({
        id,
        name,
        slug: '',
        parentId,
        sortOrder: sortOrder ?? 0,
        image: null,
        description: null,
      })),
    media: snapshot.images.map(({ altText }) => ({
      url: null,
      mimeType: 'image/jpeg',
      altText: altText?.trim() || null,
      width: null,
      height: null,
    })),
    primaryMedia: null,
    attributes: textAttributes,
    typedAttributes,
    variants,
    availableQuantity,
    isAvailable: availableQuantity > 0,
  };
}

export async function readFormPreviewImages(
  images: readonly DraftProductImage[],
  signal: AbortSignal,
  stagedUrls: readonly (string | undefined)[] = [],
) {
  const result = await Promise.all(
    images.map(async (image, index) => {
      let file: Blob | undefined;
      if (image.kind === 'local') file = image.file;
      else {
        const url = stagedUrls[index] ?? (image.kind === 'saved' ? image.url : undefined);
        if (!url) return null;
        try {
          const response = await fetch(url, { cache: 'no-store', signal });
          if (response.ok) file = await response.blob();
        } catch {
          if (signal.aborted) signal.throwIfAborted();
        }
      }
      return file && ADMIN_IMAGE_TYPES.some((type) => type === file.type) ? { index, file } : null;
    }),
  );
  return result.filter((item) => item !== null);
}
