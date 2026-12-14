import { toAsciiDigits } from '@/lib/presentation/formatters';

export type ProductStatus = 'DRAFT' | 'ACTIVE' | 'ARCHIVED';
export type ProductKind = 'JEWELRY' | 'ACCESSORY' | 'OTHER' | 'WATCH';
export type ProductSizeMode = 'NONE' | 'FREE_SIZE' | 'SIZED';
export type ProductPlatingType = 'GOLD' | 'ROSE_GOLD' | 'RHODIUM';
export type ProductPurchaseMode = 'SIMPLE' | 'COMPOSITE';
export type VariantInventoryMode = 'OWN' | 'COMPONENTS';

export type CatalogLookup = Readonly<{
  id: string;
  name: string;
}>;

export type AdminCategoryImage = Readonly<{
  id: string;
  url: string;
  altText: string | null;
  mimeType: string;
}>;

export type AdminCategory = Readonly<{
  id: string;
  name: string;
  slug: string;
  description: string | null;
  sortOrder: number;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  parent: CatalogLookup | null;
  parentId: string | null;
  image: AdminCategoryImage | null;
  featuredImage: AdminCategoryImage | null;
  heroMobileImage: AdminCategoryImage | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoCanonicalPath: string | null;
  seoNoIndex: boolean;
  seoOgMediaId: string | null;
  seoOgMedia: AdminCategoryImage | null;
  childCount: number;
  productCount: number;
  activeProductCount?: number;
  activeSubtreeProductCount?: number;
}>;

export type AdminBrand = Readonly<{
  id: string;
  name: string;
  slug: string;
  description: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  image: AdminCategoryImage | null;
  heroImage: AdminCategoryImage | null;
  heroMobileImage: AdminCategoryImage | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoCanonicalPath: string | null;
  seoNoIndex: boolean;
  seoOgMediaId: string | null;
  seoOgMedia: AdminCategoryImage | null;
  productCount: number;
}>;

export type AdminCountry = Readonly<{
  id: string;
  name: string;
  slug: string;
  isoCode: string;
  description: string | null;
  active: boolean;
  createdAt: string;
  updatedAt: string;
  image: AdminCategoryImage | null;
  productCount: number;
}>;

export type CatalogSizeGroup = Readonly<{
  id: string;
  code: string;
  name: string;
  selectionLabel: string;
  cartLabel: string;
  sortOrder: number;
  active: boolean;
}>;

export type CatalogSize = Readonly<{
  id: string;
  groupId: string;
  code: string;
  label: string;
  sortOrder: number;
  active: boolean;
  group: CatalogSizeGroup;
}>;

export type VariantSize = Readonly<{
  id: string;
  label: string;
  group: CatalogSizeGroup;
}>;

export type AdminProductVariant = Readonly<{
  id: string;
  updatedAt?: string;
  sku: string;
  name: string | null;
  weightGrams: number | null;
  lengthMm?: number | null;
  salePriceToman: number | null;
  compareAtPriceToman: number | null;
  active: boolean;
  inventoryMode: VariantInventoryMode;
  components: readonly Readonly<{
    variantId: string;
    sku: string;
    name: string | null;
    quantity: number;
  }>[];
  size: VariantSize | null;
  platingTypes?: readonly ProductPlatingType[];
}>;

export type AdminProductMedia = Readonly<{
  id: string;
  url: string | null;
  altText: string | null;
  isPrimary: boolean;
  sortOrder: number;
  mimeType: string;
  originalName: string | null;
  sizeBytes: number;
  width: number | null;
  height: number | null;
}>;

export type AdminProductAttribute = Readonly<{
  id: string;
  key: string;
  value: string;
  sortOrder: number;
}>;

