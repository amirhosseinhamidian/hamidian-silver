'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { FiChevronLeft, FiChevronRight } from 'react-icons/fi';

import { CampaignArtwork, type FestivalArtwork } from './campaign-artwork';
import { campaignPlacementMotion } from '@/components/layout/campaign-placement-motion';
import { ResponsiveHeroImage } from '@/components/media/responsive-hero-image';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';
import type { PublicHomepageHeroSlide } from '@/lib/home/public-homepage';

export type HomepageSlide = Pick<
  PublicHomepageHeroSlide,
  'title' | 'subtitle' | 'actionLabel' | 'actionHref' | 'contentColor'
> & {
  media: Pick<NonNullable<FestivalArtwork['media']>, 'url' | 'altText'> | null;
  mobileMedia?: Pick<NonNullable<FestivalArtwork['media']>, 'url' | 'altText'> | null;
  festivalArtwork?: FestivalArtwork;
  overlay?: 'NONE' | 'SOFT' | 'STRONG';
  showText?: boolean;
  background?: string;
  textBackground?: string;
  actionStyle?: 'LINK' | 'SOLID' | 'OUTLINE';
  motion?: NonNullable<PublicCampaignBanner['display']>['motion'];
};

type HomepageHeroProps = Readonly<{
  slides: HomepageSlide[];
  autoPlay?: boolean;
  label: string;
  compact?: boolean;
  preload?: boolean;
  headingLevel?: 1 | 2;
  fallbackTitle?: string;
  preview?: boolean;
}>;

function HeroAction({
  href,
  label,
  preview,
  compact,
  appearance,
}: Readonly<{
  href: string;
  label: string;
  preview: boolean;
  compact: boolean;
  appearance?: HomepageSlide['actionStyle'];
}>) {
  const className =
    appearance === 'LINK'
      ? 'inline-flex min-h-11 items-center justify-center px-2 text-sm font-semibold underline underline-offset-4'
      : appearance === 'SOLID' || (compact && !appearance)
        ? 'inline-flex min-h-11 items-center justify-center rounded-full bg-white px-5 py-2 text-sm font-semibold text-black transition-colors hover:bg-white/85'
        : 'inline-flex min-h-11 items-center justify-center border border-current px-7 text-sm font-medium text-current transition-opacity hover:opacity-75';

  return (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#') ? (
    <Link href={href} prefetch={preview ? false : undefined} className={className}>
      {label}
    </Link>
  ) : (
    <a href={href} target="_blank" rel="noreferrer" className={className}>
      {label}
    </a>
  );
}

