import Link from 'next/link';
import type { Metadata } from 'next';
import { CampaignBanner } from '@/components/home/campaign-banner';
import { getPublicCampaignPlacement } from '@/lib/campaigns/public-campaigns';
import { notFound, permanentRedirect } from 'next/navigation';

import { ProductViewAnalytics } from '@/components/analytics/conversion-trackers';
import { ProductPurchasePanel } from '@/components/cart/product-purchase-panel';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { CatalogPrice } from '@/components/catalog/catalog-price';
import { ProductMediaGallery } from '@/components/catalog/product-media-gallery';
import { RelatedProductsSection } from '@/components/catalog/related-products-section';
import { RelatedKnowledgeSection } from '@/components/guide/related-knowledge-section';
import { JsonLd } from '@/components/seo/json-ld';
import { StorefrontBreadcrumbs } from '@/components/seo/storefront-breadcrumbs';
import { WishlistButton } from '@/components/wishlist/wishlist-button';
import { getCatalogDevProductImageSrc } from '@/lib/catalog/dev-media.server';
import { productAttributeFeatures } from '@/lib/catalog/product-attribute-presentation';
import {
  buildCategoryBreadcrumbItems,
  getPublicCatalogCategories,
  getPublicCatalogProduct,
  getPublicRelatedProducts,
  selectPrimaryCatalogCategory,
  type CatalogSearchParams,
  type PublicCatalogProductDetail,
} from '@/lib/catalog/public-catalog';
import { getPublicRelatedGuideArticles } from '@/lib/guide/public-guide';
import { productSeoDescription } from '@/lib/seo/content-copy';
import { buildStorefrontPageMetadata } from '@/lib/seo/metadata';
import { getPublicSeoRedirect } from '@/lib/seo/redirects';
import { buildProductStructuredData } from '@/lib/seo/structured-data';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';
import { platingPresentation } from '@/lib/plating/presentation';

type ProductDetailPageProps = Readonly<{
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<CatalogSearchParams>;
}>;

type ProductVariant = PublicCatalogProductDetail['variants'][number];

const weightNumber = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const integerNumber = new Intl.NumberFormat('fa-IR');

function variantMeasurementFeatures(
  variants: readonly ProductVariant[],
  measurement: 'weightGrams' | 'lengthMm',
  label: string,
  unit: string,
  singleLabel = label,
): [string, string][] {
  return variants.flatMap((variant, index) => {
    const value = variant[measurement];
    if (value == null) return [];
    const variantLabel =
      variant.name?.trim() ||
      variant.size?.label?.trim() ||
      (variants.length > 1 ? `تنوع ${integerNumber.format(index + 1)}` : null);
    return [
      [
        variantLabel ? `${label} (${variantLabel})` : singleLabel,
        `${weightNumber.format(value)} ${unit}`,
      ],
    ];
  });
}

function isGeneratedProductFeature(key: string, generatedKeys: ReadonlySet<string>): boolean {
  const normalized = key.trim();
  return generatedKeys.has(normalized) || /^وزن(?:\s+تقریبی|\s*\(.+\))?$/.test(normalized);
}

export async function generateMetadata({
  params,
  searchParams,
}: ProductDetailPageProps): Promise<Metadata> {
  const [{ slug }, rawSearchParams, settings] = await Promise.all([
    params,
    searchParams ?? Promise.resolve({}),
    getPublicSiteSettings(),
  ]);
  const product = await getPublicCatalogProduct(slug);

  if (!product) {
    return {
      title: 'محصول یافت نشد',
      robots: { index: false, follow: false },
    };
  }

  return buildStorefrontPageMetadata(settings, {
    pathname: `/products/${product.slug}`,
    searchParams: rawSearchParams,
    title: product.name,
    description: productSeoDescription(product),
    seoTitle: product.seoTitle,
    seoDescription: product.seoDescription,
    seoCanonicalPath: product.seoCanonicalPath,
    seoNoIndex: product.seoNoIndex,
    seoOgMedia: product.seoOgMedia,
    fallbackMedia: product.primaryMedia,
  });
}

