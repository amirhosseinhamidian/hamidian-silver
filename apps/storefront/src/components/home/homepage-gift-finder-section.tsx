'use client';

import { useEffect, useRef, useSyncExternalStore, type MouseEvent, type ReactNode } from 'react';
import {
  analyticsConsentSince,
  subscribeToAnalyticsConsent,
} from '@/lib/analytics/analytics-consent';
import { trackAnalyticsEvent } from '@/lib/analytics/analytics';
import { trackGiftEvent } from '@/lib/analytics/gift-measurement';
import { giftPresetSlug } from '@/lib/catalog/gift-finder';

export function HomepageGiftFinderSection({ children }: Readonly<{ children: ReactNode }>) {
  const section = useRef<HTMLElement>(null);
  const viewed = useRef(false);
  const consent = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    analyticsConsentSince,
    () => null,
  );

  useEffect(() => {
    const hero = section.current?.firstElementChild;
    if (!hero || consent === null || viewed.current || typeof IntersectionObserver === 'undefined')
      return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry?.isIntersecting || entry.intersectionRatio < 0.3 || viewed.current) return;
        trackGiftEvent('gift_entry_view', { entrySource: 'homepage' });
        viewed.current = trackAnalyticsEvent('gift_finder_home_view', {
          page_location: `${window.location.origin}/`,
          page_referrer: '',
        });
        if (viewed.current) observer.disconnect();
      },
      { threshold: 0.3 },
    );
    observer.observe(hero);
    return () => observer.disconnect();
  }, [consent]);

  function recordClick(event: MouseEvent<HTMLElement>) {
    if (!(event.target instanceof Element)) return;
    const link = event.target.closest<HTMLElement>('a[data-gift-home-action]');
    const action = link?.dataset.giftHomeAction;
    if (action !== 'cta' && action !== 'preset') return;
    const preset = action === 'preset' ? giftPresetSlug(link?.dataset.giftHomePreset) : undefined;
    trackGiftEvent('gift_entry_click', { entrySource: 'homepage', preset });
    trackAnalyticsEvent('gift_finder_home_click', {
      action,
      preset_id: preset,
      page_location: `${window.location.origin}/`,
      page_referrer: '',
    });
  }

  return (
    <section
      ref={section}
      aria-labelledby="homepage-gift-finder-title"
      className="sf-container"
      onClick={recordClick}
    >
      {children}
    </section>
  );
}
