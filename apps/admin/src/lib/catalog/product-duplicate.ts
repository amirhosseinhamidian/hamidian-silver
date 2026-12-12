import {
  attributeValueText,
  isGiftAttribute,
  productAttributeApplies,
  type AttributeDefinition,
  type ProductTypedAttribute,
} from './catalog-attribute-model';
import type { ProductFormData } from './catalog-data';
import type {
  AdminProduct,
  ProductPlatingType,
  ProductPurchaseMode,
  ProductSizeMode,
} from './catalog-model';
import {
  giftCodesForSave,
  giftValueCodes,
  productGiftFields,
  type ProductGiftOptions,
} from './product-gift-options';
import type { ProductPasteFields, ProductPasteVariant } from './product-paste-preview';

type DuplicateVariant = ProductPasteVariant & {
  active: boolean;
  components: readonly { variantId: string; quantity: string }[];
};

export type ProductDuplicate = Readonly<{
  sourceId: string;
  fields: ProductPasteFields;
  categoryIds: readonly string[];
  primaryCategoryId: string | null;
  sizeMode: ProductSizeMode;
  sizeGroupId: string;
  purchaseMode: ProductPurchaseMode;
  variants: DuplicateVariant[];
  attributes: { id: string; key: string; value: string }[];
  typedInputs: Record<string, { text: string }>;
  giftInputs: Record<string, readonly string[]>;
  platingTypes: readonly ProductPlatingType[];
  seoTitle: string | null;
  seoDescription: string | null;
  notices: readonly string[];
}>;

