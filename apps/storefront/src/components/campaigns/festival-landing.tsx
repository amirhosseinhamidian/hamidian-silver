'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FiChevronLeft, FiClock } from 'react-icons/fi';
import { useEffect, useRef, type CSSProperties, type ReactNode } from 'react';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { CampaignArtwork } from '@/components/home/campaign-artwork';
import { HomepageHero } from '@/components/home/homepage-hero';
import { Countdown } from '@/components/layout/storefront-announcement';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { campaignPageHref } from '@/lib/campaigns/campaign-filters';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import { refreshCampaignRoute } from '@/lib/campaigns/refresh-campaign-route';

type Design = components['schemas']['PublicFestivalDesignDto'];
type Section = components['schemas']['PublicFestivalSectionDto'];

function FestivalSectionContent({
  section,
  pathname,
  productFallbackPath,
  preview,
}: {
  section: Section;
  pathname: string;
  productFallbackPath?: Design['productFallbackPath'];
  preview: boolean;
}) {
  if (section.categories?.length) {
    return (
      <ul
        className={
          section.layout === 'STRIP'
            ? 'grid snap-x auto-cols-[minmax(8rem,38%)] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain p-1 md:auto-cols-[23%]'
            : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4'
        }
      >
        {section.categories.map(({ name, slug, media }) => (
          <li key={slug} className="min-w-0 snap-start">
            <Link
              prefetch={preview ? false : undefined}
              href={
                productFallbackPath
                  ? `/categories/${encodeURIComponent(slug)}`
                  : `${campaignPageHref(pathname, { scopeCategory: slug })}#campaign-products`
              }
              className="group flex h-full flex-col overflow-hidden rounded-xl border border-current/15 bg-[var(--sf-color-surface)] hover:border-current/50 focus-visible:outline-2 focus-visible:outline-offset-2 lg:flex-row-reverse"
            >
              {media?.url && (
                <span className="relative block aspect-[4/3] w-full overflow-hidden lg:aspect-square lg:w-[44%]">
                  <CatalogMedia
                    media={{ ...media, altText: '', width: null, height: null }}
                    alt=""
                    sizes="(min-width: 1024px) 11vw, (min-width: 640px) 32vw, 48vw"
                  />
                </span>
              )}
              <span className="flex min-h-11 flex-1 items-center justify-between gap-1 px-2.5 py-2 text-sm font-semibold [overflow-wrap:anywhere] sm:px-3">
                {name}
                <FiChevronLeft aria-hidden="true" className="shrink-0" />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    );
  }

  const productGrid = section.products?.length ? (
    <ul
      className={
        section.layout === 'STRIP'
          ? 'grid snap-x auto-cols-[minmax(9rem,47%)] grid-flow-col gap-3 overflow-x-auto overscroll-x-contain p-1 md:auto-cols-[24%] [&>li]:snap-start'
          : 'grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-4'
      }
    >
      {section.products.map((product) => (
        <CatalogProductCard
          key={product.id}
          product={product}
          variant="festival"
          preview={preview}
        />
      ))}
    </ul>
  ) : null;

  if (section.entries?.length) {
    if (section.kind === 'FAQ') {
      return (
        <div className={section.layout === 'STRIP' ? 'grid gap-2 sm:grid-cols-2' : 'space-y-2'}>
          {section.entries.map(({ title, body }, index) => (
            <details
              key={index}
              className="rounded-lg border border-current/20 bg-[var(--sf-color-surface)] p-4"
            >
              <summary className="cursor-pointer font-medium">{title}</summary>
              <p className="mt-3 whitespace-pre-line text-sm leading-7">{body}</p>
            </details>
          ))}
        </div>
      );
    }
    return (
      <div className="space-y-4">
        {productGrid}
        <ul
          className={
            section.layout === 'STRIP'
              ? 'flex flex-wrap gap-3'
              : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-3'
          }
        >
          {section.entries.map(({ title, body, maxPriceToman, actionPath }, index) => (
            <li
              key={index}
              className="rounded-lg border border-current/20 bg-[var(--sf-color-surface)] p-4"
            >
              {section.kind === 'BUDGET' && maxPriceToman ? (
                <Link
                  prefetch={preview ? false : undefined}
                  href={
                    productFallbackPath
                      ? `${productFallbackPath}?maxPriceToman=${maxPriceToman}`
                      : `${campaignPageHref(pathname, { maxPriceToman })}#campaign-products`
                  }
                  className="font-semibold underline underline-offset-4"
                >
                  {title} · تا {formatTomanPrice(maxPriceToman)}
                </Link>
              ) : section.kind === 'OFFERS' && actionPath ? (
                <Link
                  href={actionPath}
                  prefetch={preview ? false : undefined}
                  className="font-semibold underline underline-offset-4"
                >
                  {title}
                </Link>
              ) : (
                <h3 className="font-semibold">{title}</h3>
              )}
              {body && <p className="mt-2 whitespace-pre-line text-sm leading-7">{body}</p>}
            </li>
          ))}
        </ul>
      </div>
    );
  }
  return productGrid;
}

export function FestivalLanding({
  design,
  campaignId,
  publicationVersion,
  endsAt,
  initialSeconds,
  title,
  story,
  pathname,
  children,
  recommendations,
  preview = false,
  previewSelection,
  breadcrumbs,
}: {
  design: Design;
  campaignId: string;
  publicationVersion?: number;
  endsAt: string;
  initialSeconds: number;
  title: string;
  story: string;
  pathname: string;
  children?: ReactNode;
  recommendations?: ReactNode;
  breadcrumbs?: ReactNode;
  preview?: boolean;
  previewSelection?: { sectionId: string; onSelect: (id: string) => void };
}) {
  const visible = useCampaignVisibility(
    preview ? undefined : campaignId,
    preview ? undefined : endsAt,
    preview ? undefined : publicationVersion,
  );
  const router = useRouter();
  const refreshRequested = useRef('');
  useEffect(() => {
    if (preview || visible) {
      refreshRequested.current = '';
      return;
    }
    const key = `${campaignId}:${publicationVersion ?? ''}:${endsAt}`;
    if (refreshRequested.current === key) return;
    refreshRequested.current = key;
    refreshCampaignRoute(() => router.refresh());
  }, [campaignId, endsAt, preview, publicationVersion, router, visible]);
  const refreshAt = design.refreshAt;
  useEffect(() => {
    if (preview || !visible || !refreshAt) return;
    const change = Date.parse(refreshAt);
    if (!Number.isFinite(change)) return;
    let timer: number;
    function schedule() {
      const delay = change - Date.now();
      if (delay <= 0) refreshCampaignRoute(() => router.refresh());
      else timer = window.setTimeout(schedule, Math.min(delay, 2_147_483_647));
    }
    timer = window.setTimeout(schedule, Math.min(Math.max(change - Date.now(), 0), 2_147_483_647));
    return () => window.clearTimeout(timer);
  }, [preview, refreshAt, router, visible]);
  const { theme } = design;
  const { card } = theme;
  const hero = design.sections.find(({ kind }) => kind === 'HERO');
  const hasIntro = design.sections.some(({ kind, empty }) => kind === 'INTRO' && !empty);
  const slides = hero?.slides?.filter((slide) => slide.media?.url) ?? [];
  const pattern =
    theme.decoration === 'DOTS'
      ? `radial-gradient(circle, ${theme.accent}24 1px, transparent 1px)`
      : theme.decoration === 'LINES'
        ? `repeating-linear-gradient(135deg, transparent 0 22px, ${theme.accent}18 22px 23px)`
        : undefined;
  const style = {
    '--sf-color-canvas': theme.background,
    '--sf-color-surface': theme.surface,
    '--sf-color-ink': theme.foreground,
    '--sf-color-subtle': theme.foreground,
    '--sf-color-muted': theme.foreground,
    '--sf-color-inverse': theme.background,
    '--festival-card-surface': card?.surface ?? theme.surface,
    '--festival-card-border': card?.border ?? theme.accent,
    '--festival-card-discount': card?.discount,
    '--festival-card-tag': card?.tag,
    '--festival-card-price': card?.price,
    '--festival-card-quota': card?.quota,
    '--festival-card-action': card?.action,
    color: theme.foreground,
    backgroundColor: theme.background,
    backgroundImage: [
      pattern,
      theme.gradient
        ? `linear-gradient(180deg in srgb, ${theme.gradient}, transparent 40%)`
        : undefined,
    ]
      .filter(Boolean)
      .join(', '),
    backgroundSize: theme.decoration === 'DOTS' ? '18px 18px, 100% 100%' : undefined,
  } as CSSProperties;

  if (!visible) {
    return (
      <main id="main-content" className="sf-container space-y-5 py-12">
        <h1 className="text-3xl">{title}</h1>
        <p>این کمپین در حال حاضر فعال نیست.</p>
        <Link href="/products" className="underline">
          مشاهدهٔ فروشگاه
        </Link>
      </main>
    );
  }

  const heading = (
    <div className="sf-container py-7">
      {breadcrumbs}
      {slides.length === 0 && <h1 className="my-4 text-3xl font-medium sm:text-5xl">{title}</h1>}
      {!hasIntro && <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-8">{story}</p>}
    </div>
  );

  return (
    <main
      id="main-content"
      style={style}
      className={
        previewSelection
          ? 'min-h-[35vh] pb-16 [&_[data-festival-preview-selected]]:outline-2 [&_[data-festival-preview-selected]]:-outline-offset-2'
          : 'min-h-[35vh] pb-16'
      }
      data-festival-card-density={card?.density === 'COMPACT' ? 'compact' : undefined}
      data-festival-card-shadow={card?.shadow === 'SOFT' ? 'soft' : undefined}
      data-festival-card-hover={card?.hoverEmphasis !== false ? 'emphasis' : 'quiet'}
      data-festival-card-description={card?.showDescription === false ? 'hidden' : undefined}
    >
      {slides.length === 0 && heading}
      {design.sections.map((section) => {
        const key = section.id ?? section.kind.toLowerCase();
        const all = section.kind === 'PRODUCTS';
        const id = all ? 'campaign-products' : `festival-section-${key}`;
        const activeSelection = previewSelection?.sectionId === key;
        const selectionAttributes = previewSelection
          ? {
              'data-festival-preview-section': key,
              'data-festival-preview-selected': activeSelection || undefined,
            }
          : {};
        const selectSection = previewSelection && (
          <button
            type="button"
            aria-label={`انتخاب بخش «${section.title}» در پنل`}
            aria-pressed={activeSelection}
            onClick={() => previewSelection.onSelect(key)}
            className="m-2 min-h-9 rounded border border-current bg-[var(--sf-color-surface)] px-2 text-sm focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            {activeSelection ? 'بخش انتخاب‌شده در پنل' : 'انتخاب بخش در پنل'}
          </button>
        );
        if (section.empty) {
          return preview ? (
            <section key={key} className="sf-container scroll-mt-24 py-5" {...selectionAttributes}>
              {selectSection}
              <h2>{section.title}</h2>
              <p className="text-sm">این بخش هنوز محتوای واجد شرایط ندارد.</p>
            </section>
          ) : null;
        }
        if (section.kind === 'HERO') {
          if (!slides.length) return null;
          return (
            <div
              key={key}
              id={id}
              className="sf-container scroll-mt-24 pt-3 sm:pt-5"
              {...selectionAttributes}
            >
              {selectSection}
              <HomepageHero
                preview={preview}
                compact
                preload={!preview}
                autoPlay={theme.motion === 'SOFT'}
                fallbackTitle={title}
                label={section.title}
                slides={slides.map((slide) => ({
                  title: slide.title,
                  subtitle: slide.subtitle ?? null,
                  actionLabel:
                    slide.showAction === false ? null : (slide.actionLabel ?? 'محصولات جشنواره'),
                  actionHref:
                    slide.showAction === false ? null : (slide.actionPath ?? '#campaign-products'),
                  overlay: slide.overlay,
                  showText: slide.showText,
                  contentColor: '#ffffff',
                  media: slide.media,
                  mobileMedia: slide.mobileMedia,
                  festivalArtwork: slide,
                }))}
              />
              {(breadcrumbs || !hasIntro) && (
                <div className="pt-4">
                  {breadcrumbs}
                  {!hasIntro && (
                    <p className="mt-2 max-w-3xl whitespace-pre-line text-sm leading-7 [overflow-wrap:anywhere]">
                      {story}
                    </p>
                  )}
                </div>
              )}
            </div>
          );
        }
        if (section.kind === 'COUNTDOWN') {
          const deadline = section.countdownEndsAt ?? endsAt;
          const seconds = Math.max(
            0,
            initialSeconds + Math.ceil((Date.parse(deadline) - Date.parse(endsAt)) / 1000),
          );
          return (
            <aside
              key={key}
              id={id}
              {...selectionAttributes}
              aria-label={section.title}
              className="sf-container scroll-mt-24 pt-4"
            >
              <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-current/15 bg-[var(--sf-color-surface)] px-3 py-3 text-center sm:flex-row sm:flex-wrap sm:gap-x-5 sm:px-5 sm:py-4">
                {selectSection}
                <span className="flex items-center justify-center gap-2 text-sm font-semibold [overflow-wrap:anywhere] sm:text-base">
                  <FiClock
                    aria-hidden="true"
                    className="size-5 shrink-0"
                    style={{ color: theme.accent }}
                  />
                  {section.title}
                </span>
                {seconds > 0 ? (
                  <Countdown
                    key={`${deadline}:${seconds}`}
                    tiles
                    simulate={preview}
                    announcement={{
                      enabled: true,
                      message: title,
                      countdown: { mode: 'deadline', endsAt: deadline },
                    }}
                    initialSeconds={seconds}
                  />
                ) : (
                  <span>مهلت کمپین به پایان رسیده است.</span>
                )}
                <Link
                  prefetch={preview ? false : undefined}
                  href="#campaign-products"
                  className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold underline underline-offset-4"
                >
                  محصولات جشنواره
                  <FiChevronLeft aria-hidden="true" />
                </Link>
              </div>
            </aside>
          );
        }
        const hasArtwork = Boolean(
          section.artwork?.media?.url ||
          section.artwork?.mobileMedia?.url ||
          section.artwork?.stillMedia?.url,
        );
        if (
          !all &&
          !section.description &&
          !hasArtwork &&
          !section.products?.length &&
          !section.entries?.length &&
          !section.categories?.length
        ) {
          return preview ? (
            <section key={key} className="sf-container scroll-mt-24 py-5" {...selectionAttributes}>
              {selectSection}
              <h2>{section.title}</h2>
              <p className="text-sm">این بخش هنوز محتوای واجد شرایط ندارد.</p>
            </section>
          ) : null;
        }
        return (
          <section
            key={key}
            id={id}
            className="sf-container scroll-mt-24 pt-8 sm:pt-11"
            {...selectionAttributes}
          >
            {selectSection}
            <div
              className={
                section.highlighted
                  ? 'rounded-2xl border border-current/10 bg-[var(--sf-color-surface)] p-3 sm:p-6'
                  : undefined
              }
            >
              <h2 className="mb-4 flex items-center justify-center gap-2 text-center text-xl font-semibold [overflow-wrap:anywhere] sm:justify-start sm:gap-3 sm:text-start sm:text-3xl">
                <span
                  aria-hidden="true"
                  className="h-px w-5 shrink-0 sm:order-last sm:w-9"
                  style={{ backgroundColor: theme.accent }}
                />
                {section.title}
                <span
                  aria-hidden="true"
                  className="h-px w-5 shrink-0 sm:hidden"
                  style={{ backgroundColor: theme.accent }}
                />
              </h2>
              {section.description && (
                <p className="mx-auto mb-4 max-w-3xl whitespace-pre-line text-center text-sm leading-8 [overflow-wrap:anywhere] sm:mx-0 sm:text-start">
                  {section.description}
                </p>
              )}
              {section.artwork && hasArtwork && (
                <CampaignArtwork
                  key={[
                    section.artwork.media?.id,
                    section.artwork.mobileMedia?.id,
                    section.artwork.stillMedia?.id,
                  ].join(':')}
                  artwork={section.artwork}
                  className="relative mb-5 aspect-[4/3] overflow-hidden rounded-lg sm:aspect-[3/1]"
                  sizes="100vw"
                />
              )}
              {all ? (
                children
              ) : (
                <FestivalSectionContent
                  section={section}
                  pathname={pathname}
                  productFallbackPath={design.productFallbackPath}
                  preview={preview}
                />
              )}
            </div>
          </section>
        );
      })}
      {design.productFallbackPath && (
        <section
          id="campaign-products"
          aria-label="محصولات فروشگاه"
          className="sf-container scroll-mt-24 pt-10"
        >
          <Link
            href={design.productFallbackPath}
            prefetch={preview ? false : undefined}
            className="inline-flex min-h-11 items-center rounded-md border border-current px-4 font-medium"
          >
            مشاهدهٔ فهرست محصولات فروشگاه
          </Link>
        </section>
      )}
      {recommendations && <div className="sf-container">{recommendations}</div>}
    </main>
  );
}
