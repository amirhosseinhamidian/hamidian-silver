import type { Metadata } from 'next';
import { CampaignBanner } from '@/components/home/campaign-banner';
import { getPublicCampaignPlacement } from '@/lib/campaigns/public-campaigns';
import { notFound } from 'next/navigation';
import { FiArrowLeft, FiGift } from 'react-icons/fi';

import { CatalogFacetedListing } from '@/components/catalog/catalog-faceted-listing';
import { CatalogHero } from '@/components/catalog/catalog-hero';
import { StorefrontBreadcrumbs } from '@/components/seo/storefront-breadcrumbs';
import { ButtonLink } from '@/components/ui/button';
import {
  getCatalogDevHeroImageSrc,
  getCatalogDevProductImageSources,
} from '@/lib/catalog/dev-media.server';
import {
  hasCatalogFacetFilters,
  isCatalogPageOutOfRange,
  parseCatalogFacetFilters,
  type CatalogSearchParams,
} from '@/lib/catalog/catalog-filter-state';
import { maxCatalogFacetPage } from '@/lib/catalog/catalog-pagination';
import { giftEntryHref } from '@/lib/catalog/gift-finder';
import { getPublicFacetedCatalog } from '@/lib/catalog/public-catalog';
import { ROOT_CATALOG_SEO } from '@/lib/seo/content-copy';
import { buildStorefrontPageMetadata } from '@/lib/seo/metadata';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

type ProductsPageProps = Readonly<{
  searchParams: Promise<CatalogSearchParams>;
}>;

export async function generateMetadata({ searchParams }: ProductsPageProps): Promise<Metadata> {
  const rawSearchParams = await searchParams;
  const filters = parseCatalogFacetFilters(rawSearchParams);
  if (filters.page > maxCatalogFacetPage) {
    return { title: 'صفحه محصولات یافت نشد', robots: { index: false, follow: false } };
  }
  const [settings, products] = await Promise.all([
    getPublicSiteSettings(),
    filters.sort === 'newest' && !hasCatalogFacetFilters(filters)
      ? getPublicFacetedCatalog(filters)
      : Promise.resolve(null),
  ]);
  if (products && isCatalogPageOutOfRange(filters, products)) {
    return { title: 'صفحه محصولات یافت نشد', robots: { index: false, follow: false } };
  }
  return buildStorefrontPageMetadata(settings, {
    pathname: '/products',
    searchParams: rawSearchParams,
    title: filters.q ? `نتایج جستجوی «${filters.q}»` : ROOT_CATALOG_SEO.title,
    description: settings.catalogHeroSubtitle ?? ROOT_CATALOG_SEO.description,
    fallbackMedia: settings.catalogHeroMedia,
    seoNoIndex: products?.total === 0,
  });
}

export default async function ProductsPage({ searchParams }: ProductsPageProps) {
  const filters = parseCatalogFacetFilters(await searchParams);
  if (filters.page > maxCatalogFacetPage) notFound();
  const [listing, siteSettings, campaignBanner] = await Promise.all([
    getPublicFacetedCatalog(filters),
    getPublicSiteSettings(),
    getPublicCampaignPlacement('CATALOG'),
  ]);
  if (!hasCatalogFacetFilters(filters) && isCatalogPageOutOfRange(filters, listing)) {
    notFound();
  }
  return (
    <main id="main-content" className="pb-[var(--sf-section-space)]">
      <CatalogHero settings={siteSettings} devFallbackSrc={getCatalogDevHeroImageSrc()} />
      {campaignBanner && <CampaignBanner banner={campaignBanner} />}
      <section className="sf-container pt-8" aria-label="فهرست محصولات">
        <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
          <StorefrontBreadcrumbs
            items={[
              { label: 'خانه', href: '/' },
              { label: 'محصولات', href: '/products' },
            ]}
            className="text-[var(--sf-color-muted)]"
          />
        </div>
        {siteSettings.giftFinderEnabled && (
          <div className="mb-6 flex flex-wrap items-center justify-between gap-3 rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] p-3 sm:px-5 lg:px-7 lg:py-5">
            <p className="flex items-center gap-2 text-sm font-semibold lg:text-base">
              <FiGift aria-hidden="true" className="size-5 lg:size-6" />
              دنبال هدیه می‌گردید؟
            </p>
            <ButtonLink
              href={giftEntryHref('catalog')}
              prefetch={false}
              variant="outline"
              className="w-full sm:w-auto lg:min-h-12 lg:px-6 lg:text-base"
            >
              راهنمای انتخاب هدیه <FiArrowLeft aria-hidden="true" />
            </ButtonLink>
          </div>
        )}
        <CatalogFacetedListing
          path="/products"
          filtersEnabled={process.env.CATALOG_FACETS_ENABLED !== 'false'}
          filters={filters}
          listing={listing}
          giftFinderEnabled={siteSettings.giftFinderEnabled}
          fallbackSources={getCatalogDevProductImageSources(listing.items)}
          prioritizeFirstImage={
            !siteSettings.catalogHeroEnabled || !siteSettings.catalogHeroMedia?.url
          }
        />
      </section>
    </main>
  );
}
