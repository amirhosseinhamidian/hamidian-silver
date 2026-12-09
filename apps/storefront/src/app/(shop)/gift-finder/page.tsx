import type { Metadata } from 'next';
import Link from 'next/link';

import { GiftFinderWizard } from '@/components/catalog/gift-finder-wizard';
import { GiftFinderEntry } from '@/components/catalog/gift-finder-entry';
import { StorefrontBreadcrumbs } from '@/components/seo/storefront-breadcrumbs';
import { ButtonLink } from '@/components/ui/button';
import { getPublicCampaignLanding } from '@/lib/campaigns/public-campaigns';
import {
  giftCollectionSlug,
  giftEntrySource,
  giftFinderOptions,
  giftFinderPageTitle,
  giftFinderPath,
  giftPresetSlug,
  type GiftFinderOptions,
} from '@/lib/catalog/gift-finder';
import {
  getPublicCatalogCategories,
  getPublicFacetedCatalog,
  type PublicCatalogCategoryPage,
} from '@/lib/catalog/public-catalog';
import { getManagedGiftFinder } from '@/lib/catalog/public-gift-finder-settings';
import {
  buildStorefrontPageMetadata,
  resolveStorefrontCanonicalPath,
  type StorefrontSearchParams,
} from '@/lib/seo/metadata';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

export const dynamic = 'force-dynamic';

const breadcrumbItems = [
  { href: '/', label: 'خانه' },
  { href: giftFinderPath, label: giftFinderPageTitle },
];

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
      categoryId: option.categoryId ?? category?.id,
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

function GiftCatalogLinks({
  categories,
  options,
}: Readonly<{ categories: readonly PublicCatalogCategoryPage[]; options: GiftFinderOptions }>) {
  const enabledSlugs = new Set(options.category.map(({ value }) => value));
  const links = new Map([['/products', 'مشاهده محصولات فروشگاه']]);
  for (const category of categories) {
    if (links.size >= 5) break;
    const count = category.activeSubtreeProductCount ?? category.activeProductCount;
    if (
      !enabledSlugs.has(category.slug) ||
      category.seoNoIndex ||
      category.hasProducts === false ||
      count === 0
    ) {
      continue;
    }
    const href = resolveStorefrontCanonicalPath(
      category.seoCanonicalPath,
      `/categories/${category.slug}`,
    );
    if (!links.has(href)) links.set(href, category.name);
  }

  return (
    <nav
      aria-label="مرور محصولات و دسته‌ها"
      className="border-t border-[var(--sf-color-border)] pt-4 text-sm"
    >
      <ul className="flex flex-wrap items-center gap-x-5 gap-y-3">
        {Array.from(links, ([href, label]) => (
          <li key={href}>
            <Link
              href={href}
              className="underline-offset-4 hover:underline focus-visible:underline"
            >
              {label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}

export async function generateMetadata({
  searchParams,
}: Readonly<{ searchParams: Promise<StorefrontSearchParams> }>): Promise<Metadata> {
  const [siteSettings, giftSettings, query] = await Promise.all([
    getPublicSiteSettings(),
    getManagedGiftFinder().catch(() => null),
    searchParams,
  ]);
  return buildStorefrontPageMetadata(siteSettings, {
    pathname: giftFinderPath,
    searchParams: query,
    seoNoIndex: giftSettings?.enabled !== true,
    title: giftFinderPageTitle,
    description:
      'زیورآلات نقرهٔ موجود را برای هدیه پیدا کنید. گیرنده و مناسبت، بودجه و سبک دلخواه را مشخص کنید تا پیشنهادهای گالری حمیدیان را ببینید.',
  });
}

export default async function GiftFinderPage({
  searchParams,
}: Readonly<{ searchParams: Promise<StorefrontSearchParams> }>) {
  const query = await searchParams;
  const slug = giftCollectionSlug(query.collection);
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
  const presetSlug = giftPresetSlug(query.preset);
  const preset = settings?.presets?.find(({ slug }) => slug === presetSlug);
  const source = giftEntrySource(query.gift_source);
  const entrySource = source === 'direct' && preset ? 'quick-route' : source;
  const openPresetResults = source === 'homepage' && Boolean(preset);
  const routeKey = JSON.stringify(
    openPresetResults ? [slug, presetSlug, source] : [slug, presetSlug],
  );
  const retryQuery = new URLSearchParams();
  if (slug) retryQuery.set('collection', slug);
  if (presetSlug) retryQuery.set('preset', presetSlug);
  if (source !== 'direct') retryQuery.set('gift_source', source);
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
        <>
          <GiftFinderEntry
            key={`${source}:${preset?.slug ?? ''}`}
            source={entrySource}
            preset={preset?.slug}
          />
          <GiftFinderWizard
            key={`wizard:${openPresetResults ? 'results' : 'form'}:${preset?.slug ?? ''}`}
            options={{ ...options, category: categoryCards(options, categories) }}
            budgetBands={settings?.budgetBands}
            priorities={settings?.priorities}
            presets={settings?.presets}
            collection={collection?.slug}
            routeKey={routeKey}
            initialPreset={preset}
            entrySource={entrySource}
            openPresetResults={openPresetResults}
            breadcrumbs={
              <StorefrontBreadcrumbs
                items={breadcrumbItems}
                className="text-[var(--sf-color-muted)]"
              />
            }
            catalogLinks={<GiftCatalogLinks categories={categories} options={options} />}
            initialChoices={
              preset && {
                recipient: preset.recipient,
                occasion: preset.occasion,
                categories: preset.category ? [preset.category] : undefined,
                styles: preset.style ? [preset.style] : undefined,
              }
            }
          />
        </>
      ) : (
        <div className="space-y-3">
          <h1 className="text-2xl font-bold">راهنمای انتخاب هدیه</h1>
          <p role="alert">دریافت گزینه‌های راهنمای هدیه انجام نشد.</p>
          <ButtonLink
            href={retryQuery.size ? `${giftFinderPath}?${retryQuery}` : giftFinderPath}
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
