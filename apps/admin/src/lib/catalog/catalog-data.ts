import 'server-only';

import { cookies } from 'next/headers';
import type { components } from '@hamidian/contracts';

import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import type {
  AttributeDefinition,
  ProductTypedAttribute,
} from '@/lib/catalog/catalog-attribute-model';
import {
  parseAdminProduct,
  parseAdminBrands,
  parseAdminCategories,
  parseAdminCountries,
  parseCatalogLookups,
  parseCatalogSizeGroups,
  parseCatalogSizes,
  parseProductList,
  type AdminProduct,
  type AdminBrand,
  type AdminCategory,
  type AdminCountry,
  type CatalogFilters,
  type CatalogLookup,
  type CatalogSize,
  type CatalogSizeGroup,
  type ProductListResult,
} from '@/lib/catalog/catalog-model';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { parseProductGiftOptions } from './product-gift-options';
import { readPublicationQuality } from './product-publication';
import type { ProductFormTemplatePage } from './product-form-templates';

export type CatalogResource<T> = Readonly<{ data: T | null; failed: boolean }>;

export type ProductManagementData = Readonly<{
  products: CatalogResource<ProductListResult>;
  brands: CatalogResource<readonly CatalogLookup[]>;
  categories: CatalogResource<readonly CatalogLookup[]>;
}>;

export type ProductFormData = Readonly<{
  product: AdminProduct | null;
  brands: readonly CatalogLookup[];
  countries: readonly CatalogLookup[];
  categories: readonly (Pick<AdminCategory, 'id' | 'name' | 'active' | 'parentId'> &
    Partial<Pick<AdminCategory, 'sortOrder'>>)[];
  sizes: readonly CatalogSize[];
  sizeGroups: readonly CatalogSizeGroup[];
  products?: readonly ProductRelationCandidate[];
  relatedProductIds?: readonly string[];
  complementProductIds?: readonly string[];
  complementsFailed?: boolean;
}>;

export type ProductRelationCandidate = Readonly<{
  id: string;
  name: string;
  slug: string;
  skus: readonly string[];
  thumbnailUrl: string | null;
  thumbnailAlt: string | null;
}>;

export type VariantManagementData = Readonly<{
  products: CatalogResource<ProductListResult>;
  sizes: CatalogResource<readonly CatalogSize[]>;
  sizeGroups: CatalogResource<readonly CatalogSizeGroup[]>;
}>;

export type CategoryManagementData = CatalogResource<readonly AdminCategory[]>;

export type ReferenceManagementData = Readonly<{
  brands: CatalogResource<readonly AdminBrand[]>;
  countries: CatalogResource<readonly AdminCountry[]>;
}>;

async function load<T>(
  request: Promise<Response>,
  parse: (value: unknown) => T | null,
): Promise<CatalogResource<T>> {
  try {
    const response = await request;
    if (!response.ok) return { data: null, failed: true };
    const data = parse(await readJsonResponse(response));
    return data === null ? { data: null, failed: true } : { data, failed: false };
  } catch {
    return { data: null, failed: true };
  }
}

async function accessToken(): Promise<string> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');
  return token;
}

export async function loadProductPublicationQuality(productId: string) {
  const token = await accessToken();
  return load(
    requestAdminCatalog(
      `/api/v1/catalog/products/${encodeURIComponent(productId)}/publication-quality`,
      token,
    ),
    readPublicationQuality,
  );
}

async function loadProductRelationCandidates(
  token: string,
): Promise<CatalogResource<readonly ProductRelationCandidate[]>> {
  try {
    const limit = 100;
    const firstResponse = await requestAdminCatalog(
      `/api/v1/catalog/products?page=1&limit=${limit}`,
      token,
    );
    if (!firstResponse.ok) return { data: null, failed: true };
    const firstPage = parseProductList(await readJsonResponse(firstResponse));
    if (!firstPage) return { data: null, failed: true };

    const products = [...firstPage.items];
    const totalPages = Math.ceil(firstPage.total / limit);
    for (let page = 2; page <= totalPages; page += 1) {
      const response = await requestAdminCatalog(
        `/api/v1/catalog/products?page=${page}&limit=${limit}`,
        token,
      );
      if (!response.ok) return { data: null, failed: true };
      const result = parseProductList(await readJsonResponse(response));
      if (!result) return { data: null, failed: true };
      products.push(...result.items);
    }

    return {
      data: products.map((product) => {
        const thumbnail =
          product.media.find((media) => media.isPrimary && media.url) ??
          product.media.find((media) => media.url) ??
          null;

        return {
          id: product.id,
          name: product.name,
          slug: product.slug,
          skus: product.variants.map(({ sku }) => sku),
          thumbnailUrl: thumbnail?.url ?? null,
          thumbnailAlt: thumbnail?.altText ?? product.name,
        };
      }),
      failed: false,
    };
  } catch {
    return { data: null, failed: true };
  }
}

