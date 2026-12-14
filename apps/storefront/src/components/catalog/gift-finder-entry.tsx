'use client';

import { useEffect, useRef, useSyncExternalStore } from 'react';
import {
  analyticsConsentSince,
  subscribeToAnalyticsConsent,
} from '@/lib/analytics/analytics-consent';
import { trackAnalyticsEvent } from '@/lib/analytics/analytics';
import { trackGiftEvent } from '@/lib/analytics/gift-measurement';
import { giftFinderPath, type giftEntrySource } from '@/lib/catalog/gift-finder';

export function GiftFinderEntry({
  source,
  preset,
}: Readonly<{
  source: ReturnType<typeof giftEntrySource>;
  preset?: string;
}>) {
  const consent = useSyncExternalStore(
    subscribeToAnalyticsConsent,
    analyticsConsentSince,
    () => null,
  );
  const sent = useRef(false);
  useEffect(() => {
    if (consent === null || sent.current) return;
    trackGiftEvent('gift_entry', { entrySource: source, preset });
    sent.current = trackAnalyticsEvent('gift_finder_entry', {
      entry_source: source,
      preset_id: preset,
      page_location: new URL(giftFinderPath, window.location.origin).href,
      page_referrer: '',
    });
  }, [consent, source, preset]);
  return null;
}
