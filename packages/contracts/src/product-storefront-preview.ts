import type { components } from './schema';

export type ProductStorefrontPreview = Readonly<{
  product: components['schemas']['PublicCatalogProductDetailDto'];
  revision: string;
  updatedAt: string;
  source: 'form' | 'catalog';
  images: ReadonlyArray<{ index: number; file: Blob }>;
  missingImages?: number;
}>;

export type ProductStorefrontPreviewState =
  | { status: 'ready'; data: ProductStorefrontPreview }
  | { status: 'loading' | 'stale' | 'unavailable' };