export function prepareProductDuplicate(
  source: AdminProduct,
  data: ProductFormData,
  savedAttributes: readonly ProductTypedAttribute[],
  definitions: readonly AttributeDefinition[],
  giftOptions: ProductGiftOptions | null,
): ProductDuplicate {
  const notices: string[] = [];
  const activeCategories = new Map(
    data.categories.filter(({ active }) => active).map((item) => [item.id, item]),
  );
  const categoryIds = source.categories
    .filter(({ id }) => activeCategories.has(id))
    .map(({ id }) => id);
  if (categoryIds.length !== source.categories.length)
    notices.push('دسته‌های غیرفعال مبدأ از انتخاب فرم کنار گذاشته شدند.');
  const availableReference = (
    value: AdminProduct['brand'],
    options: ProductFormData['brands'],
    label: string,
  ) => {
    if (!value) return 'none';
    if (options.some(({ id }) => id === value.id)) return value.id;
    notices.push(`${label} «${value.name}» برای پیش‌نویس تازه در دسترس نیست.`);
    return 'none';
  };
  const single = source.variants.length === 1 ? source.variants[0] : undefined;
  const sale = single?.salePriceToman ?? source.salePriceToman;
  const compare = single?.compareAtPriceToman ?? source.compareAtPriceToman;
  if (single && (sale !== source.salePriceToman || compare !== source.compareAtPriceToman)) {
    notices.push('قیمت مؤثر تنوع تکی در فیلد قیمت پیش‌فرض قرار گرفت.');
  }
  const group = data.sizeGroups.find(({ id, active }) => active && id === source.sizeGroup?.id);
  const sizes = new Set(
    data.sizes.filter(({ active, groupId }) => active && groupId === group?.id).map(({ id }) => id),
  );
  const ids = new Map(
    source.variants.map(({ id }, index) => [id, `duplicate-variant-${index + 1}`]),
  );
  const ownIds = new Set(
    source.variants.filter(({ inventoryMode }) => inventoryMode === 'OWN').map(({ id }) => id),
  );
  const variants = source.variants.map((variant): DuplicateVariant => ({
    id: ids.get(variant.id)!,
    sku: '',
    name: variant.name ?? '',
    weightGrams: String(variant.weightGrams ?? ''),
    lengthMm: String(variant.lengthMm ?? ''),
    salePriceToman: single ? '' : String(variant.salePriceToman ?? ''),
    compareAtPriceToman: single ? '' : String(variant.compareAtPriceToman ?? ''),
    sizeId: variant.size && sizes.has(variant.size.id) ? variant.size.id : 'none',
    inventoryMode: variant.inventoryMode,
    active: variant.active,
    components: variant.components.flatMap(({ variantId, quantity }) => {
      const id = ids.get(variantId);
      return id &&
        ownIds.has(variantId) &&
        variant.id !== variantId &&
        Number.isSafeInteger(quantity) &&
        quantity > 0
        ? [{ variantId: id, quantity: String(quantity) }]
        : [];
    }),
  }));
  if (source.sizeMode === 'SIZED' && variants.some(({ sizeId }) => sizeId === 'none')) {
    notices.push('سایزهای غیرفعال یا نامعتبر مبدأ باید از گروه فعال دوباره انتخاب شوند.');
  }
  if (
    variants.some(
      (variant, index) =>
        variant.components.length !== source.variants[index]?.components.length ||
        (variant.inventoryMode === 'COMPONENTS' && !variant.components.length),
    )
  ) {
    notices.push('اجزای نامعتبر بسته کنار گذاشته شدند. ترکیب تنوع را پیش از ذخیره بازبینی کنید.');
  }
  const applicable = definitions.filter((definition) =>
    productAttributeApplies(definition, categoryIds, activeCategories),
  );
  const byCode = new Map(applicable.map((definition) => [definition.code, definition]));
  const gifts = new Map(
    productGiftFields(giftOptions, applicable, categoryIds, activeCategories).map((field) => [
      field.definition.code,
      field,
    ]),
  );
  const typedInputs: ProductDuplicate['typedInputs'] = {};
  const giftInputs: ProductDuplicate['giftInputs'] = {};
  for (const item of savedAttributes) {
    if (item.value == null) continue;
    const definition = byCode.get(item.definition.code);
    if (
      !definition ||
      definition.source !== 'MANUAL' ||
      definition.version !== item.definitionVersion
    ) {
      notices.push(
        `مقدار «${item.definition.label}» به‌دلیل دامنه یا نسخهٔ رجیستری به بازبینی نیاز دارد.`,
      );
      continue;
    }
    if (isGiftAttribute(definition.code)) {
      const field = gifts.get(definition.code);
      const values = giftValueCodes(item.value);
      const allowed = field ? giftCodesForSave(field, values, []) : [];
      if (allowed.length) giftInputs[definition.code] = allowed;
      if (allowed.length < values.length)
        notices.push(`گزینه‌های خارج از دسترس «${definition.label}» به پیش‌نویس نیامدند.`);
    } else {
      typedInputs[definition.code] = { text: attributeValueText(item.value) };
    }
  }
  return {
    sourceId: source.id,
    fields: {
      kind: source.kind ?? '',
      name: source.name,
      slug: '',
      shortDescription: source.shortDescription ?? '',
      description: source.description ?? '',
      salePriceToman: String(sale ?? ''),
      compareAtPriceToman: String(compare ?? ''),
      brandId: availableReference(source.brand, data.brands, 'برند'),
      countryId: availableReference(source.country, data.countries, 'کشور'),
      defaultPlatingType: source.defaultPlatingType ?? 'none',
    },
    categoryIds,
    primaryCategoryId: source.primaryCategoryId ?? null,
    sizeMode: source.sizeMode,
    sizeGroupId: group?.id ?? 'none',
    purchaseMode: source.purchaseMode,
    variants,
    attributes: source.attributes.map(({ key, value }, index) => ({
      id: `duplicate-text-${index + 1}`,
      key,
      value,
    })),
    typedInputs,
    giftInputs,
    platingTypes: source.platingTypes ?? [],
    seoTitle: source.seoTitle,
    seoDescription: source.seoDescription,
    notices,
  };
}
