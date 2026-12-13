'use client';

import {
  analyticsConsentSince,
  FUNNEL_ORDER_EVENTS_KEY,
  FUNNEL_SESSION_KEY,
} from '@/lib/analytics/analytics-consent';
import {
  FUNNEL_EVENT_VERSION,
  isComplementPlacement,
  projectFunnelEvent,
  type FunnelEvent,
  type FunnelEventInput,
  type FunnelItem,
} from '@/lib/analytics/funnel-contract';
import { cartItemKey } from '@/lib/cart/cart-state';
import { sendGrowthMeasurement } from '@/lib/analytics/growth-measurement';

const SESSION_IDLE_MS = 30 * 60_000;
const COMPLEMENT_PAYMENT_WINDOW_MS = 7 * 24 * 60 * 60_000;
const ORDER_EVENT_RETENTION_MS = 90 * 24 * 60 * 60_000;
const MAX_SESSION_EVENTS = 200;
const MAX_ORDER_EVENTS = 500;
const ORDER_EVENT_LOCK = 'hamidian-funnel-orders-v1';
const LEGACY_PURCHASE_KEY = 'hamidian-analytics-purchase-v1:';
const CAMPAIGN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Session = { id: string; lastActivity: number; events: FunnelEvent[] };
type TrackOptions = Readonly<{ campaignId?: string; publish?: (event: FunnelEvent) => void }>;

function readSession(now: number): Session {
  const saved: Session | null = JSON.parse(
    window.sessionStorage.getItem(FUNNEL_SESSION_KEY) ?? 'null',
  );
  if (
    saved &&
    typeof saved.id === 'string' &&
    Number.isFinite(saved.lastActivity) &&
    now - saved.lastActivity < SESSION_IDLE_MS &&
    Array.isArray(saved.events)
  ) {
    return saved;
  }
  return { id: window.crypto.randomUUID(), lastActivity: now, events: [] };
}

function recentGiftClicks(session: Session, cutoff: number) {
  return session.events.filter(
    (event) =>
      event.name === 'select_item' &&
      event.list === 'gift_finder' &&
      Boolean(event.gift?.selectedProductId) &&
      Date.parse(event.occurredAt) >= cutoff,
  );
}

function eventId(input: FunnelEventInput, session: Session): string {
  const sessionId = session.id;
  if ('orderId' in input) {
    const recordId = input.name === 'refund_adjustment' ? input.refundId : input.orderId;
    return `v${FUNNEL_EVENT_VERSION}:${input.name}:${recordId}`;
  }
  if (input.name === 'select_item' || input.name === 'add_to_cart') {
    return `v${FUNNEL_EVENT_VERSION}:${input.name}:${window.crypto.randomUUID()}`;
  }
  if ('gift' in input && !('items' in input)) {
    const {
      entrySource,
      preset,
      step,
      empty,
      recipient,
      occasion,
      categoryIds,
      styles,
      budgetBand,
    } = input.gift;
    const selection =
      input.name === 'gift_results'
        ? [
            empty,
            recipient,
            occasion,
            budgetBand,
            [...(categoryIds ?? [])].sort(),
            [...(styles ?? [])].sort(),
          ]
        : step;
    return `v${FUNNEL_EVENT_VERSION}:${sessionId}:${JSON.stringify([input.name, entrySource, preset, selection])}`;
  }
  const items = input.items.map(({ productId, variantId, quantity }) =>
    JSON.stringify([productId, variantId, quantity]),
  );
  if (input.name === 'begin_checkout') items.sort();
  const list = 'list' in input ? input.list : '';
  const entry =
    'gift' in input && input.gift
      ? `${JSON.stringify([input.gift.entrySource, input.gift.preset])}:`
      : '';
  if (input.name === 'view_item' || input.name === 'begin_checkout') {
    const click = session.events.findLast(
      (event) =>
        event.name === 'select_item' &&
        event.list === 'gift_finder' &&
        input.items.some(({ productId }) =>
          event.items.some((item) => item.productId === productId),
        ),
    );
    if (click)
      return `v${FUNNEL_EVENT_VERSION}:${sessionId}:${input.name}:${click.eventId}:${items.join(',')}`;
  }
  return `v${FUNNEL_EVENT_VERSION}:${sessionId}:${input.name}:${list}:${entry}${items.join(',')}`;
}

