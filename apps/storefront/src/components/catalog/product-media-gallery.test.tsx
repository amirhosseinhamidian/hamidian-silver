import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ProductMediaGallery } from '@/components/catalog/product-media-gallery';
import type { PublicCatalogMedia } from '@/lib/catalog/public-catalog';

const media: PublicCatalogMedia[] = [
  {
    url: 'https://media.hamidian.test/products/ring-front.webp',
    mimeType: 'image/webp',
    altText: 'نمای روبه‌رو',
    width: 1200,
    height: 1500,
  },
  {
    url: 'https://media.hamidian.test/products/ring-side.webp',
    mimeType: 'image/webp',
    altText: 'نمای کنار',
    width: 1200,
    height: 1500,
  },
];

describe('ProductMediaGallery', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    window.history.replaceState(null, '', '/');
  });

  it('renders an inline mobile carousel with tappable indicators and no image arrows', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);

    const gallery = screen.getByTestId('mobile-product-gallery');
    expect(gallery).toHaveAttribute('aria-roledescription', 'carousel');
    expect(screen.getByRole('button', { name: 'نمایش تصویر ۱' })).toHaveAttribute(
      'aria-current',
      'true',
    );

    expect(
      within(gallery).queryByRole('button', { name: /تصویر (بعدی|قبلی)/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'نمایش تصویر ۲' }));

    expect(screen.getByRole('button', { name: 'نمایش تصویر ۲' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('marks only one inline product image as high priority', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);

    const highPriorityImages = screen
      .getAllByRole('img')
      .filter((image) => image.getAttribute('fetchpriority') === 'high');

    expect(highPriorityImages).toHaveLength(1);
  });

  it('supports touch swiping without opening the desktop zoom dialog', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);

    const gallery = screen.getByTestId('mobile-product-gallery');
    const start = [{ clientX: 180, clientY: 40 }];
    fireEvent.touchStart(gallery, { touches: start, changedTouches: start });
    fireEvent.touchEnd(gallery, { touches: [], changedTouches: [{ clientX: 80, clientY: 45 }] });

    expect(screen.getByRole('button', { name: 'نمایش تصویر ۲' })).toHaveAttribute(
      'aria-current',
      'true',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.touchStart(gallery, { touches: start, changedTouches: start });
    fireEvent.touchEnd(gallery, { touches: [], changedTouches: [{ clientX: 80, clientY: 200 }] });
    expect(screen.getByRole('button', { name: 'نمایش تصویر ۲' })).toHaveAttribute(
      'aria-current',
      'true',
    );
  });

  it('opens the mobile image and supports two-finger pinch zoom', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);

    fireEvent.click(screen.getByRole('button', { name: 'بزرگ‌نمایی تصویر ۱ محصول انگشتر نقره' }));
    const dialog = screen.getByRole('dialog');
    const zoomSurface = within(dialog).getByTestId('fullscreen-zoom-surface');
    const zoomArea = zoomSurface.parentElement!;

    fireEvent.touchStart(zoomArea, {
      touches: [
        { clientX: 100, clientY: 100 },
        { clientX: 200, clientY: 100 },
      ],
    });
    fireEvent.touchMove(zoomArea, {
      touches: [
        { clientX: 50, clientY: 100 },
        { clientX: 250, clientY: 100 },
      ],
    });

    expect(zoomSurface).toHaveAttribute('data-zoom', '2.00');
  });

  it('closes on browser Back without pushing another entry', () => {
    const push = vi.spyOn(window.history, 'pushState');
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);
    fireEvent.click(screen.getByRole('button', { name: 'بزرگ‌نمایی تصویر ۱ محصول انگشتر نقره' }));
    expect(screen.getByRole('dialog')).toBeVisible();
    expect(push).toHaveBeenCalledTimes(1);
    act(() => window.dispatchEvent(new PopStateEvent('popstate', { state: null })));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(push).toHaveBeenCalledTimes(1);
  });

  it('advances after five visible seconds and resumes after touch only on Play', () => {
    vi.useFakeTimers();
    let updateVisibility: (visible: boolean) => void = () => undefined;
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        constructor(notify: IntersectionObserverCallback) {
          updateVisibility = (visible) =>
            notify(
              [{ isIntersecting: visible } as IntersectionObserverEntry],
              {} as IntersectionObserver,
            );
        }
        observe() {}
        disconnect() {}
      },
    );
    const motion = new EventTarget();
    Object.defineProperty(motion, 'matches', { value: false, configurable: true });
    vi.stubGlobal('matchMedia', () => motion);
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);
    const carousel = screen.getByTestId('mobile-product-gallery');
    const first = screen.getByRole('button', { name: 'نمایش تصویر ۱' });
    const second = screen.getByRole('button', { name: 'نمایش تصویر ۲' });
    act(() => updateVisibility(false));
    act(() => vi.advanceTimersByTime(5_000));
    expect(first).toHaveAttribute('aria-current', 'true');
    act(() => updateVisibility(true));
    act(() => vi.advanceTimersByTime(4_999));
    expect(first).toHaveAttribute('aria-current', 'true');
    act(() => vi.advanceTimersByTime(1));
    expect(second).toHaveAttribute('aria-current', 'true');
    const contact = [{ clientX: 100, clientY: 100 }];
    fireEvent.touchStart(carousel, { touches: contact, changedTouches: contact });
    fireEvent.touchEnd(carousel, { touches: [], changedTouches: contact });
    act(() => vi.advanceTimersByTime(5_000));
    expect(second).toHaveAttribute('aria-current', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'شروع پخش خودکار تصاویر' }));
    act(() => updateVisibility(true));
    visibility.mockReturnValue('hidden');
    fireEvent(document, new Event('visibilitychange'));
    act(() => vi.advanceTimersByTime(5_000));
    expect(second).toHaveAttribute('aria-current', 'true');
    visibility.mockReturnValue('visible');
    Object.defineProperty(motion, 'matches', { value: true });
    act(() => motion.dispatchEvent(new Event('change')));
    fireEvent(document, new Event('visibilitychange'));
    act(() => vi.advanceTimersByTime(5_000));
    expect(second).toHaveAttribute('aria-current', 'true');
    Object.defineProperty(motion, 'matches', { value: false });
    act(() => motion.dispatchEvent(new Event('change')));
    act(() => vi.advanceTimersByTime(5_000));
    expect(first).toHaveAttribute('aria-current', 'true');
  });

  it('disables carousel behavior when only one image exists', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={[media[0]!]} />);

    const gallery = screen.getByTestId('mobile-product-gallery');
    expect(gallery).not.toHaveAttribute('aria-roledescription');
    expect(
      screen.queryByRole('button', { name: 'تصویر قبلی گالری محصول' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'تصویر بعدی گالری محصول' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByTestId('product-gallery-indicators')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /پخش خودکار تصاویر/ })).not.toBeInTheDocument();
  });

  it('covers a fullscreen image with a loader until that image has loaded', () => {
    render(<ProductMediaGallery productName="انگشتر نقره" media={media} />);

    fireEvent.click(
      screen.getByRole('button', {
        name: 'نمایش تمام‌صفحه تصویر ۱ از ۲ محصول انگشتر نقره',
      }),
    );

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByRole('status')).toHaveTextContent('در حال بارگذاری تصویر محصول…');

    fireEvent.load(within(dialog).getByRole('img', { name: 'نمای روبه‌رو' }));
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: 'تصویر بعدی' }));
    expect(within(dialog).getByRole('status')).toBeInTheDocument();

    fireEvent.load(within(dialog).getByRole('img', { name: 'نمای کنار' }));
    expect(within(dialog).queryByRole('status')).not.toBeInTheDocument();
  });
});