export function HomepageHero({
  slides,
  autoPlay = true,
  label,
  compact = false,
  preload = false,
  headingLevel = 1,
  fallbackTitle,
  preview = false,
}: HomepageHeroProps) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const hasSlider = slides.length > 1;
  const activeSlide = slides[activeIndex] ?? slides[0];
  const Heading = headingLevel === 1 ? 'h1' : 'h2';

  useEffect(() => {
    if (!autoPlay || !hasSlider || paused) return;
    const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    let timer: number | undefined;
    function updateRotation() {
      window.clearInterval(timer);
      if (!reducedMotion?.matches && document.visibilityState !== 'hidden') {
        timer = window.setInterval(() => {
          setActiveIndex((current) => (current + 1) % slides.length);
        }, 6000);
      }
    }
    updateRotation();
    reducedMotion?.addEventListener('change', updateRotation);
    document.addEventListener('visibilitychange', updateRotation);
    return () => {
      window.clearInterval(timer);
      reducedMotion?.removeEventListener('change', updateRotation);
      document.removeEventListener('visibilitychange', updateRotation);
    };
  }, [autoPlay, hasSlider, paused, slides.length]);

  if (!activeSlide) {
    return (
      <section
        aria-label={label}
        className="flex min-h-[calc(100svh-5rem)] items-center justify-center bg-[var(--sf-color-surface)] px-6 text-center"
      >
        <div>
          <p className="text-xs tracking-[0.24em] text-[var(--sf-color-muted)]" dir="ltr">
            HAMIDIAN SILVER
          </p>
          <Heading className="mt-5 text-[clamp(2.5rem,6vw,5.5rem)] font-normal">
            {fallbackTitle?.trim() || 'گالری حمیدیان'}
          </Heading>
          <Link
            href="/products"
            prefetch={preview ? false : undefined}
            className="mt-8 inline-flex min-h-11 items-center border border-[var(--sf-color-ink)] px-7 text-sm"
          >
            مشاهده محصولات
          </Link>
        </div>
      </section>
    );
  }

  const headingText = activeSlide.title?.trim() || fallbackTitle?.trim() || null;
  const showText = activeSlide.showText !== false;
  const showAction = activeSlide.actionLabel && activeSlide.actionHref;
  const showCopy = (showText && (headingText || activeSlide.subtitle)) || showAction;

  return (
    <section
      aria-label={label}
      aria-roledescription={hasSlider ? 'carousel' : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      style={{ color: activeSlide.contentColor, background: activeSlide.background }}
      className={`relative isolate overflow-hidden bg-black ${
        compact
          ? 'flex min-h-[clamp(22rem,102vw,29rem)] items-end rounded-2xl sm:min-h-[clamp(20rem,31vw,36rem)] sm:items-center'
          : 'min-h-[calc(100svh-5rem)]'
      }`}
    >
      {activeSlide.festivalArtwork ? (
        <CampaignArtwork
          key={[
            activeIndex,
            activeSlide.festivalArtwork.media?.url,
            activeSlide.festivalArtwork.mobileMedia?.url,
            activeSlide.festivalArtwork.stillMedia?.url,
          ].join(':')}
          artwork={activeSlide.festivalArtwork}
          sizes="100vw"
          className="absolute inset-0"
          preload={preload && activeIndex === 0}
          overlay={activeSlide.overlay ?? (compact ? 'SOFT' : undefined)}
        />
      ) : (
        slides.map((slide, index) =>
          slide.media?.url ? (
            <ResponsiveHeroImage
              key={`${slide.media.url}-${slide.mobileMedia?.url ?? ''}-${index}`}
              desktopSrc={slide.media.url}
              mobileSrc={slide.mobileMedia?.url}
              alt={slide.media.altText ?? slide.title ?? ''}
              preload={preload && index === 0}
              ariaHidden={index !== activeIndex}
              className={`object-cover transition-opacity duration-700 motion-reduce:transition-none ${index === activeIndex ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
            />
          ) : null,
        )
      )}
      {!compact && !activeSlide.festivalArtwork && (
        <div className="pointer-events-none absolute inset-0 -z-0 bg-gradient-to-t from-black/60 via-black/5 to-black/10" />
      )}
      {!showText && headingText && <Heading className="sr-only">{headingText}</Heading>}

      {showCopy ? (
        <div
          style={{ backgroundColor: activeSlide.textBackground }}
          className={`${
            compact
              ? 'relative z-10 flex w-full flex-col items-center gap-3 px-12 pb-14 pt-24 text-center sm:max-w-[58%] sm:items-start sm:px-16 sm:py-12 sm:text-start lg:px-20'
              : 'absolute inset-x-0 bottom-[10%] z-10 mx-auto flex max-w-3xl flex-col items-center px-6 text-center'
          } ${campaignPlacementMotion(activeSlide.motion)}`}
        >
          {showText && headingText ? (
            <Heading
              className={
                compact
                  ? 'max-w-full text-[clamp(1.75rem,4vw,3.8rem)] leading-tight font-semibold [overflow-wrap:anywhere] drop-shadow-md'
                  : 'max-w-full text-[clamp(2rem,5vw,4.75rem)] leading-tight font-normal [overflow-wrap:anywhere] drop-shadow-sm'
              }
            >
              {headingText}
            </Heading>
          ) : null}
          {showText && activeSlide.subtitle ? (
            <p
              className={
                compact
                  ? 'max-w-full text-sm leading-7 [overflow-wrap:anywhere] drop-shadow-md lg:text-base'
                  : 'mt-4 max-w-full text-sm leading-7 opacity-90 [overflow-wrap:anywhere] sm:text-lg'
              }
            >
              {activeSlide.subtitle}
            </p>
          ) : null}
          {activeSlide.actionLabel && activeSlide.actionHref ? (
            <div className={compact ? 'mt-1' : 'mt-7'}>
              <HeroAction
                href={activeSlide.actionHref}
                label={activeSlide.actionLabel}
                preview={preview}
                compact={compact}
                appearance={activeSlide.actionStyle}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {hasSlider ? (
        <>
          <button
            type="button"
            aria-label="اسلاید قبلی"
            onClick={() =>
              setActiveIndex((current) => (current - 1 + slides.length) % slides.length)
            }
            className={
              compact
                ? 'absolute start-2 top-[36%] z-20 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/80 sm:top-1/2'
                : 'absolute start-4 top-1/2 z-20 flex size-11 -translate-y-1/2 items-center justify-center border border-current bg-black/15 opacity-70 transition-[background-color,opacity] hover:bg-black/40 hover:opacity-100 sm:start-8'
            }
          >
            <FiChevronRight aria-hidden="true" className="size-6" />
          </button>
          <button
            type="button"
            aria-label="اسلاید بعدی"
            onClick={() => setActiveIndex((current) => (current + 1) % slides.length)}
            className={
              compact
                ? 'absolute end-2 top-[36%] z-20 grid size-11 -translate-y-1/2 place-items-center rounded-full bg-black/50 text-white hover:bg-black/80 sm:top-1/2'
                : 'absolute end-4 top-1/2 z-20 flex size-11 -translate-y-1/2 items-center justify-center border border-current bg-black/15 opacity-70 transition-[background-color,opacity] hover:bg-black/40 hover:opacity-100 sm:end-8'
            }
          >
            <FiChevronLeft aria-hidden="true" className="size-6" />
          </button>
          <div
            className={`absolute inset-x-0 z-20 flex justify-center gap-2 ${compact ? 'bottom-2' : 'bottom-5'}`}
          >
            {slides.map((_, index) => (
              <button
                key={index}
                type="button"
                aria-label={`نمایش اسلاید ${index + 1}`}
                aria-current={index === activeIndex ? 'true' : undefined}
                onClick={() => setActiveIndex(index)}
                className={
                  compact
                    ? 'grid size-8 place-items-center rounded-full focus-visible:outline-2'
                    : `h-1 bg-current transition-all ${index === activeIndex ? 'w-10 opacity-100' : 'w-5 opacity-50 hover:opacity-80'}`
                }
              >
                {compact && (
                  <span
                    aria-hidden="true"
                    className={`size-2.5 rounded-full border border-white ${index === activeIndex ? 'bg-white' : 'bg-black/60'}`}
                  />
                )}
              </button>
            ))}
          </div>
        </>
      ) : null}
    </section>
  );
}
