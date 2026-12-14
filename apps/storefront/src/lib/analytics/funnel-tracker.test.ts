import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  FUNNEL_ORDER_EVENTS_KEY,
  FUNNEL_SESSION_KEY,
  setAnalyticsConsent,
} from '@/lib/analytics/analytics-consent';
import type { FunnelEvent, OrderFunnelEvent } from '@/lib/analytics/funnel-contract';
import { giftFinderVisitForOrder, trackFunnelEvent } from '@/lib/analytics/funnel-tracker';

const item = { productId: 'silver-ring', variantId: 'variant-52', quantity: 1 };
const now = new Date('2026-11-19T10:00:00Z');

function orderEvents(): FunnelEvent[] {
  return JSON.parse(window.localStorage.getItem(FUNNEL_ORDER_EVENTS_KEY) ?? '[]');
}

describe('funnel tracking', () => {
  beforeEach(() => {
    window.localStorage.clear();
    window.sessionStorage.clear();
    vi.setSystemTime(now);
  });

  afterEach(() => {
    setAnalyticsConsent(false);
    vi.useRealTimers();
  });

  it('starts only after opt-in and removes local measurements after withdrawal', async () => {
    const publish = vi.fn();
    const visit = { name: 'view_item' as const, items: [item] };

    expect(await trackFunnelEvent(visit, { publish })).toBe(false);
    expect(window.sessionStorage.getItem(FUNNEL_SESSION_KEY)).toBeNull();
    expect(publish).not.toHaveBeenCalled();

    setAnalyticsConsent(true);
    expect(await trackFunnelEvent(visit, { publish })).toBe(true);
    expect(publish).toHaveBeenCalledOnce();
    expect(window.sessionStorage.getItem(FUNNEL_SESSION_KEY)).not.toBeNull();

    setAnalyticsConsent(false);
    expect(window.sessionStorage.getItem(FUNNEL_SESSION_KEY)).toBeNull();
    expect(window.localStorage.getItem(FUNNEL_ORDER_EVENTS_KEY)).toBeNull();
    expect(await trackFunnelEvent(visit, { publish })).toBe(false);
    expect(publish).toHaveBeenCalledOnce();
  });

  it('records one checkout for the same cart without creating a purchase', async () => {
    setAnalyticsConsent(true);
    const next = { productId: 'silver-chain', variantId: 'variant-1', quantity: 2 };
    await trackFunnelEvent({ name: 'add_to_cart', items: [item] });
    expect(await trackFunnelEvent({ name: 'begin_checkout', items: [item, next] })).toBe(true);
    expect(await trackFunnelEvent({ name: 'begin_checkout', items: [next, item] })).toBe(false);
    expect(orderEvents()).toEqual([]);
  });

  it('attributes only the same cart line and order from a recent consented complement add', async () => {
    const complement = { ...item, complementPlacement: 'cart_complements' } as const;
    const plated = { ...item, platingType: 'GOLD' } as const;
    const alternate = { ...item, variantId: 'variant-54' };
    const add = { name: 'add_to_cart', items: [complement] } as const;
    expect(await trackFunnelEvent(add)).toBe(false);
    setAnalyticsConsent(true);
    await trackFunnelEvent(add);
    await trackFunnelEvent({ name: 'add_to_cart', items: [plated, alternate] });

    vi.setSystemTime(now.getTime() + 10 * 60_000);
    const submission = {
      name: 'order_submitted',
      orderId: 'order-complement',
      occurredAt: new Date().toISOString(),
      items: [item, plated, alternate],
    } as const;
    expect(await trackFunnelEvent(submission)).toBe(true);
    expect(await trackFunnelEvent({ ...submission, orderId: 'order-late-payment' })).toBe(true);
    expect(orderEvents()[0]).toMatchObject({ items: [complement, plated, alternate] });

    vi.setSystemTime(now.getTime() + 31 * 60_000);
    await trackFunnelEvent({
      ...submission,
      orderId: 'order-old-add',
      occurredAt: new Date().toISOString(),
    });
    expect(orderEvents()[2]).toMatchObject({ items: [item, plated, alternate] });
    expect(JSON.stringify(orderEvents()[2])).not.toContain('complementPlacement');

    window.sessionStorage.clear();
    vi.setSystemTime(now.getTime() + 24 * 60 * 60_000);
    const purchase = {
      ...submission,
      name: 'purchase_confirmed',
      occurredAt: new Date().toISOString(),
    } as const;
    const publish = vi.fn();
    expect(await trackFunnelEvent(purchase, { publish })).toBe(true);
    expect(await trackFunnelEvent(purchase, { publish })).toBe(false);
    expect(publish).toHaveBeenCalledOnce();
    expect(publish.mock.calls[0][0].items).toEqual([complement, plated, alternate]);

    vi.setSystemTime(now.getTime() + 8 * 24 * 60 * 60_000);
    expect(
      await trackFunnelEvent({
        ...purchase,
        orderId: 'order-late-payment',
        occurredAt: new Date().toISOString(),
      }),
    ).toBe(true);
    expect(JSON.stringify(orderEvents().at(-1))).not.toContain('complementPlacement');
  });

  it('deduplicates a gift step and links only a recent consented gift product click', async () => {
    const gift = { version: 1, entrySource: 'homepage', preset: 'birthday' } as const;
    const step = { name: 'gift_step_done', gift: { ...gift, step: 2 } } as const;
    const click = {
      name: 'select_item',
      list: 'gift_finder',
      items: [item],
      gift: { ...gift, list: 'gift_finder', selectedProductId: window.crypto.randomUUID() },
    } as const;
    expect(await trackFunnelEvent(step)).toBe(false);
    expect(giftFinderVisitForOrder()).toBeUndefined();
    setAnalyticsConsent(true);
    expect(await trackFunnelEvent(step)).toBe(true);
    expect(await trackFunnelEvent(step)).toBe(false);
    expect(giftFinderVisitForOrder()).toBeUndefined();
    expect(await trackFunnelEvent(click)).toBe(true);
    expect(await trackFunnelEvent(click)).toBe(true);
    const visit = JSON.parse(window.sessionStorage.getItem(FUNNEL_SESSION_KEY) ?? '{}');
    expect(giftFinderVisitForOrder()).toBe(visit.id);
    expect(visit.events).toHaveLength(3);
    vi.setSystemTime(now.getTime() + 30 * 60_000);
    expect(giftFinderVisitForOrder()).toBeUndefined();
    setAnalyticsConsent(false);
    expect(await trackFunnelEvent(click)).toBe(false);
  });

  it('deduplicates confirmed order and refund events using their own record IDs', async () => {
    setAnalyticsConsent(true);
    const base = { orderId: 'order-1', occurredAt: now.toISOString() };
    const purchase: OrderFunnelEvent = { ...base, name: 'purchase_confirmed', items: [item] };
    const publish = vi.fn();
    expect(
      await Promise.all([
        trackFunnelEvent(purchase, { publish }),
        trackFunnelEvent(purchase, { publish }),
      ]),
    ).toEqual([true, false]);
    expect(publish).toHaveBeenCalledOnce();
    window.sessionStorage.clear();
    expect(await trackFunnelEvent(purchase, { publish })).toBe(false);

    const refund = {
      ...base,
      name: 'refund_adjustment' as const,
      refundId: 'refund-1',
      amountToman: 10_000,
    };
    expect(await trackFunnelEvent(refund)).toBe(true);
    expect(await trackFunnelEvent(refund)).toBe(false);
    expect(await trackFunnelEvent({ ...refund, refundId: 'refund-2' })).toBe(true);
    expect(orderEvents().map(({ name }) => name)).toEqual([
      'purchase_confirmed',
      'refund_adjustment',
      'refund_adjustment',
    ]);
  });

  it('links a repeated product view and checkout to a later gift recommendation click', async () => {
    setAnalyticsConsent(true);
    const view = { name: 'view_item', items: [item] } as const;
    const checkout = { name: 'begin_checkout', items: [item] } as const;
    expect(await trackFunnelEvent(view)).toBe(true);
    expect(await trackFunnelEvent(checkout)).toBe(true);
    await trackFunnelEvent({
      name: 'select_item',
      list: 'gift_finder',
      items: [item],
      gift: {
        version: 1,
        entrySource: 'direct',
        list: 'gift_finder',
        selectedProductId: window.crypto.randomUUID(),
      },
    });
    expect(await trackFunnelEvent(view)).toBe(true);
    expect(await trackFunnelEvent(checkout)).toBe(true);
    expect(await trackFunnelEvent(view)).toBe(false);
    expect(await trackFunnelEvent(checkout)).toBe(false);
  });

  it('measures a changed gift selection but deduplicates reordered items and refresh', async () => {
    setAnalyticsConsent(true);
    const gift = {
      version: 1,
      entrySource: 'direct',
      empty: false,
      styles: ['minimal', 'classic'],
    } as const;
    expect(
      await trackFunnelEvent({ name: 'gift_results', gift: { ...gift, styles: [...gift.styles] } }),
    ).toBe(true);
    expect(
      await trackFunnelEvent({
        name: 'gift_results',
        gift: { ...gift, styles: [...gift.styles].reverse() },
      }),
    ).toBe(false);
    expect(
      await trackFunnelEvent({ name: 'gift_results', gift: { ...gift, styles: ['minimal'] } }),
    ).toBe(true);
  });

  it('drops extra data and skips order events before consent', async () => {
    setAnalyticsConsent(true);
    const earlier = new Date(now.getTime() - 1_000).toISOString();
    const input = {
      name: 'order_submitted' as const,
      orderId: 'order-1',
      occurredAt: earlier,
      customerEmail: 'buyer@example.com',
      items: [{ ...item, addressLine: 'private' }],
    };
    expect(await trackFunnelEvent(input)).toBe(false);
    expect(await trackFunnelEvent({ ...input, occurredAt: now.toISOString() })).toBe(true);
    expect(orderEvents()[0]).toMatchObject({
      version: 1,
      eventId: 'v1:order_submitted:order-1',
      items: [item],
    });
    expect(JSON.stringify(orderEvents())).not.toMatch(/buyer@example\.com|private/);
  });
});
