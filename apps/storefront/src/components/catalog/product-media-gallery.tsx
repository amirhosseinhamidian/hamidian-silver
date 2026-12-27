'use client';

import * as DialogPrimitive from '@radix-ui/react-dialog';
import { useEffect, useRef, useState, type TouchEvent } from 'react';
import { FiChevronLeft, FiChevronRight, FiPause, FiPlay, FiX } from 'react-icons/fi';

import { CatalogMedia } from '@/components/catalog/catalog-media';
import type { PublicCatalogMedia } from '@/lib/catalog/public-catalog';

type ProductMediaGalleryProps = Readonly<{
  productName: string;
  media: PublicCatalogMedia[];
  fallbackMedia?: PublicCatalogMedia | null;
  fallbackSrc?: string | null;
}>;

type GalleryItem = Readonly<{
  media: PublicCatalogMedia | null;
  fallbackSrc: string | null;
}>;

const persianNumber = new Intl.NumberFormat('fa-IR');
const swipeThreshold = 48;
const maxZoom = 4;
const rotationIntervalMs = 5_000;
const galleryHistoryKey = 'hamidianProductLightbox';

type Point = { x: number; y: number };
type ImageView = Point & { scale: number };
type FullscreenGesture =
  | { kind: 'pinch'; distance: number; center: Point; view: ImageView }
  | { kind: 'pan'; start: Point; view: ImageView }
  | { kind: 'swipe'; start: Point };

const initialView: ImageView = { x: 0, y: 0, scale: 1 };

function touchPoint(touch: { clientX: number; clientY: number }): Point {
  return { x: touch.clientX, y: touch.clientY };
}

function pinch(first: { clientX: number; clientY: number }, second: typeof first) {
  return {
    distance: Math.hypot(first.clientX - second.clientX, first.clientY - second.clientY),
    center: { x: (first.clientX + second.clientX) / 2, y: (first.clientY + second.clientY) / 2 },
  };
}

function swipeDirection(start: Point, end: Point) {
  const x = start.x - end.x;
  const y = start.y - end.y;
  return Math.abs(x) > swipeThreshold && Math.abs(x) > Math.abs(y) ? Math.sign(x) : 0;
}

function boundView(view: ImageView, area: HTMLElement): ImageView {
  if (view.scale <= 1) return initialView;
  const width = area.clientWidth;
  const height = area.clientHeight;
  const image = area.querySelector('img');
  const ratio =
    image?.naturalWidth && image.naturalHeight
      ? image.naturalWidth / image.naturalHeight
      : width / (height || 1);
  const imageWidth = Math.min(width, height * ratio);
  const imageHeight = ratio > 0 ? imageWidth / ratio : 0;
  const limitX = Math.max(0, (imageWidth * view.scale - width) / 2);
  const limitY = Math.max(0, (imageHeight * view.scale - height) / 2);
  return {
    scale: view.scale,
    x: Math.max(-limitX, Math.min(limitX, view.x)),
    y: Math.max(-limitY, Math.min(limitY, view.y)),
  };
}

function isImage(media: PublicCatalogMedia | null | undefined): media is PublicCatalogMedia {
  return Boolean(media?.url && media.mimeType.startsWith('image/'));
}

function canOpenItem(item: GalleryItem): boolean {
  return isImage(item.media) || Boolean(item.fallbackSrc?.trim());
}

