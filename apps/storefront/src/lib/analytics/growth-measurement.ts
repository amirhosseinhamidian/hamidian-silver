import { analyticsConsentSince } from '@/lib/analytics/analytics-consent';
import type { FunnelEvent } from '@/lib/analytics/funnel-contract';
import { attributionForOrder } from '@/lib/analytics/session-attribution';

export function growthDevice(): 'desktop' | 'mobile' | 'tablet' | undefined {
  if (analyticsConsentSince() === null) return undefined;
  const { userAgent, maxTouchPoints } = window.navigator;
  if (
    /iPad|Tablet|Android(?!.*Mobile)/i.test(userAgent) ||
    (/Macintosh/i.test(userAgent) && maxTouchPoints > 1)
  )
    return 'tablet';
  return /Mobile|iPhone|iPod/i.test(userAgent) ? 'mobile' : 'desktop';
}

export function sendGrowthMeasurement(
  event: FunnelEvent,
  recentGiftProducts: ReadonlySet<string>,
): void {
  if ('orderId' in event || typeof window.navigator.sendBeacon !== 'function') return;
  const device = growthDevice();
  if (!device) return;
  try {
    const touch = attributionForOrder()?.touches.at(-1);
    const products = [
      ...new Set('items' in event ? event.items.map(({ productId }) => productId) : []),
    ];
    if (event.name === 'begin_checkout' && recentGiftProducts.size)
      products.sort(
        (a, b) => Number(recentGiftProducts.has(b)) - Number(recentGiftProducts.has(a)),
      );
    const payload = {
      id: window.crypto.randomUUID(),
      visitId: event.sessionId,
      occurredAt: event.occurredAt,
      stage: event.name,
      device,
      productSlugs: products.slice(0, 24),
      ...('gift' in event && event.gift ? { gift: event.gift } : {}),
      source: touch?.source,
      medium: touch?.medium,
      campaign: touch?.campaign,
      campaignId: touch?.campaignId,
    };
    window.navigator.sendBeacon(
      '/api/growth/measurement',
      new Blob([JSON.stringify(payload)], {
        type: 'application/json',
      }),
    );
  } catch {
    // The storefront can continue when a browser cannot send optional telemetry.
  }
}
