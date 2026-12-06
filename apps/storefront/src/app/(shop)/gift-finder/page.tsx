import type { Metadata } from 'next';

import { GiftFinderWizard } from '@/components/catalog/gift-finder-wizard';
import { ButtonLink } from '@/components/ui/button';
import { getPublicCampaignLanding } from '@/lib/campaigns/public-campaigns';
import {
  giftCollectionSlug,
  giftFinderOptions,
  giftFinderPath,
  type GiftFinderOptions,
} from '@/lib/catalog/gift-finder';
import {
  getPublicCatalogCategories,
  getPublicFacetedCatalog,
  type PublicCatalogCategoryPage,
} from '@/lib/catalog/public-catalog';
import { getManagedGiftFinder } from '@/lib/catalog/public-gift-finder-settings';
import { buildStorefrontPageMetadata, type StorefrontSearchParams } from '@/lib/seo/metadata';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

export const dynamic = 'force-dynamic';

function isWatchCategory(slug: string, label: string) {
  return /(?:^|-)watch(?:es)?(?:$|-)/i.test(slug) || label.includes('ساعت');
}

function categoryCards(
  options: GiftFinderOptions,
  categories: readonly PublicCatalogCategoryPage[],
) {
  const bySlug = new Map(categories.map((category) => [category.slug, category]));
  const byId = new Map(categories.map((category) => [category.id, category]));
  return options.category.map((option) => {
    const category = bySlug.get(option.value);
    let ancestor = category;
    let watchCategory = isWatchCategory(option.value, option.label);
    let watchImage: PublicCatalogCategoryPage['image'] = null;
    const seen = new Set<string>();
    while (ancestor && !seen.has(ancestor.id)) {
      seen.add(ancestor.id);
      if (isWatchCategory(ancestor.slug, ancestor.name)) {
        watchCategory = true;
        watchImage ??= ancestor.featuredImage ?? ancestor.image;
      }
      ancestor = ancestor.parentId ? byId.get(ancestor.parentId) : undefined;
    }
    const image = category?.featuredImage ?? category?.image ?? watchImage;
    return {
      ...option,
      watchCategory,
      ...((!option.mediaUrl || !option.mediaMimeType?.startsWith('image/')) && image?.url
        ? {
            mediaUrl: image.url,
            mediaMimeType: image.mimeType,
          }
        : {}),
    };
  });
}

export async function generateMetadata(): Promise<Metadata> {
  return buildStorefrontPageMetadata(await getPublicSiteSettings(), {
    pathname: giftFinderPath,
    title: 'راهنمای انتخاب هدیه',
    description: 'محصول موجود برای هدیه را با توجه به بودجه، مناسبت و سلیقه پیدا کنید.',
  });
}

export default async function GiftFinderPage({
  searchParams,
}: Readonly<{ searchParams: Promise<StorefrontSearchParams> }>) {
  const slug = giftCollectionSlug((await searchParams).collection);
  const [settings, landing, categories] = await Promise.all([
    getManagedGiftFinder().catch(() => undefined),
    slug ? getPublicCampaignLanding(slug, 1, '', true).catch(() => null) : null,
    getPublicCatalogCategories().catch(() => []),
  ]);
  const listing =
    settings === null
      ? await getPublicFacetedCatalog({
          page: 1,
          sort: 'featured',
          availability: 'in-stock',
          checkoutStockOnly: true,
          minPriceToman: 1,
          pageSize: 1,
        }).catch(() => null)
      : null;
  const options =
    settings?.options ??
    (listing && !listing.invalidFilters ? giftFinderOptions(listing.facets) : null);
  const collection = landing?.active && landing.products.total > 0 ? landing : null;
  return (
    <main
      id="main-content"
      className="mx-auto w-full max-w-[72rem] space-y-7 px-4 py-4 sm:py-7 lg:py-10"
    >
      {settings && !settings.enabled ? (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold">راهنمای انتخاب هدیه</h1>
          <p>راهنمای انتخاب هدیه در حال حاضر در دسترس نیست.</p>
        </div>
      ) : options ? (
        <GiftFinderWizard
          options={{ ...options, category: categoryCards(options, categories) }}
          budgetBands={settings?.budgetBands}
          priorities={settings?.priorities}
        />
      ) : (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold">راهنمای انتخاب هدیه</h1>
          <p role="alert">دریافت گزینه‌های راهنمای هدیه انجام نشد.</p>
          <ButtonLink
            href={slug ? `${giftFinderPath}?collection=${slug}` : giftFinderPath}
            variant="outline"
          >
            تلاش دوباره
          </ButtonLink>
        </div>
      )}
      {collection && (
        <aside className="border-t border-[var(--sf-color-border)] pt-5">
          <ButtonLink href={`/campaigns/${collection.slug}`} variant="outline">
            دیدن {collection.title}
          </ButtonLink>
        </aside>
      )}
    </main>
  );
}