export function ProductMediaGallery({
  productName,
  media,
  fallbackMedia = null,
  fallbackSrc = null,
}: ProductMediaGalleryProps) {
  const publicImages = media.filter(isImage);
  const items: GalleryItem[] =
    publicImages.length > 0
      ? publicImages.map((item) => ({ media: item, fallbackSrc: null }))
      : [{ media: fallbackMedia, fallbackSrc }];
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const [fullscreenImageLoading, setFullscreenImageLoading] = useState(false);
  const [view, setView] = useState(initialView);
  const [playing, setPlaying] = useState(true);
  const viewRef = useRef(initialView);
  const gallery = useRef<HTMLDivElement>(null);
  const fullscreenArea = useRef<HTMLDivElement>(null);
  const inlineTouchStart = useRef<Point | null>(null);
  const fullscreenGesture = useRef<FullscreenGesture | null>(null);
  const didSwipe = useRef(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const openedUrl = useRef<string | null>(null);
  const closing = useRef(false);
  const activeItem = items[activeIndex] ?? items[0];
  const hasMultipleImages = items.length > 1;

  useEffect(() => {
    function restoreDialog(event: PopStateEvent) {
      if (!openedUrl.current) return;
      closing.current = false;
      const restored =
        event.state?.[galleryHistoryKey] === openedUrl.current &&
        window.location.href === openedUrl.current;
      if (restored) {
        setFullscreenImageLoading(true);
        viewRef.current = initialView;
        fullscreenGesture.current = null;
        setView(initialView);
      }
      setOpen(restored);
    }

    window.addEventListener('popstate', restoreDialog);
    return () => window.removeEventListener('popstate', restoreDialog);
  }, []);

  useEffect(() => {
    const carousel = gallery.current;
    if (
      !playing ||
      open ||
      !hasMultipleImages ||
      !carousel ||
      typeof IntersectionObserver === 'undefined'
    )
      return;

    const motion = window.matchMedia('(prefers-reduced-motion: reduce)');
    let visible = false;
    let timer: number | undefined;
    function updateRotation() {
      window.clearInterval(timer);
      if (visible && !motion.matches && document.visibilityState === 'visible') {
        timer = window.setInterval(() => {
          setActiveIndex((current) => (current + 1) % items.length);
        }, rotationIntervalMs);
      }
    }
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      updateRotation();
    });
    observer.observe(carousel);
    motion.addEventListener('change', updateRotation);
    document.addEventListener('visibilitychange', updateRotation);
    return () => {
      window.clearInterval(timer);
      observer.disconnect();
      motion.removeEventListener('change', updateRotation);
      document.removeEventListener('visibilitychange', updateRotation);
    };
  }, [hasMultipleImages, items.length, open, playing]);

  useEffect(() => {
    const area = fullscreenArea.current;
    if (!open || !area || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => {
      if (viewRef.current.scale <= 1) return;
      const next = boundView(viewRef.current, area);
      viewRef.current = next;
      setView(next);
    });
    observer.observe(area);
    return () => observer.disconnect();
  }, [open]);

  function resetView() {
    viewRef.current = initialView;
    fullscreenGesture.current = null;
    setView(initialView);
  }

  function openAt(index: number, opener: HTMLButtonElement) {
    if (closing.current) return;
    const url = window.location.href;
    if (window.history.state?.[galleryHistoryKey] !== url) {
      // Same-document entry so Back can dismiss without navigating away from the product.
      window.history.pushState({ [galleryHistoryKey]: url }, '', url);
    }
    openedUrl.current = url;
    trigger.current = opener;
    setPlaying(false);
    setActiveIndex(index);
    setFullscreenImageLoading(true);
    setOpen(true);
    resetView();
  }

  function closeDialog() {
    if (closing.current) return;
    if (
      window.location.href === openedUrl.current &&
      window.history.state?.[galleryHistoryKey] === openedUrl.current
    ) {
      closing.current = true;
      window.history.back();
    } else {
      setOpen(false);
    }
  }

  function moveSlide(direction: number) {
    if (!hasMultipleImages || !direction) return;
    setPlaying(false);
    resetView();
    if (open) setFullscreenImageLoading(true);
    setActiveIndex((current) => (current + direction + items.length) % items.length);
  }

  function startInlineTouch(event: TouchEvent<HTMLElement>) {
    if (event.target instanceof Element && event.target.closest('[data-gallery-playback]')) return;
    setPlaying(false);
    didSwipe.current = false;
    const contact = event.changedTouches[0];
    inlineTouchStart.current = contact && event.touches.length <= 1 ? touchPoint(contact) : null;
  }

  function endInlineTouch(event: TouchEvent<HTMLElement>) {
    const start = inlineTouchStart.current;
    const end = event.changedTouches[0];
    inlineTouchStart.current = null;
    if (!start || !end || event.touches.length) return;
    const direction = swipeDirection(start, touchPoint(end));
    if (direction) {
      didSwipe.current = true;
      moveSlide(direction);
    }
  }

  function startFullscreenTouch(event: TouchEvent<HTMLDivElement>) {
    const [first, second] = Array.from(event.touches);
    if (!first) return;
    if (second) {
      fullscreenGesture.current = { kind: 'pinch', ...pinch(first, second), view: viewRef.current };
    } else {
      fullscreenGesture.current =
        viewRef.current.scale > 1
          ? { kind: 'pan', start: touchPoint(first), view: viewRef.current }
          : { kind: 'swipe', start: touchPoint(first) };
    }
  }

  function moveFullscreenTouch(event: TouchEvent<HTMLDivElement>) {
    const gesture = fullscreenGesture.current;
    const [first, second] = Array.from(event.touches);
    if (!gesture || !first || gesture.kind === 'swipe') return;

    let next: ImageView;
    if (gesture.kind === 'pinch') {
      if (!second || gesture.distance <= 0) return;
      const { distance, center } = pinch(first, second);
      const scale = Math.min(
        maxZoom,
        Math.max(1, (distance / gesture.distance) * gesture.view.scale),
      );
      const factor = scale / gesture.view.scale;
      const area = event.currentTarget.getBoundingClientRect();
      const originX = area.left + area.width / 2;
      const originY = area.top + area.height / 2;
      // Keep the content beneath the pinch center anchored as both touches move.
      next = {
        scale,
        x: center.x - originX + (gesture.view.x + originX - gesture.center.x) * factor,
        y: center.y - originY + (gesture.view.y + originY - gesture.center.y) * factor,
      };
    } else {
      next = {
        ...gesture.view,
        x: gesture.view.x + first.clientX - gesture.start.x,
        y: gesture.view.y + first.clientY - gesture.start.y,
      };
    }
    viewRef.current = boundView(next, event.currentTarget);
    setView(viewRef.current);
  }

  function endFullscreenTouch(event: TouchEvent<HTMLDivElement>) {
    const gesture = fullscreenGesture.current;
    const end = event.changedTouches[0];
    const remaining = event.touches[0];
    if (event.touches.length > 1) return;
    fullscreenGesture.current =
      remaining && viewRef.current.scale > 1
        ? { kind: 'pan', start: touchPoint(remaining), view: viewRef.current }
        : null;
    if (!remaining && gesture?.kind === 'swipe' && end) {
      moveSlide(swipeDirection(gesture.start, touchPoint(end)));
    }
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={(nextOpen) => !nextOpen && closeDialog()}>
      <div
        ref={gallery}
        data-testid="mobile-product-gallery"
        role="group"
        aria-label={`تصاویر محصول ${productName}`}
        aria-roledescription={hasMultipleImages ? 'carousel' : undefined}
        onTouchStart={hasMultipleImages ? startInlineTouch : undefined}
        onTouchCancel={() => {
          inlineTouchStart.current = null;
        }}
        onTouchEnd={hasMultipleImages ? endInlineTouch : undefined}
        className="
          relative isolate aspect-[4/5] touch-pan-y overflow-hidden
          rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] lg:hidden
        "
      >
        {items.map((item, index) => (
          <button
            type="button"
            key={`mobile-${item.media?.url ?? item.fallbackSrc ?? 'placeholder'}-${index}`}
            aria-hidden={index !== activeIndex}
            aria-label={`بزرگ‌نمایی تصویر ${persianNumber.format(index + 1)} محصول ${productName}`}
            tabIndex={index === activeIndex ? 0 : -1}
            data-active-gallery-image={index === activeIndex ? '' : undefined}
            onClick={(event) => {
              if ((!didSwipe.current || event.detail === 0) && canOpenItem(item)) {
                openAt(index, event.currentTarget);
              }
              didSwipe.current = false;
            }}
            className={`absolute inset-0 transition-opacity duration-700 motion-reduce:transition-none ${
              index === activeIndex ? 'opacity-100' : 'pointer-events-none opacity-0'
            }`}
          >
            <CatalogMedia
              media={item.media}
              fallbackSrc={item.fallbackSrc}
              alt={`${productName}، تصویر ${persianNumber.format(
                index + 1,
              )} از ${persianNumber.format(items.length)}`}
              preload={index === 0}
              fetchPriority={index === 0 ? 'high' : undefined}
              sizes="(min-width: 1024px) 50vw, 100vw"
              imageClassName="object-cover select-none"
            />
          </button>
        ))}

        {hasMultipleImages ? (
          <div className="pointer-events-none absolute inset-x-2 bottom-2 z-20 flex items-end justify-center gap-2">
            <div
              data-testid="product-gallery-indicators"
              className="pointer-events-auto flex min-w-0 flex-wrap justify-center rounded-full bg-[var(--sf-color-ink)] px-1 text-[var(--sf-color-canvas)]"
            >
              {items.map((item, index) => (
                <button
                  key={`indicator-${item.media?.url ?? item.fallbackSrc ?? 'placeholder'}-${index}`}
                  type="button"
                  aria-label={`نمایش تصویر ${persianNumber.format(index + 1)}`}
                  aria-current={index === activeIndex ? 'true' : undefined}
                  onClick={() => {
                    setPlaying(false);
                    setActiveIndex(index);
                  }}
                  className="grid size-8 place-items-center rounded-full focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-current"
                >
                  <span
                    aria-hidden="true"
                    className={`h-2 rounded-full transition-[width] motion-reduce:transition-none ${
                      index === activeIndex ? 'w-5 bg-current' : 'w-2 border border-current'
                    }`}
                  />
                </button>
              ))}
            </div>
            <button
              type="button"
              data-gallery-playback=""
              aria-label={playing ? 'توقف پخش خودکار تصاویر' : 'شروع پخش خودکار تصاویر'}
              onClick={() => setPlaying((current) => !current)}
              className="pointer-events-auto grid size-11 shrink-0 place-items-center rounded-full bg-[var(--sf-color-ink)] text-[var(--sf-color-canvas)] focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-current motion-reduce:hidden"
            >
              {playing ? <FiPause aria-hidden="true" /> : <FiPlay aria-hidden="true" />}
            </button>
          </div>
        ) : null}
      </div>

      <div className="hidden gap-3 lg:grid lg:grid-cols-2">
        {items.map((item, index) => {
          const tileClassName =
            index === 0
              ? 'aspect-[4/5] overflow-hidden bg-[var(--sf-color-surface)] sm:col-span-2'
              : 'aspect-square overflow-hidden bg-[var(--sf-color-surface)]';
          const mediaContent = (
            <CatalogMedia
              media={item.media}
              fallbackSrc={item.fallbackSrc}
              alt={productName}
              sizes="(min-width: 1024px) 50vw, 100vw"
              imageClassName="object-cover transition-transform duration-700 group-hover:scale-[1.02]"
            />
          );

          return canOpenItem(item) ? (
            <button
              key={`${item.media?.url ?? item.fallbackSrc ?? 'placeholder'}-${index}`}
              type="button"
              aria-label={`نمایش تمام‌صفحه تصویر ${persianNumber.format(index + 1)} از ${persianNumber.format(
                items.length,
              )} محصول ${productName}`}
              onClick={(event) => openAt(index, event.currentTarget)}
              className={`group hidden h-full w-full cursor-zoom-in lg:block ${tileClassName}`}
            >
              {mediaContent}
            </button>
          ) : (
            <div key={`placeholder-${index}`} className={tileClassName}>
              {mediaContent}
            </div>
          );
        })}
      </div>

      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          dir="rtl"
          onCloseAutoFocus={(event) => {
            const opener = trigger.current;
            if (!opener?.isConnected) return;
            event.preventDefault();
            const nextFocus =
              opener.getClientRects().length > 0 && opener.getAttribute('aria-hidden') !== 'true'
                ? opener
                : gallery.current?.querySelector<HTMLButtonElement>('[data-active-gallery-image]');
            nextFocus?.focus({ preventScroll: true });
          }}
          onKeyDown={(event) => {
            if (!hasMultipleImages) {
              return;
            }

            if (event.key === 'ArrowRight') {
              event.preventDefault();
              moveSlide(-1);
            }

            if (event.key === 'ArrowLeft') {
              event.preventDefault();
              moveSlide(1);
            }
          }}
          className="
            fixed inset-0 z-[110] box-border grid h-dvh w-full min-w-0
            grid-cols-[minmax(0,1fr)] grid-rows-[auto_minmax(0,1fr)_auto]
            overflow-hidden bg-[var(--sf-color-canvas)]
            pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]
            ps-[env(safe-area-inset-right)] pe-[env(safe-area-inset-left)]
            data-[state=closed]:animate-[sf-overlay-close_240ms_ease-in_forwards]
            data-[state=open]:animate-[sf-overlay-open_300ms_ease-out]
            motion-reduce:animate-none
          "
        >
          <header
            className="
              z-20 grid min-h-16 grid-cols-[2.75rem_minmax(0,1fr)_2.75rem]
              items-center gap-2 border-b border-[var(--sf-color-border)] px-3 sm:min-h-20 sm:px-6
            "
          >
            <DialogPrimitive.Title className="col-start-2 flex min-w-0 items-center justify-center gap-2 text-sm font-medium sm:text-base">
              <span className="truncate">{productName}</span>
              <span
                aria-live="polite"
                className="shrink-0 font-normal text-[var(--sf-color-muted)]"
                dir="ltr"
              >
                ({persianNumber.format(activeIndex + 1)}/{persianNumber.format(items.length)})
              </span>
            </DialogPrimitive.Title>

            <DialogPrimitive.Close
              aria-label="بستن نمایش تمام‌صفحه تصویر"
              className="
                col-start-3 inline-flex size-11
                items-center justify-center border border-[var(--sf-color-border)]
                bg-[var(--sf-color-canvas)] transition-colors hover:border-[var(--sf-color-ink)]
              "
            >
              <FiX aria-hidden="true" className="size-5" />
            </DialogPrimitive.Close>
          </header>

          <DialogPrimitive.Description className="sr-only">
            نمایش تمام‌صفحه تصاویر محصول. با کلیدهای جهت یا حرکت دست روی تصویر، بین تصاویر جابه‌جا
            شوید و برای بستن کلید Escape را فشار دهید.
          </DialogPrimitive.Description>

          <div className="relative grid min-h-0 min-w-0 grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] p-3 sm:p-8 lg:px-24 lg:py-10">
            <div
              ref={fullscreenArea}
              role="group"
              aria-label="تصاویر تمام‌صفحه محصول"
              aria-roledescription="carousel"
              onTouchStart={startFullscreenTouch}
              onTouchMove={moveFullscreenTouch}
              onTouchCancel={() => {
                fullscreenGesture.current = null;
              }}
              onTouchEnd={endFullscreenTouch}
              className="relative touch-none overflow-hidden"
            >
              <div
                key={`${activeItem.media?.url ?? activeItem.fallbackSrc ?? 'placeholder'}-${
                  activeIndex
                }`}
                data-testid="fullscreen-zoom-surface"
                data-zoom={view.scale.toFixed(2)}
                style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.scale})` }}
                className="absolute inset-0 origin-center"
              >
                {fullscreenImageLoading ? (
                  <div
                    role="status"
                    data-testid="fullscreen-image-loading"
                    className="absolute inset-0 z-10 flex items-center justify-center bg-[var(--sf-color-canvas)]"
                  >
                    <span
                      aria-hidden="true"
                      className="size-9 animate-spin rounded-full border-2 border-[var(--sf-color-border)] border-t-[var(--sf-color-ink)]"
                    />
                    <span className="sr-only">در حال بارگذاری تصویر محصول…</span>
                  </div>
                ) : null}
                <CatalogMedia
                  media={activeItem.media}
                  fallbackSrc={activeItem.fallbackSrc}
                  alt={`${productName}، تصویر ${persianNumber.format(
                    activeIndex + 1,
                  )} از ${persianNumber.format(items.length)}`}
                  eager
                  sizes="100vw"
                  imageClassName="object-contain select-none"
                  onLoad={() => setFullscreenImageLoading(false)}
                />
              </div>
            </div>
            {hasMultipleImages && view.scale === 1 ? (
              <>
                <button
                  type="button"
                  aria-label="تصویر قبلی"
                  aria-keyshortcuts="ArrowRight"
                  onClick={() => moveSlide(-1)}
                  className="
                    absolute start-3 top-1/2 z-10 flex size-11 -translate-y-1/2
                    items-center justify-center border border-[var(--sf-color-border)]
                    bg-white/85 shadow-sm backdrop-blur-sm transition-colors
                    hover:border-[var(--sf-color-ink)] sm:start-6 sm:size-12
                  "
                >
                  <FiChevronRight aria-hidden="true" className="size-6" />
                </button>
                <button
                  type="button"
                  aria-label="تصویر بعدی"
                  aria-keyshortcuts="ArrowLeft"
                  onClick={() => moveSlide(1)}
                  className="
                    absolute end-3 top-1/2 z-10 flex size-11 -translate-y-1/2
                    items-center justify-center border border-[var(--sf-color-border)]
                    bg-white/85 shadow-sm backdrop-blur-sm transition-colors
                    hover:border-[var(--sf-color-ink)] sm:end-6 sm:size-12
                  "
                >
                  <FiChevronLeft aria-hidden="true" className="size-6" />
                </button>
              </>
            ) : null}
          </div>
          <p className="border-t border-[var(--sf-color-border)] px-3 py-2 text-center text-xs leading-5 text-[var(--sf-color-muted)] lg:hidden">
            برای بزرگ‌نمایی از دو انگشت استفاده کنید
          </p>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
