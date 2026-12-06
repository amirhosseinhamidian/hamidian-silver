import type { Metadata } from 'next';

import { GiftFinderWizard } from '@/components/catalog/gift-finder-wizard';
import { ButtonLink } from '@/components/ui/button';
import { getPublicCampaignLanding } from '@/lib/campaigns/public-campaigns';
import { giftCollectionSlug, giftFinderOptions, giftFinderPath } from '@/lib/catalog/gift-finder';
import { getPublicFacetedCatalog } from '@/lib/catalog/public-catalog';
import { getManagedGiftFinder } from '@/lib/catalog/public-gift-finder-settings';
import { buildStorefrontPageMetadata, type StorefrontSearchParams } from '@/lib/seo/metadata';
import { getPublicSiteSettings } from '@/lib/site-settings/public-site-settings';

export const dynamic = 'force-dynamic';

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
  const [settings, landing] = await Promise.all([
    getManagedGiftFinder().catch(() => undefined),
    slug ? getPublicCampaignLanding(slug, 1, '', true).catch(() => null) : null,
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
    <main id="main-content" className="sf-container space-y-8 py-[var(--sf-section-space)]">
      <header className="max-w-2xl space-y-3">
        <h1 className="text-3xl font-medium sm:text-5xl">راهنمای انتخاب هدیه</h1>
        <p className="text-sm leading-7 text-[var(--sf-color-muted)]">
          بودجه و ترجیحاتتان را وارد کنید تا محصولات قابل خرید را ببینید.
        </p>
      </header>
      {settings && !settings.enabled ? (
        <p>راهنمای انتخاب هدیه در حال حاضر در دسترس نیست.</p>
      ) : options ? (
        <GiftFinderWizard
          options={options}
          budgetBands={settings?.budgetBands}
          priorities={settings?.priorities}
        />
      ) : (
        <div className="space-y-3">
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
