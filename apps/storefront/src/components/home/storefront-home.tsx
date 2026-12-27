import Link from 'next/link';
import { FiCheckCircle, FiCreditCard, FiPackage, FiShield } from 'react-icons/fi';

import { GuideArticleCard } from '@/components/guide/guide-article-card';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { HomepageHero } from '@/components/home/homepage-hero';
import { HomepageFestivalHero } from '@/components/home/homepage-festival-hero';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';
import { HomepageGiftFinder } from '@/components/home/homepage-gift-finder';
import { HomepageGiftFinderSection } from '@/components/home/homepage-gift-finder-section';
import { HomepageGiftIdeas } from '@/components/home/homepage-gift-ideas';
import { parsePublicGuideArticleSummaries } from '@/lib/guide/public-guide';
import type {
  PublicHomepage,
  PublicHomepageFeaturedCategory,
  PublicHomepageGiftFinder,
} from '@/lib/home/public-homepage';

type StorefrontHomeProps = Readonly<{
  homepage: PublicHomepage;
  festivalSlide?: PublicCampaignBanner | null;
}>;

function SectionHeading({
  id,
  title,
  href,
  compact = false,
}: Readonly<{ id?: string; title: string; href?: string; compact?: boolean }>) {
  return (
    <div
      className={`flex items-end justify-between gap-4 ${compact ? 'mb-3 sm:mb-5' : 'mb-8 sm:mb-10'}`}
    >
      <h2 id={id} className="text-lg font-medium sm:text-3xl">
        {title}
      </h2>
      {href ? (
        <Link
          href={href}
          className="text-sm text-[var(--sf-color-muted)] hover:text-[var(--sf-color-ink)]"
        >
          مشاهده همه
        </Link>
      ) : null}
    </div>
  );
}

function GiftIdeas({ presets }: Readonly<{ presets: PublicHomepageGiftFinder['presets'] }>) {
  if (!presets.length) return null;
  return (
    <section aria-labelledby="homepage-gift-ideas-title" className="mt-5 sm:mt-6">
      <SectionHeading id="homepage-gift-ideas-title" title="ایده‌هایی برای انتخاب هدیه" compact />
      <HomepageGiftIdeas presets={presets} />
    </section>
  );
}