export async function loadProductManagement(
  filters: CatalogFilters,
): Promise<ProductManagementData> {
  const token = await accessToken();
  const query = new URLSearchParams();
  if (filters.q) query.set('q', filters.q);
  if (filters.status) query.set('status', filters.status);
  if (filters.brandId) query.set('brandId', filters.brandId);
  if (filters.categoryId) query.set('categoryId', filters.categoryId);
  query.set('page', String(filters.page));
  query.set('limit', String(filters.limit));

  const [products, brands, categories] = await Promise.all([
    load(
      requestAdminCatalog(`/api/v1/catalog/products?${query.toString()}`, token),
      parseProductList,
    ),
    load(requestAdminCatalog('/api/v1/catalog/brands', token), parseCatalogLookups),
    load(requestAdminCatalog('/api/v1/catalog/categories', token), parseCatalogLookups),
  ]);

  return { products, brands, categories };
}

export async function loadVariantManagement(
  filters: CatalogFilters,
): Promise<VariantManagementData> {
  const token = await accessToken();
  const query = new URLSearchParams({
    page: String(filters.page),
    limit: String(filters.limit),
  });
  if (filters.q) query.set('q', filters.q);
  if (filters.status) query.set('status', filters.status);

  const [products, sizes, sizeGroups] = await Promise.all([
    load(
      requestAdminCatalog(`/api/v1/catalog/products?${query.toString()}`, token),
      parseProductList,
    ),
    load(requestAdminCatalog('/api/v1/catalog/sizes', token), parseCatalogSizes),
    load(requestAdminCatalog('/api/v1/catalog/size-groups', token), parseCatalogSizeGroups),
  ]);

  return { products, sizes, sizeGroups };
}

export async function loadProductForm(
  productId?: string,
  activeReferences = false,
): Promise<ProductFormData | null> {
  const token = await accessToken();
  const productRequest = productId
    ? load(
        requestAdminCatalog(`/api/v1/catalog/products/${encodeURIComponent(productId)}`, token),
        parseAdminProduct,
      )
    : Promise.resolve({ data: null, failed: false } as CatalogResource<AdminProduct>);
  const [
    product,
    brands,
    countries,
    categories,
    sizes,
    sizeGroups,
    products,
    relations,
    complements,
  ] = await Promise.all([
    productRequest,
    load(requestAdminCatalog('/api/v1/catalog/brands', token), (value) =>
      activeReferences
        ? (parseAdminBrands(value)?.filter(({ active }) => active) ?? null)
        : parseCatalogLookups(value),
    ),
    load(requestAdminCatalog('/api/v1/catalog/countries', token), (value) =>
      activeReferences
        ? (parseAdminCountries(value)?.filter(({ active }) => active) ?? null)
        : parseCatalogLookups(value),
    ),
    load(requestAdminCatalog('/api/v1/catalog/categories', token), parseAdminCategories),
    load(requestAdminCatalog('/api/v1/catalog/sizes', token), parseCatalogSizes),
    load(requestAdminCatalog('/api/v1/catalog/size-groups', token), parseCatalogSizeGroups),
    loadProductRelationCandidates(token),
    productId
      ? load(
          requestAdminCatalog(
            `/api/v1/catalog/products/${encodeURIComponent(productId)}/relations`,
            token,
          ),
          (value) => parseCatalogLookups(value),
        )
      : Promise.resolve({ data: [], failed: false } as CatalogResource<readonly CatalogLookup[]>),
    productId
      ? load(
          requestAdminCatalog(
            `/api/v1/catalog/products/${encodeURIComponent(productId)}/complements`,
            token,
          ),
          parseCatalogLookups,
        )
      : Promise.resolve({ data: [], failed: false } as CatalogResource<readonly CatalogLookup[]>),
  ]);

  if (
    product.failed ||
    brands.failed ||
    countries.failed ||
    categories.failed ||
    sizes.failed ||
    sizeGroups.failed ||
    products.failed ||
    relations.failed ||
    !brands.data ||
    !countries.data ||
    !categories.data ||
    !sizes.data ||
    !sizeGroups.data ||
    !products.data ||
    !relations.data
  ) {
    return null;
  }

  return {
    product: product.data,
    brands: brands.data,
    countries: countries.data,
    categories: categories.data.map(({ id, name, active, parentId, sortOrder }) => ({
      id,
      name,
      active,
      parentId,
      sortOrder,
    })),
    sizes: sizes.data,
    sizeGroups: sizeGroups.data,
    products: products.data.filter(({ id }) => id !== productId),
    relatedProductIds: relations.data.map(({ id }) => id),
    complementProductIds: complements.data?.map(({ id }) => id),
    complementsFailed: complements.failed,
  };
}

