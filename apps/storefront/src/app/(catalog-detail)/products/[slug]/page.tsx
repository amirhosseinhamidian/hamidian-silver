import Link from 'next/link';
import type { Metadata } from 'next';
import { CampaignBanner } from '@/components/home/campaign-banner';
import { getPublicCampaignPlacement } from '@/lib/campaigns/public-campaigns';
import { notFound, permanentRedirect } from 'next/navigation';

import { ProductViewAnalytics } from '@/components/analytics/conversion-trackers';
import { ProductDetailContent } from '@/components/catalog/product-detail-content';
import { ComplementRecommendations } from '@/components/catalog/complement-recommendations';
import { RelatedProductsSection } from '@/components/catalog/related-products-section';
import { RelatedKnowledgeSection } from '@/components/guide/related-knowledge-section';
import { JsonLd } from '@/components/seo/json-ld';
import { StorefrontBreadcrumbs } from '@/components/seo/storefront-breadcrumbs';
import { getCatalogDevProductImageSrc } from '@/lib/catalog/dev-media.server';
import {
  buildCategoryBreadcrumbItems,
  getPublicCatalogCategories,
  getPublicCatalogProduct,
  getPublicRelatedProducts,
  selectPrimaryCatalogCategory,
  type CatalogSearchParams,
} from '@/lib/catalog/public-catalog';
import { getPublicRelatedGuideArticles } from '@/lib/guide/public-guide';
import { productSeoDescription } from '@/lib/seo/content-copy';
import { buildStorefrontPageMetadata } from '@/lib/seo/metadata';
import { getPublicSeoRedirect } from '@/lib/seo/redirects';
import { buildProductStructuredData } from '@/lib/seo/structured-data';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

type ProductDetailPageProps = Readonly<{
  params: Promise<{
    slug: string;
  }>;
  searchParams?: Promise<CatalogSearchParams>;
}>;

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

        <ProductDetailContent
          product={product}
          devImageSrc={devImageSrc}
          initialVariantId={initialVariantId}
        />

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

        <ComplementRecommendations placement="product_complements" sources={[product.slug]} />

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