function withComplementAttribution(
  event: FunnelEvent,
  session: Session,
  orders: readonly FunnelEvent[],
  consentSince: number,
): FunnelEvent {
  if (event.name !== 'order_submitted' && event.name !== 'purchase_confirmed') return event;
  const submittedAt = Date.parse(event.occurredAt);
  const added = new Map<string, FunnelItem>();

  if (event.name === 'order_submitted') {
    const cutoff = Math.max(consentSince, submittedAt - SESSION_IDLE_MS);
    for (const prior of session.events) {
      const time = Date.parse(prior.occurredAt);
      if (prior.name !== 'add_to_cart' || time < cutoff || time > submittedAt) continue;
      for (const item of prior.items) {
        if (item.variantId) added.set(cartItemKey(item.variantId, item.platingType ?? null), item);
      }
    }
  } else {
    const submitted = orders.find(
      (prior) => prior.name === 'order_submitted' && prior.orderId === event.orderId,
    );
    if (submitted?.name !== 'order_submitted') return event;
    const time = Date.parse(submitted.occurredAt);
    if (
      time < consentSince ||
      submittedAt < time ||
      submittedAt - time > COMPLEMENT_PAYMENT_WINDOW_MS
    )
      return event;
    for (const item of submitted.items) {
      if (item.variantId) added.set(cartItemKey(item.variantId, item.platingType ?? null), item);
    }
  }

  return {
    ...event,
    items: event.items.map((item) => {
      const origin = item.variantId
        ? added.get(cartItemKey(item.variantId, item.platingType ?? null))
        : undefined;
      return origin?.productId === item.productId &&
        isComplementPlacement(origin.complementPlacement)
        ? { ...item, complementPlacement: origin.complementPlacement }
        : item;
    }),
  };
}

function storeEvent(input: FunnelEventInput, options: TrackOptions): boolean {
  const consentSince = analyticsConsentSince();
  if (consentSince === null) return false;

  const now = Date.now();
  const orderEvent = 'orderId' in input;
  const occurredAt = orderEvent ? input.occurredAt : new Date(now).toISOString();
  if (
    orderEvent &&
    (Date.parse(occurredAt) < consentSince ||
      Date.parse(occurredAt) < now - ORDER_EVENT_RETENTION_MS)
  ) {
    return false;
  }

  const session = readSession(now);
  let event: FunnelEvent = {
    ...input,
    version: FUNNEL_EVENT_VERSION,
    eventId: eventId(input, session),
    sessionId: session.id,
    occurredAt,
    ...(options.campaignId && CAMPAIGN_ID.test(options.campaignId)
      ? { campaignId: options.campaignId }
      : {}),
  };

  if (orderEvent) {
    const saved: FunnelEvent[] = JSON.parse(
      window.localStorage.getItem(FUNNEL_ORDER_EVENTS_KEY) ?? '[]',
    );
    const recent = saved.filter(
      (entry) => Date.parse(entry.occurredAt) >= now - ORDER_EVENT_RETENTION_MS,
    );
    if (recent.some((entry) => entry.eventId === event.eventId)) return false;
    event = withComplementAttribution(event, session, recent, consentSince);
    // Save the order key before publishing so a refresh or retry cannot send it again.
    window.localStorage.setItem(
      FUNNEL_ORDER_EVENTS_KEY,
      JSON.stringify([...recent, event].slice(-MAX_ORDER_EVENTS)),
    );
  } else {
    if (session.events.some((entry) => entry.eventId === event.eventId)) return false;
    session.events = [...session.events, event].slice(-MAX_SESSION_EVENTS);
  }

  window.sessionStorage.setItem(
    FUNNEL_SESSION_KEY,
    JSON.stringify({ ...session, lastActivity: now }),
  );
  const clicks =
    input.name === 'begin_checkout'
      ? recentGiftClicks(session, Math.max(consentSince, now - SESSION_IDLE_MS))
      : [];
  sendGrowthMeasurement(
    event,
    new Set(
      clicks.flatMap((click) =>
        'items' in click ? click.items.map(({ productId }) => productId) : [],
      ),
    ),
  );

  if (
    input.name !== 'purchase_confirmed' ||
    window.localStorage.getItem(`${LEGACY_PURCHASE_KEY}${input.orderId}`) !== 'sent'
  ) {
    options.publish?.(event);
  }
  return true;
}

export async function trackFunnelEvent(input: FunnelEventInput, options: TrackOptions = {}) {
  try {
    if (analyticsConsentSince() === null) return false;
    const projected = projectFunnelEvent(input);
    if (!projected) return false;

    if ('orderId' in projected && window.navigator.locks) {
      return await window.navigator.locks.request(ORDER_EVENT_LOCK, () =>
        storeEvent(projected, options),
      );
    }

    return storeEvent(projected, options);
  } catch {
    // Storage or measurement failures must leave ordering and payment untouched.
    return false;
  }
}

export function giftFinderVisitForOrder(): string | undefined {
  try {
    const consentSince = analyticsConsentSince();
    if (consentSince === null) return undefined;
    const now = Date.now();
    const session = readSession(now);
    const cutoff = Math.max(consentSince, now - SESSION_IDLE_MS);
    return recentGiftClicks(session, cutoff).length ? session.id : undefined;
  } catch {
    return undefined;
  }
}