export type AdminProduct = Readonly<{
  id: string;
  name: string;
  slug: string;
  shortDescription: string | null;
  description: string | null;
  status: ProductStatus;
  kind?: ProductKind | null;
  purchaseMode: ProductPurchaseMode;
  sizeMode: ProductSizeMode;
  defaultPlatingType?: ProductPlatingType | null;
  platingTypes?: readonly ProductPlatingType[];
  sizeGroup: CatalogSizeGroup | null;
  salePriceToman: number | null;
  compareAtPriceToman: number | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoCanonicalPath: string | null;
  seoNoIndex: boolean;
  seoOgMediaId: string | null;
  seoOgMedia: AdminCategoryImage | null;
  createdAt: string;
  updatedAt: string;
  brand: CatalogLookup | null;
  country: CatalogLookup | null;
  categories: readonly CatalogLookup[];
  primaryCategoryId?: string | null;
  variants: readonly AdminProductVariant[];
  media: readonly AdminProductMedia[];
  attributes: readonly AdminProductAttribute[];
  mediaCount: number;
}>;

export type CatalogFilters = Readonly<{
  q: string;
  status: ProductStatus | '';
  brandId: string;
  categoryId: string;
  page: number;
  limit: number;
}>;

export type ProductListResult = Readonly<{
  items: readonly AdminProduct[];
  total: number;
  page: number;
  limit: number;
}>;

const STATUSES = new Set<ProductStatus>(['DRAFT', 'ACTIVE', 'ARCHIVED']);
const SIZE_MODES = new Set<ProductSizeMode>(['NONE', 'FREE_SIZE', 'SIZED']);
const PURCHASE_MODES = new Set<ProductPurchaseMode>(['SIMPLE', 'COMPOSITE']);