export async function loadProductFormTemplates(page = 1, limit = 30) {
  const token = await accessToken();
  return load(
    requestAdminCatalog(
      `/api/v1/catalog/product-form-templates?page=${page}&limit=${limit}`,
      token,
    ),
    (value) => {
      const response = value as ProductFormTemplatePage | null;
      return Array.isArray(response?.items) &&
        Number.isSafeInteger(response.total) &&
        response.page === page &&
        response.limit === limit
        ? response
        : null;
    },
  );
}

export async function loadProductTemplateLookups() {
  const token = await accessToken();
  const [categories, sizeGroups] = await Promise.all([
    load(requestAdminCatalog('/api/v1/catalog/categories', token), parseAdminCategories),
    load(requestAdminCatalog('/api/v1/catalog/size-groups', token), parseCatalogSizeGroups),
  ]);
  return { categories, sizeGroups };
}

export async function loadProductFormTemplateChoices() {
  const limit = 100;
  const first = await loadProductFormTemplates(1, limit);
  if (!first.data) return first;
  const items = [...first.data.items];
  for (let page = 2; (page - 1) * limit < first.data.total; page += 1) {
    const next = await loadProductFormTemplates(page, limit);
    if (!next.data) return next;
    items.push(...next.data.items);
  }
  return { failed: false, data: { ...first.data, items } };
}

export async function loadCategoryManagement(): Promise<CategoryManagementData> {
  const token = await accessToken();
  return load(requestAdminCatalog('/api/v1/catalog/categories', token), parseAdminCategories);
}

export async function loadAttributeDefinitions() {
  const token = await accessToken();
  return load(requestAdminCatalog('/api/v1/catalog/attribute-definitions', token), (value) =>
    Array.isArray(value) ? (value as AttributeDefinition[]) : null,
  );
}

export async function loadProductGiftOptions() {
  const token = await accessToken();
  return load(
    requestAdminCatalog('/api/v1/site-settings/public/gift-finder', token),
    parseProductGiftOptions,
  );
}

export async function loadProductTypedAttributes(productId: string, includeOutOfScope = false) {
  const token = await accessToken();
  return load(
    requestAdminCatalog(
      `/api/v1/catalog/products/${encodeURIComponent(productId)}/typed-attributes${includeOutOfScope ? '?includeOutOfScope=true' : ''}`,
      token,
    ),
    (value) => (Array.isArray(value) ? (value as ProductTypedAttribute[]) : null),
  );
}

export async function loadProductMerchandising(productId: string) {
  const token = await accessToken();
  return load(
    requestAdminCatalog(
      `/api/v1/catalog/products/${encodeURIComponent(productId)}/merchandising`,
      token,
    ),
    (value) =>
      value && typeof value === 'object' && 'revision' in value
        ? (value as components['schemas']['CatalogMerchandisingDto'])
        : null,
  );
}

export async function loadReferenceManagement(): Promise<ReferenceManagementData> {
  const token = await accessToken();
  const [brands, countries] = await Promise.all([
    load(requestAdminCatalog('/api/v1/catalog/brands', token), parseAdminBrands),
    load(requestAdminCatalog('/api/v1/catalog/countries', token), parseAdminCountries),
  ]);
  return { brands, countries };
}

export async function loadProductComplementRules() {
  const token = await accessToken();
  return load(requestAdminCatalog('/api/v1/catalog/complement-rules', token), (data) =>
    Array.isArray(data) ? (data as components['schemas']['ProductComplementRuleDto'][]) : null,
  );
}
