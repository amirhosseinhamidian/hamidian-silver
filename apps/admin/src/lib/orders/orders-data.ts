import 'server-only';

import { cookies } from 'next/headers';

import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { requestAdminCatalog, readJsonResponse } from '@/lib/catalog/catalog-api';
import {
  parseAdminOrders,
  type AdminOrder,
  type AdminOrderChannelFilter,
} from '@/lib/orders/orders-model';

export type OrderManagementData = Readonly<{
  orders: readonly AdminOrder[];
  failed: boolean;
}>;

export async function loadOrderManagement(
  orderId?: string,
  channel?: AdminOrderChannelFilter,
): Promise<OrderManagementData> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');
  try {
    const query = new URLSearchParams(orderId ? { orderId, limit: '1' } : { limit: '100' });
    if (!orderId && channel) query.set('channel', channel);
    const response = await requestAdminCatalog(`/api/v1/orders?${query}`, token);
    if (!response.ok) return { orders: [], failed: true };
    const orders = parseAdminOrders(await readJsonResponse(response));
    return { orders: orders ?? [], failed: orders === null };
  } catch {
    return { orders: [], failed: true };
  }
}

export type OrderListFilters = Partial<
  Record<'channel' | 'status' | 'payment' | 'priority' | 'focus' | 'q' | 'from' | 'to', string> & {
    page: number;
  }
>;

export type OrderOverview = Readonly<{
  orders: readonly AdminOrder[];
  stats: { total: number; awaitingReview: number; processing: number; shipped: number };
  page: number;
  limit: number;
}>;

const orderFilterKeys = [
  'channel',
  'status',
  'payment',
  'priority',
  'focus',
  'q',
  'from',
  'to',
] as const;

export function readOrderListFilters(
  query: Record<string, string | string[] | undefined>,
): OrderListFilters {
  const filters: OrderListFilters = {};
  for (const key of orderFilterKeys) {
    const value = query[key];
    if (typeof value === 'string' && value.trim() && value !== 'all') filters[key] = value.trim();
  }
  if (typeof query.page === 'string' && /^\d{1,5}$/.test(query.page)) {
    const page = Number(query.page);
    if (page > 1 && page <= 10_000) filters.page = page;
  }
  return filters;
}

export function orderListHref(filters: OrderListFilters = {}, path = '/orders') {
  const params = new URLSearchParams();
  for (const key of orderFilterKeys) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (filters.page && filters.page > 1) params.set('page', String(filters.page));
  return params.size ? `${path}?${params}` : path;
}

function parseOrderOverview(value: unknown): OrderOverview | null {
  if (
    !value ||
    typeof value !== 'object' ||
    !('orders' in value) ||
    !('stats' in value) ||
    !('page' in value) ||
    !('limit' in value)
  )
    return null;
  const { orders: rows, stats, page, limit } = value;
  const orders = parseAdminOrders(rows, { allowIncompleteIdentity: true });
  const count = (n: unknown): n is number =>
    typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
  if (
    !orders ||
    !stats ||
    typeof stats !== 'object' ||
    !('total' in stats) ||
    !count(stats.total) ||
    !('awaitingReview' in stats) ||
    !count(stats.awaitingReview) ||
    !('processing' in stats) ||
    !count(stats.processing) ||
    !('shipped' in stats) ||
    !count(stats.shipped) ||
    !count(page) ||
    page === 0 ||
    !count(limit) ||
    limit === 0
  )
    return null;
  return {
    orders,
    stats: {
      total: stats.total,
      awaitingReview: stats.awaitingReview,
      processing: stats.processing,
      shipped: stats.shipped,
    },
    page,
    limit,
  };
}

export async function loadOrderOverview(filters: OrderListFilters): Promise<OrderOverview | null> {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) throw new Error('Authenticated admin session is required.');
  try {
    const response = await requestAdminCatalog(
      orderListHref(filters, '/api/v1/orders/overview'),
      token,
    );
    return response.ok ? parseOrderOverview(await readJsonResponse(response)) : null;
  } catch {
    return null;
  }
}