function record(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null;
}

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function number(value: unknown): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  if (typeof value === 'string' && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function lookup(value: unknown, labelKey: 'name' | 'label' = 'name'): CatalogLookup | null {
  const item = record(value);
  const id = text(item?.id);
  const name = text(item?.[labelKey]);
  return id && name ? { id, name } : null;
}

function parseVariant(value: unknown): AdminProductVariant | null {
  const item = record(value);
  const id = text(item?.id);
  const sku = text(item?.sku);
  if (!id || !sku) return null;

  const size = record(item?.size);
  const sizeId = text(size?.id);
  const sizeLabel = text(size?.label);
  const sizeGroup = parseSizeGroup(size?.group);
  const platingTypes = (Array.isArray(item?.platingOptions) ? item.platingOptions : [])
    .map((option) => text(record(record(option)?.platingRate)?.type))
    .filter(
      (type): type is ProductPlatingType =>
        type === 'GOLD' || type === 'ROSE_GOLD' || type === 'RHODIUM',
    );
  const inventoryMode =
    item?.inventoryMode === 'COMPONENTS' ? 'COMPONENTS' : ('OWN' as VariantInventoryMode);
  const components = (Array.isArray(item?.bundleComponents) ? item.bundleComponents : [])
    .map((relation) => {
      const component = record(relation);
      const componentVariant = record(component?.componentVariant);
      const variantId = text(componentVariant?.id);
      const componentSku = text(componentVariant?.sku);
      const quantity = number(component?.quantity);
      if (!variantId || !componentSku || quantity === null || quantity < 1) return null;
      return {
        variantId,
        sku: componentSku,
        name: text(componentVariant?.name),
        quantity,
      };
    })
    .filter((component): component is NonNullable<typeof component> => component !== null);
  return {
    id,
    updatedAt: text(item?.updatedAt) ?? undefined,
    sku,
    name: text(item?.name),
    weightGrams: number(item?.weightGrams),
    lengthMm: number(item?.lengthMm),
    salePriceToman: number(item?.salePriceToman),
    compareAtPriceToman: number(item?.compareAtPriceToman),
    active: item?.isActive !== false,
    inventoryMode,
    components,
    size:
      sizeId && sizeLabel && sizeGroup ? { id: sizeId, label: sizeLabel, group: sizeGroup } : null,
    platingTypes,
  };
}

function parseSizeGroup(value: unknown): CatalogSizeGroup | null {
  const item = record(value);
  const id = text(item?.id);
  const code = text(item?.code);
  const name = text(item?.name);
  const selectionLabel = text(item?.selectionLabel);
  const cartLabel = text(item?.cartLabel);
  if (!id || !code || !name || !selectionLabel || !cartLabel) return null;
  return {
    id,
    code,
    name,
    selectionLabel,
    cartLabel,
    sortOrder: number(item?.sortOrder) ?? 0,
    active: item?.isActive !== false,
  };
}

export function parseProductMedia(value: unknown): AdminProductMedia | null {
  const item = record(value);
  const media = record(item?.media);
  const id = text(item?.mediaId) ?? text(item?.id) ?? text(media?.id);
  const mimeType = text(item?.mimeType) ?? text(media?.mimeType);
  const sizeBytes = number(item?.sizeBytes) ?? number(media?.sizeBytes);
  if (!id || !mimeType || sizeBytes === null) return null;

  return {
    id,
    url: text(item?.url),
    altText: text(item?.altText) ?? text(media?.altText),
    isPrimary: item?.isPrimary === true,
    sortOrder: number(item?.sortOrder) ?? 0,
    mimeType,
    originalName: text(item?.originalName) ?? text(media?.originalName),
    sizeBytes,
    width: number(item?.width) ?? number(media?.width),
    height: number(item?.height) ?? number(media?.height),
  };
}

function parseProductAttribute(value: unknown): AdminProductAttribute | null {
  const item = record(value);
  const id = text(item?.id);
  const key = text(item?.key);
  const attributeValue = text(item?.value);
  const sortOrder = number(item?.sortOrder);
  if (!id || !key || !attributeValue || sortOrder === null) return null;

  return { id, key, value: attributeValue, sortOrder };
}

function parseReferenceImage(value: unknown): AdminCategoryImage | null {
  const item = record(value);
  const id = text(item?.id);
  const url = text(item?.url);
  const mimeType = text(item?.mimeType);
  return id && url && mimeType ? { id, url, mimeType, altText: text(item?.altText) } : null;
}

export function parseAdminProduct(value: unknown): AdminProduct | null {
  const item = record(value);
  const id = text(item?.id);
  const name = text(item?.name);
  const slug = text(item?.slug);
  const status = text(item?.status) as ProductStatus | null;
  const kind = item?.kind;
  const sizeMode = text(item?.sizeMode) as ProductSizeMode | null;
  const purchaseMode = (text(item?.purchaseMode) ?? 'SIMPLE') as ProductPurchaseMode;
  const createdAt = text(item?.createdAt);
  const updatedAt = text(item?.updatedAt);
  if (
    !id ||
    !name ||
    !slug ||
    !status ||
    !STATUSES.has(status) ||
    !sizeMode ||
    !SIZE_MODES.has(sizeMode) ||
    !PURCHASE_MODES.has(purchaseMode) ||
    !createdAt ||
    !updatedAt
  ) {
    return null;
  }

  const categoryRelations = Array.isArray(item?.categories) ? item.categories : [];
  const categories = categoryRelations
    .map((relation) => lookup(record(relation)?.category ?? relation))
    .filter((category): category is CatalogLookup => category !== null);
  const variants = (Array.isArray(item?.variants) ? item.variants : [])
    .map(parseVariant)
    .filter((variant): variant is AdminProductVariant => variant !== null);
  const rawMedia = Array.isArray(item?.media) ? item.media : [];
  const media = rawMedia
    .map(parseProductMedia)
    .filter((mediaItem): mediaItem is AdminProductMedia => mediaItem !== null)
    .sort((left, right) => left.sortOrder - right.sortOrder);
  if (media.length !== rawMedia.length) return null;
  const rawAttributes = Array.isArray(item?.attributes) ? item.attributes : [];
  const attributes = rawAttributes
    .map(parseProductAttribute)
    .filter((attribute): attribute is AdminProductAttribute => attribute !== null)
    .sort((left, right) => left.sortOrder - right.sortOrder);
  if (attributes.length !== rawAttributes.length) return null;

  return {
    id,
    name,
    slug,
    shortDescription: text(item?.shortDescription),
    description: text(item?.description),
    status,
    kind:
      kind === 'JEWELRY' || kind === 'ACCESSORY' || kind === 'OTHER' || kind === 'WATCH'
        ? kind
        : null,
    purchaseMode,
    sizeMode,
    defaultPlatingType:
      item?.defaultPlatingType === 'GOLD' ||
      item?.defaultPlatingType === 'ROSE_GOLD' ||
      item?.defaultPlatingType === 'RHODIUM'
        ? item.defaultPlatingType
        : null,
    platingTypes: [...new Set(variants.flatMap((variant) => variant.platingTypes ?? []))],
    sizeGroup: variants.find((variant) => variant.size)?.size?.group ?? null,
    salePriceToman: number(item?.salePriceToman),
    compareAtPriceToman: number(item?.compareAtPriceToman),
    seoTitle: text(item?.seoTitle),
    seoDescription: text(item?.seoDescription),
    seoCanonicalPath: text(item?.seoCanonicalPath),
    seoNoIndex: item?.seoNoIndex === true,
    seoOgMediaId: text(item?.seoOgMediaId),
    seoOgMedia: parseReferenceImage(item?.seoOgMedia),
    createdAt,
    updatedAt,
    brand: lookup(item?.brand),
    country: lookup(item?.country),
    categories,
    primaryCategoryId: text(item?.primaryCategoryId),
    variants,
    media,
    attributes,
    mediaCount: media.length,
  };
}

export function parseProductList(value: unknown): ProductListResult | null {
  const payload = record(value);
  const rawItems = Array.isArray(value)
    ? value
    : Array.isArray(payload?.items)
      ? payload.items
      : null;
  if (!rawItems) return null;

  const items = rawItems
    .map(parseAdminProduct)
    .filter((product): product is AdminProduct => product !== null);
  if (items.length !== rawItems.length) return null;

  return {
    items,
    total: number(payload?.total) ?? items.length,
    page: number(payload?.page) ?? 1,
    limit: number(payload?.limit) ?? Math.max(items.length, 1),
  };
}

export function parseCatalogLookups(value: unknown): readonly CatalogLookup[] | null {
  if (!Array.isArray(value)) return null;
  const items = value
    .map((item) => lookup(item))
    .filter((item): item is CatalogLookup => item !== null);
  return items.length === value.length ? items : null;
}

function parseCategory(value: unknown): AdminCategory | null {
  const item = record(value);
  const id = text(item?.id);
  const name = text(item?.name);
  const slug = text(item?.slug);
  const createdAt = text(item?.createdAt);
  const updatedAt = text(item?.updatedAt);
  if (!id || !name || !slug || !createdAt || !updatedAt) return null;

  const rawImage = record(item?.image);
  const imageId = text(rawImage?.id);
  const imageUrl = text(rawImage?.url);
  const imageMimeType = text(rawImage?.mimeType);
  const image =
    imageId && imageUrl && imageMimeType
      ? {
          id: imageId,
          url: imageUrl,
          altText: text(rawImage?.altText),
          mimeType: imageMimeType,
        }
      : null;

  return {
    id,
    name,
    slug,
    description: text(item?.description),
    sortOrder: number(item?.sortOrder) ?? 0,
    active: item?.isActive !== false,
    createdAt,
    updatedAt,
    parent: lookup(item?.parent),
    parentId: text(item?.parentId),
    image,
    featuredImage: parseReferenceImage(item?.featuredImage),
    heroMobileImage: parseReferenceImage(item?.heroMobileImage),
    seoTitle: text(item?.seoTitle),
    seoDescription: text(item?.seoDescription),
    seoCanonicalPath: text(item?.seoCanonicalPath),
    seoNoIndex: item?.seoNoIndex === true,
    seoOgMediaId: text(item?.seoOgMediaId),
    seoOgMedia: parseReferenceImage(item?.seoOgMedia),
    childCount: number(item?.childCount) ?? 0,
    productCount: number(item?.productCount) ?? 0,
    activeProductCount: number(item?.activeProductCount) ?? undefined,
    activeSubtreeProductCount: number(item?.activeSubtreeProductCount) ?? undefined,
  };
}

export function parseAdminCategories(value: unknown): readonly AdminCategory[] | null {
  if (!Array.isArray(value)) return null;
  const categories = value
    .map(parseCategory)
    .filter((category): category is AdminCategory => category !== null);
  return categories.length === value.length ? categories : null;
}

function parseAdminBrand(value: unknown): AdminBrand | null {
  const item = record(value);
  const id = text(item?.id);
  const name = text(item?.name);
  const slug = text(item?.slug);
  const createdAt = text(item?.createdAt);
  const updatedAt = text(item?.updatedAt);
  if (!id || !name || !slug || !createdAt || !updatedAt) return null;
  return {
    id,
    name,
    slug,
    description: text(item?.description),
    active: item?.isActive !== false,
    createdAt,
    updatedAt,
    image: parseReferenceImage(item?.image),
    heroImage: parseReferenceImage(item?.heroImage),
    heroMobileImage: parseReferenceImage(item?.heroMobileImage),
    seoTitle: text(item?.seoTitle),
    seoDescription: text(item?.seoDescription),
    seoCanonicalPath: text(item?.seoCanonicalPath),
    seoNoIndex: item?.seoNoIndex === true,
    seoOgMediaId: text(item?.seoOgMediaId),
    seoOgMedia: parseReferenceImage(item?.seoOgMedia),
    productCount: number(item?.productCount) ?? 0,
  };
}

export function parseAdminBrands(value: unknown): readonly AdminBrand[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(parseAdminBrand).filter((item): item is AdminBrand => item !== null);
  return items.length === value.length ? items : null;
}

function parseAdminCountry(value: unknown): AdminCountry | null {
  const item = record(value);
  const id = text(item?.id);
  const name = text(item?.name);
  const slug = text(item?.slug);
  const isoCode = text(item?.isoCode);
  const createdAt = text(item?.createdAt);
  const updatedAt = text(item?.updatedAt);
  if (!id || !name || !slug || !isoCode || !createdAt || !updatedAt) return null;
  return {
    id,
    name,
    slug,
    isoCode,
    description: text(item?.description),
    active: item?.isActive !== false,
    createdAt,
    updatedAt,
    image: parseReferenceImage(item?.image),
    productCount: number(item?.productCount) ?? 0,
  };
}

export function parseAdminCountries(value: unknown): readonly AdminCountry[] | null {
  if (!Array.isArray(value)) return null;
  const items = value.map(parseAdminCountry).filter((item): item is AdminCountry => item !== null);
  return items.length === value.length ? items : null;
}

export function parseCatalogSizes(value: unknown): readonly CatalogSize[] | null {
  if (!Array.isArray(value)) return null;
  const items = value
    .map((value): CatalogSize | null => {
      const item = record(value);
      const id = text(item?.id);
      const code = text(item?.code);
      const label = text(item?.label);
      const group = parseSizeGroup(item?.group);
      if (!id || !code || !label || !group) return null;
      return {
        id,
        groupId: group.id,
        code,
        label,
        sortOrder: number(item?.sortOrder) ?? 0,
        active: item?.isActive !== false,
        group,
      };
    })
    .filter((item): item is CatalogSize => item !== null);
  return items.length === value.length ? items : null;
}

export function parseCatalogSizeGroups(value: unknown): readonly CatalogSizeGroup[] | null {
  if (!Array.isArray(value)) return null;
  const groups = value
    .map(parseSizeGroup)
    .filter((group): group is CatalogSizeGroup => group !== null);
  return groups.length === value.length ? groups : null;
}

function first(value: string | string[] | undefined): string {
  return Array.isArray(value) ? (value[0] ?? '') : (value ?? '');
}

export function parseCatalogFilters(
  params: Record<string, string | string[] | undefined>,
): CatalogFilters {
  const statusValue = first(params.status) as ProductStatus;
  const parsedPage = Number(toAsciiDigits(first(params.page)));
  const parsedLimit = Number(toAsciiDigits(first(params.limit)));

  return {
    q: first(params.q).trim().slice(0, 100),
    status: STATUSES.has(statusValue) ? statusValue : '',
    brandId: first(params.brandId) === 'all' ? '' : first(params.brandId),
    categoryId: first(params.categoryId) === 'all' ? '' : first(params.categoryId),
    page: Number.isInteger(parsedPage) && parsedPage > 0 ? parsedPage : 1,
    limit: [10, 20, 50].includes(parsedLimit) ? parsedLimit : 20,
  };
}

export function productStatusLabel(status: ProductStatus): string {
  return status === 'ACTIVE' ? 'منتشرشده' : status === 'DRAFT' ? 'پیش‌نویس' : 'آرشیوشده';
}

export function productSizeModeLabel(mode: ProductSizeMode): string {
  return mode === 'SIZED' ? 'سایزبندی‌شده' : mode === 'FREE_SIZE' ? 'فری‌سایز' : 'بدون سایز';
}
