'use client';

import { usePathname, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  analyticsConsentSince,
  subscribeToAnalyticsConsent,
} from '@/lib/analytics/analytics-consent';
import { rememberAttributionVisit } from '@/lib/analytics/session-attribution';
import { trackGiftEvent } from '@/lib/analytics/gift-measurement';
import { resolveStorefrontSeoRoutePolicy } from '@/lib/seo/route-policy';
import { giftEntrySource, giftFinderPath, giftPresetSlug } from '@/lib/catalog/gift-finder';

function giftLinkEntry(link: Element) {
  const href = link.getAttribute('href');
  if (!href?.startsWith(`${giftFinderPath}?`) || link.hasAttribute('data-gift-home-action'))
    return undefined;
  const params = new URL(href, window.location.origin).searchParams;
  return {
    entrySource: giftEntrySource(params.get('gift_source')),
    preset: giftPresetSlug(params.get('preset')),
  };
}

export function AttributionLanding() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const consent = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    analyticsConsentSince,
    () => null,
  );
  const initialUrl = useRef<string | null>(null);
  const leftInitialUrl = useRef(false);

  useEffect(() => {
    const current = `${pathname}?${search}`;
    initialUrl.current ??= current;
    if (initialUrl.current !== current) leftInitialUrl.current = true;
    if (consent === null) return;
    const { reason } = resolveStorefrontSeoRoutePolicy(pathname);
    if (pathname !== giftFinderPath && reason !== 'public-page' && reason !== 'catalog-page')
      return;
    rememberAttributionVisit(
      new URLSearchParams(search),
      leftInitialUrl.current ? '' : document.referrer,
      window.location.hostname,
    );
  }, [pathname, search, consent]);

  useEffect(() => {
    if (consent === null) return;
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? undefined
        : new IntersectionObserver(
            (entries) => {
              for (const { target, isIntersecting } of entries) {
                if (!isIntersecting) continue;
                const entry = giftLinkEntry(target);
                if (entry) trackGiftEvent('gift_entry_view', entry);
                observer?.unobserve(target);
              }
            },
            { threshold: 0.5 },
          );
    for (const link of document.querySelectorAll(`a[href^="${giftFinderPath}?"]`)) {
      if (giftLinkEntry(link)) observer?.observe(link);
    }
    function recordClick(event: MouseEvent) {
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      const entry = link && giftLinkEntry(link);
      if (!entry) return;
      trackGiftEvent('gift_entry_view', entry);
      trackGiftEvent('gift_entry_click', entry);
    }
    document.addEventListener('click', recordClick, true);
    return () => {
      observer?.disconnect();
      document.removeEventListener('click', recordClick, true);
    };
  }, [consent, pathname, search]);
  return null;
}