function CategoryPair({ categories }: Readonly<{ categories: PublicHomepageFeaturedCategory[] }>) {
  if (categories.length === 0) return null;

  return (
    <section aria-label="دسته‌بندی‌های منتخب" className="sf-container py-[var(--sf-section-space)]">
      <ul className="grid gap-8 md:grid-cols-2 md:gap-5">
        {categories.map((category) => (
          <li key={category.id}>
            <Link href={`/categories/${category.slug}`} className="group block">
              <div className="aspect-[4/3] overflow-hidden bg-[var(--sf-color-surface)]">
                <CatalogMedia
                  media={category.featuredImage ?? category.image}
                  alt={category.name}
                  sizes="(min-width: 768px) 50vw, 100vw"
                  imageClassName="object-cover transition-transform duration-700 ease-out group-hover:scale-[1.03]"
                />
              </div>
              <div className="pt-5 text-center">
                <h2 className="text-xl font-medium sm:text-2xl">{category.name}</h2>
                {category.description ? (
                  <p className="mt-2 line-clamp-2 text-sm leading-7 text-[var(--sf-color-muted)]">
                    {category.description}
                  </p>
                ) : null}
                <span className="mt-4 inline-flex border-b border-[var(--sf-color-ink)] pb-1 text-sm font-medium transition-colors group-hover:border-[var(--sf-color-muted)] group-hover:text-[var(--sf-color-muted)]">
                  مشاهده محصولات
                </span>
              </div>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function StorefrontHome({ homepage, festivalSlide }: StorefrontHomeProps) {
  const firstCategories = homepage.featuredCategories.filter(({ priority }) => priority <= 2);
  const lastCategories = homepage.featuredCategories.filter(
    ({ priority }) => priority >= 3 && priority <= 4,
  );
  const benefits = [
    {
      title: 'انتخاب شفاف',
      description: 'جزئیات کامل محصول و قیمت پیش از خرید',
      Icon: FiCheckCircle,
    },
    { title: 'پرداخت امن', description: 'پرداخت آنلاین از مسیر امن بانکی', Icon: FiCreditCard },
    { title: 'پیگیری سفارش', description: 'مشاهده وضعیت سفارش از حساب کاربری', Icon: FiPackage },
    { title: 'ضمانت کیفیت', description: 'کنترل کیفیت دقیق پیش از ارسال', Icon: FiShield },
  ];
  const featuredBrands = homepage.featuredBrands.slice(0, 4);
  const articles =
    parsePublicGuideArticleSummaries(
      homepage.guideArticles?.filter(({ status }) => status === 'PUBLISHED').slice(0, 3),
    ) ?? [];

  return (
    <main id="main-content">
      <HomepageFestivalHero primarySlides={homepage.primaryHeroSlides} festival={festivalSlide} />

      <section
        aria-labelledby="new-products-title"
        className="sf-container py-[var(--sf-section-space)]"
      >
        <SectionHeading id="new-products-title" title="جدیدترین محصولات" href="/products" />
        <ul className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4 lg:gap-4">
          {homepage.newProducts.map((product) => (
            <CatalogProductCard key={product.id} product={product} badge="جدید" />
          ))}
        </ul>
      </section>

      <CategoryPair categories={firstCategories} />

      {homepage.giftFinderIntro?.enabled && (
        <HomepageGiftFinderSection>
          <HomepageGiftFinder intro={homepage.giftFinderIntro} />
          <GiftIdeas presets={homepage.giftFinderIntro.presets} />
        </HomepageGiftFinderSection>
      )}

      {homepage.popularProducts.length > 0 ? (
        <section
          aria-labelledby="popular-products-title"
          className="sf-container py-[var(--sf-section-space)]"
        >
          <SectionHeading id="popular-products-title" title="محبوب‌ترین محصولات" href="/products" />
          <ul className="grid grid-cols-2 gap-x-2 gap-y-8 lg:grid-cols-4 lg:gap-4">
            {homepage.popularProducts.map((product) => (
              <CatalogProductCard key={product.id} product={product} />
            ))}
          </ul>
        </section>
      ) : null}

      {featuredBrands.length > 0 ? (
        <section
          aria-labelledby="brands-title"
          className="sf-container py-[var(--sf-section-space)]"
        >
          <SectionHeading id="brands-title" title="برندها" href="/brands" />
          <ul className="grid grid-cols-4 gap-x-2 gap-y-6 sm:gap-x-4 sm:gap-y-10">
            {featuredBrands.map((brand) => (
              <li key={brand.id}>
                <Link href={`/brands/${brand.slug}`} className="group block text-center">
                  <div className="mx-auto aspect-[4/3] w-full max-w-20 overflow-hidden sm:max-w-40">
                    <CatalogMedia
                      media={brand.image}
                      alt={brand.name}
                      sizes="160px"
                      imageClassName="object-contain grayscale transition duration-500 ease-out group-hover:scale-105 group-hover:grayscale-0"
                    />
                  </div>
                  <h3 className="mt-2 text-xs font-medium sm:mt-4 sm:text-base">{brand.name}</h3>
                  {brand.originCountry ? (
                    <p className="mt-1 text-[0.625rem] text-[var(--sf-color-muted)] sm:text-xs">
                      برند {brand.originCountry.name}
                    </p>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {homepage.manufacturerCountriesEnabled && homepage.manufacturerCountries.length > 0 ? (
        <section aria-label="کشورهای سازنده" className="sf-container py-[var(--sf-section-space)]">
          <SectionHeading title="کشورهای سازنده" />
          <ul className="grid grid-cols-2 gap-x-4 gap-y-8 sm:grid-cols-4 lg:grid-cols-8">
            {homepage.manufacturerCountries.map((country) => (
              <li key={country.id}>
                <Link
                  href={`/products?country=${encodeURIComponent(country.slug)}`}
                  className="group block text-center"
                >
                  <div className="mx-auto aspect-square w-full overflow-hidden rounded-full bg-[var(--sf-color-surface)]">
                    <CatalogMedia
                      media={country.image}
                      alt={country.name}
                      sizes="(min-width: 1024px) 12.5vw, (min-width: 640px) 25vw, 50vw"
                      imageClassName="object-cover transition-transform duration-500 ease-out group-hover:scale-105"
                    />
                  </div>
                  <h3 className="mt-4 text-sm font-medium">{country.name}</h3>
                  <span className="mt-1 block text-xs text-[var(--sf-color-muted)]">
                    مشاهده محصولات
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {homepage.secondaryHero ? (
        <HomepageHero
          slides={[homepage.secondaryHero]}
          label="تصویر ویژه فروشگاه"
          headingLevel={2}
          compact
        />
      ) : null}

      <CategoryPair categories={lastCategories} />

      <section
        aria-labelledby="benefits-title"
        className="border-t border-[var(--sf-color-border)]"
      >
        <h2 id="benefits-title" className="sr-only">
          مزیت‌های خرید
        </h2>
        <ul className="sf-container grid gap-px py-[var(--sf-section-space)] sm:grid-cols-2 lg:grid-cols-4">
          {benefits.map(({ title, description, Icon }) => (
            <li key={title} className="flex flex-col items-center px-6 py-8 text-center">
              <Icon aria-hidden="true" className="size-8 stroke-[1.25]" />
              <h3 className="mt-5 text-base font-medium">{title}</h3>
              <p className="mt-2 text-xs leading-6 text-[var(--sf-color-muted)]">{description}</p>
            </li>
          ))}
        </ul>
      </section>
      {articles.length > 0 && (
        <section
          aria-labelledby="homepage-guide-title"
          className="sf-container py-[var(--sf-section-space)]"
        >
          <div className="mb-6 flex flex-wrap items-baseline justify-between gap-3">
            <h2 id="homepage-guide-title" className="text-xl font-medium sm:text-3xl">
              دانستنی‌ها
            </h2>
            <Link href="/guide" className="text-sm underline underline-offset-4">
              مشاهدهٔ همهٔ دانستنی‌ها
            </Link>
          </div>
          <ul className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {articles.map((article) => (
              <li key={article.id} className="min-w-0">
                <GuideArticleCard article={article} headingLevel={3} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