export default async function ProductDetailPage({ params, searchParams }: ProductDetailPageProps) {
  const [{ slug }, query] = await Promise.all([params, searchParams]);
  const giftVariant = query?.giftVariant;
  const initialVariantId =
    typeof giftVariant === 'string' &&
    /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(giftVariant)
      ? giftVariant.toLowerCase()
      : undefined;
  const [product, settings, categories] = await Promise.all([
    initialVariantId ? getPublicCatalogProduct(slug, true) : getPublicCatalogProduct(slug),
    getPublicSiteSettings(),
    getPublicCatalogCategories(),
  ]);

  if (!product) {
    const destinationPath = await getPublicSeoRedirect(`/products/${slug}`);
    if (destinationPath) permanentRedirect(destinationPath);
    notFound();
  }

  const [relatedProducts, knowledgeArticles, campaignBanner] = await Promise.all([
    getPublicRelatedProducts(slug, 1, 8).catch(() => null),
    getPublicRelatedGuideArticles({
      product: product.slug,
      categories: product.categories.map((category) => category.slug),
      brand: product.brand?.slug,
      limit: 3,
    }),
    getPublicCampaignPlacement('PRODUCT', product.slug),
  ]);
  const primaryAssignedCategory = selectPrimaryCatalogCategory(
    categories,
    product.categories,
    product.primaryCategoryId,
  );
  const productBreadcrumbs = primaryAssignedCategory
    ? [
        ...buildCategoryBreadcrumbItems(categories, primaryAssignedCategory),
        { label: product.name, href: `/products/${product.slug}` },
      ]
    : [
        { label: 'خانه', href: '/' },
        { label: 'محصولات', href: '/products' },
        { label: product.name, href: `/products/${product.slug}` },
      ];

  const devImageSrc = getCatalogDevProductImageSrc(product.slug);
  const publicImages = product.media.filter(
    (media) => media.url && media.mimeType.startsWith('image/'),
  );
  const weightFeatures = variantMeasurementFeatures(
    product.variants,
    'weightGrams',
    'وزن',
    'گرم',
    'وزن تقریبی',
  );
  const lengthFeatures = variantMeasurementFeatures(
    product.variants,
    'lengthMm',
    'طول',
    'میلی‌متر',
  );
  const variantSizes = product.variants
    .map((variant) => variant.size)
    .filter((size) => size !== null);
  const sizeLabels = [...new Set(variantSizes.map(({ label }) => label.trim()).filter(Boolean))];
  const sizeGroup = variantSizes[0]?.group ?? null;
  const sizeFeature =
    sizeLabels.length > 0
      ? [
          !lengthFeatures.length && sizeGroup?.cartLabel?.includes('طول') ? 'طول' : 'سایزبندی',
          sizeLabels.join(' / '),
        ]
      : null;
  const generatedFeatureKeys = new Set([
    'برند',
    'کشور سازنده',
    'سایزبندی',
    'طول',
    'وزن',
    'وزن تقریبی',
    ...lengthFeatures.map(([key]) => key),
    ...(product.defaultPlatingType ? ['نوع آبکاری'] : []),
  ]);
  const features = [
    ...weightFeatures,
    ...lengthFeatures,
    product.brand ? ['برند', product.brand.name] : null,
    product.country ? ['کشور سازنده', product.country.name] : null,
    sizeFeature,
    product.defaultPlatingType
      ? ['نوع آبکاری', platingPresentation(product.defaultPlatingType).label]
      : null,
  ]
    .filter((feature): feature is [string, string] => feature !== null)
    .concat(
      productAttributeFeatures(product.typedAttributes ?? [], product.attributes, (key) =>
        isGeneratedProductFeature(key, generatedFeatureKeys),
      ),
    );

  return (
    <>
      <ProductViewAnalytics product={product} />
      <JsonLd data={buildProductStructuredData(product, settings)} />
      <main
        id="main-content"
        className="sf-container pb-36 pt-8 sm:pt-10 lg:pb-[var(--sf-section-space)]"
      >
        {campaignBanner && (
          <CampaignBanner key={campaignBanner.endsAt} banner={campaignBanner} contained={false} />
        )}
        <StorefrontBreadcrumbs
          items={productBreadcrumbs}
          className="mb-5 text-[var(--sf-color-muted)] sm:mb-7"
        />

        <div className="grid gap-9 lg:grid-cols-[minmax(0,1.1fr)_minmax(22rem,0.9fr)] lg:gap-14">
          <section aria-label="رسانه محصول">
            <ProductMediaGallery
              productName={product.name}
              media={publicImages}
              fallbackMedia={product.primaryMedia}
              fallbackSrc={devImageSrc}
            />
          </section>

          <section aria-labelledby="product-title" className="lg:pt-2">
            {product.brand ? (
              <Link
                href={`/brands/${product.brand.slug}`}
                className="inline-flex items-center gap-3 text-[var(--sf-color-ink)]"
              >
                {product.brand.image?.url ? (
                  <span className="size-10 overflow-hidden rounded-full bg-[var(--sf-color-surface)]">
                    <CatalogMedia
                      media={product.brand.image}
                      alt={`لوگوی ${product.brand.name}`}
                      sizes="40px"
                    />
                  </span>
                ) : null}
                <span className="flex flex-col gap-0.5">
                  <span className="text-[0.68rem] text-[var(--sf-color-subtle)]">برند محصول</span>
                  <span className="text-sm font-medium">{product.brand.name}</span>
                </span>
              </Link>
            ) : null}

            <h1 id="product-title" className="mt-4 text-4xl font-normal sm:text-5xl">
              {product.name}
            </h1>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-col gap-1">
                {product.variants.length > 1 && (
                  <span className="text-xs text-[var(--sf-color-muted)]">قیمت پیش‌فرض محصول</span>
                )}
                <CatalogPrice
                  sale={product.salePriceToman}
                  compare={product.compareAtPriceToman}
                  offer={product.campaignOffer}
                  priceClassName="text-2xl font-medium sm:text-3xl"
                />
              </div>
              <WishlistButton
                item={{
                  productId: product.id,
                  slug: product.slug,
                  name: product.name,
                  brandName: product.brand?.name ?? null,
                  media: product.primaryMedia,
                  salePriceToman: product.salePriceToman,
                  compareAtPriceToman: product.compareAtPriceToman,
                }}
              />
            </div>

            {product.shortDescription ? (
              <p className="mt-7 text-base leading-8 text-[var(--sf-color-muted)]">
                {product.shortDescription}
              </p>
            ) : null}

            {product.categories.length > 0 ? (
              <div className="mt-7 flex flex-wrap gap-2">
                {product.categories.map((category) => (
                  <Link
                    key={category.id}
                    href={`/categories/${category.slug}`}
                    className="
                    border border-[var(--sf-color-border)] px-3 py-2
                    text-xs text-[var(--sf-color-muted)]
                  "
                  >
                    {category.name}
                  </Link>
                ))}
              </div>
            ) : null}

            <ProductPurchasePanel
              key={initialVariantId}
              product={product}
              initialVariantId={initialVariantId}
            />

            {features.length > 0 ? (
              <section
                aria-labelledby="features-title"
                className="mt-10 border-t border-[var(--sf-color-border)] pt-8"
              >
                <h2 id="features-title" className="text-sm font-medium">
                  ویژگی‌های محصول
                </h2>
                <dl className="mt-5 divide-y divide-[var(--sf-color-border)] text-sm">
                  {features.map(([label, value], index) => (
                    <div key={`${label}-${index}`} className="grid grid-cols-[8rem_1fr] gap-4 py-3">
                      <dt className="text-[var(--sf-color-muted)]">{label}</dt>
                      <dd>{value}</dd>
                    </div>
                  ))}
                </dl>
              </section>
            ) : null}

            {product.description ? (
              <section
                aria-labelledby="description-title"
                className="mt-10 border-t border-[var(--sf-color-border)] pt-8"
              >
                <h2 id="description-title" className="text-sm font-medium">
                  توضیحات محصول
                </h2>
                <p className="mt-4 whitespace-pre-line text-sm leading-8 text-[var(--sf-color-muted)]">
                  {product.description}
                </p>
              </section>
            ) : null}
          </section>
        </div>

        {primaryAssignedCategory ? (
          <aside className="mt-16 border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-7 text-center sm:mt-20 sm:p-10">
            <p className="text-sm text-[var(--sf-color-muted)]">
              محصولات بیشتری از این مجموعه ببینید
            </p>
            <h2 className="mt-2 text-2xl font-medium">{primaryAssignedCategory.name}</h2>
            <Link
              href={`/categories/${primaryAssignedCategory.slug}`}
              className="mt-5 inline-flex min-h-11 items-center justify-center bg-[var(--sf-color-ink)] px-6 text-sm text-white"
            >
              مشاهده همه محصولات این دسته
            </Link>
          </aside>
        ) : null}

        {relatedProducts && (
          <RelatedProductsSection productSlug={product.slug} initial={relatedProducts} />
        )}

        <RelatedKnowledgeSection
          articles={knowledgeArticles}
          eyebrow="راهنمای مرتبط با این محصول"
          title="پیش از انتخاب، بیشتر بدانید"
          headingId="product-related-knowledge-title"
          className="mt-16 border-t border-[var(--sf-color-border)] pt-14 sm:mt-20 sm:pt-20"
        />
      </main>
    </>
  );
}
