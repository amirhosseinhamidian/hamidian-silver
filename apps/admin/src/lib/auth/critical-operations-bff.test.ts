import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cookieGet: vi.fn(),
  currentUser: vi.fn(),
  readJsonResponse: vi.fn(),
  requestAdminCatalog: vi.fn(),
}));

vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  cookies: vi.fn(async () => ({ get: mocks.cookieGet })),
}));
vi.mock('@/lib/auth/session', () => ({
  getAdminCurrentUser: mocks.currentUser,
}));
vi.mock('@/lib/catalog/catalog-api', () => ({
  readJsonResponse: mocks.readJsonResponse,
  requestAdminCatalog: mocks.requestAdminCatalog,
}));

import { forwardInventoryMutation } from '@/lib/inventory/inventory-bff';
import { GET as getOrderPaymentReconciliations } from '@/app/api/orders/[orderId]/payment-reconciliations/route';
import { GET as getOrderWorkflow } from '@/app/api/orders/[orderId]/workflow/route';
import { GET as getFinanceOpeningTransition } from '@/app/api/finance/opening/transition/route';
import { forwardOrderMutation } from '@/lib/orders/orders-bff';
import { forwardPaymentAccounting } from '@/lib/payments/payment-accounting-bff';
import { forwardPaymentOperation } from '@/lib/payments/payment-operations-bff';
import { forwardRefundMutation } from '@/lib/refunds/refunds-bff';
import { forwardReturnMutation } from '@/lib/returns/returns-bff';
import { forwardSupplierSettlement } from '@/lib/supplier-settlements/supplier-settlements-bff';

type CriticalOperation = Readonly<{
  name: string;
  invoke: () => Promise<Response>;
}>;

function request(body = { reason: 'operator-review' }): Request {
  return new Request('http://admin.local/api/critical-operation', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

const operations: readonly CriticalOperation[] = [
  {
    name: 'order status',
    invoke: () => forwardOrderMutation(request(), '/api/v1/orders/order-1/status', 'PATCH'),
  },
  {
    name: 'payment recovery',
    invoke: () =>
      forwardPaymentOperation(request(), '/api/v1/payments/initiation-recovery/attempt-1/resolve'),
  },
  {
    name: 'payment reconciliation',
    invoke: () =>
      forwardPaymentOperation(
        request(),
        '/api/v1/payments/reconciliations/reconciliation-1/resolve-external-refund',
      ),
  },
  {
    name: 'refund',
    invoke: () => forwardRefundMutation(request(), '/api/v1/finance/refunds/refund-1/confirm'),
  },
  {
    name: 'expired order payment recovery',
    invoke: () =>
      forwardPaymentOperation(
        request(),
        '/api/v1/payments/reconciliations/reconciliation-1/recover-order',
      ),
  },
  {
    name: 'inventory adjustment',
    invoke: () => forwardInventoryMutation(request(), '/api/v1/inventory/stock/adjust', 'POST'),
  },
  {
    name: 'order return',
    invoke: () => forwardReturnMutation(request(), '/api/v1/orders/returns/return-1/receive'),
  },
  {
    name: 'supplier settlement',
    invoke: () =>
      forwardSupplierSettlement(
        request(),
        '/api/v1/finance/supplier-settlements/settlement-1/pay',
        'POST',
      ),
  },
];

describe('order workflow reads', () => {
  const orderId = '10000000-0000-4000-8000-000000000033';
  const timestamp = '2026-12-27T08:30:00.000Z';
  const order = {
    id: orderId,
    orderNumber: 'HS-033',
    status: 'SHIPPED',
    user: { id: 'buyer', firstName: 'مشتری', phone: '09123456789' },
    merchandiseTotalToman: 100,
    platingTotalToman: 0,
    discountTotalToman: 0,
    shippingTotalToman: 0,
    taxTotalToman: 0,
    grandTotalToman: 100,
    reservationExpiresAt: timestamp,
    createdAt: timestamp,
    updatedAt: timestamp,
    items: [],
    statusHistory: [],
  };
  const read = (id = orderId) =>
    getOrderWorkflow(new Request('http://admin.local/api/orders/example/workflow'), {
      params: Promise.resolve({ orderId: id }),
    });

  beforeEach(() => {
    mocks.cookieGet.mockReset().mockReturnValue({ value: 'session' });
    mocks.currentUser
      .mockReset()
      .mockResolvedValue({ roles: ['ADMIN'], permissions: ['orders.read'] });
    mocks.readJsonResponse.mockReset();
    mocks.requestAdminCatalog.mockReset().mockImplementation(async () => new Response());
  });

  it('requires an authenticated order reader and a valid ID before calling the API', async () => {
    mocks.cookieGet.mockReturnValueOnce(undefined);
    expect((await read()).status).toBe(401);
    mocks.currentUser.mockResolvedValueOnce({ roles: ['ADMIN'], permissions: [] });
    expect((await read()).status).toBe(403);
    expect((await read('invalid')).status).toBe(400);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('reads a single historical order and returns only the operational data without caching', async () => {
    mocks.readJsonResponse.mockResolvedValueOnce([order]).mockResolvedValueOnce({
      orders: [{ orderId, status: 'SHIPPED', revision: 3, customerPhone: '09123456789' }],
    });
    const result = await read();
    expect(result.status).toBe(200);
    expect(result.headers.get('cache-control')).toBe('private, no-store');
    const payload = await result.json();
    expect(payload).toMatchObject({ orderId, status: 'SHIPPED', supply: { revision: 3 } });
    expect(payload).not.toHaveProperty('grandTotalToman');
    expect(payload.supply).not.toHaveProperty('customerPhone');
    expect(mocks.requestAdminCatalog).toHaveBeenCalledTimes(2);
    expect(mocks.requestAdminCatalog.mock.calls[0][0]).toBe(
      `/api/v1/orders?orderId=${orderId}&limit=1`,
    );
    expect(mocks.requestAdminCatalog.mock.calls[1][0]).toBe(
      `/api/v1/operations/orders/completion?view=all&orderId=${orderId}&state=history`,
    );
  });

  it('rejects a queue read that no longer agrees with the order status', async () => {
    mocks.readJsonResponse
      .mockResolvedValueOnce([order])
      .mockResolvedValueOnce({ orders: [{ orderId, status: 'DELIVERED' }] });
    expect((await read()).status).toBe(409);
  });

  it('reads only the operational plating status even for a custom item without a SKU', async () => {
    mocks.readJsonResponse
      .mockResolvedValueOnce([{ ...order, platingTotalToman: 20 }])
      .mockResolvedValueOnce({ orders: [] })
      .mockResolvedValueOnce({
        orderId,
        fulfillmentStatus: 'IN_PROGRESS',
        items: [{ skuSnapshot: '' }],
      });
    const response = await read();
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ plating: 'IN_PROGRESS' });
    expect(mocks.requestAdminCatalog.mock.calls[2][0]).toBe(
      `/api/v1/operations/plating/orders/${orderId}`,
    );
  });
});

describe('finance opening transition reads', () => {
  const request = new Request('http://admin.local/api/finance/opening/transition?day=2026-12-22');

  beforeEach(() => {
    mocks.cookieGet.mockReset().mockReturnValue({ value: 'session' });
    mocks.currentUser.mockReset();
    mocks.readJsonResponse.mockReset();
    mocks.requestAdminCatalog.mockReset();
  });

  it('requires the manager role in addition to finance permissions', async () => {
    mocks.currentUser.mockResolvedValue({
      roles: ['ADMIN'],
      permissions: ['finance.read', 'finance.approve'],
    });
    expect((await getFinanceOpeningTransition(request)).status).toBe(403);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('forwards the opening date and keeps the response private', async () => {
    mocks.currentUser.mockResolvedValue({
      roles: ['MANAGER'],
      permissions: ['finance.read', 'finance.approve'],
    });
    mocks.requestAdminCatalog.mockResolvedValue(new Response(null));
    mocks.readJsonResponse.mockResolvedValue({ advances: [], receipts: [] });
    const response = await getFinanceOpeningTransition(request);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(mocks.requestAdminCatalog).toHaveBeenCalledWith(
      '/api/v1/finance/opening/transition?day=2026-12-22',
      'session',
      { method: 'GET' },
    );
  });
});

describe('order payment reconciliation reads', () => {
  const orderId = '10000000-0000-4000-8000-000000000001';
  const request = new Request('http://admin.local/api/orders/example/payment-reconciliations');

  beforeEach(() => {
    mocks.cookieGet.mockReset();
    mocks.readJsonResponse.mockReset();
    mocks.requestAdminCatalog.mockReset();
  });

  it('requires a session and a valid order ID before reading payment data', async () => {
    const response = await getOrderPaymentReconciliations(request, {
      params: Promise.resolve({ orderId }),
    });
    expect(response.status).toBe(401);
    mocks.cookieGet.mockReturnValue({ value: 'session' });
    const invalid = await getOrderPaymentReconciliations(request, {
      params: Promise.resolve({ orderId: '' }),
    });
    expect(invalid.status).toBe(400);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('scopes the lookup to the order and preserves the API finance permission denial', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'session' });
    mocks.requestAdminCatalog.mockResolvedValue(new Response(null, { status: 403 }));
    const response = await getOrderPaymentReconciliations(request, {
      params: Promise.resolve({ orderId }),
    });
    expect(response.status).toBe(403);
    expect(mocks.requestAdminCatalog).toHaveBeenCalledExactlyOnceWith(
      `/api/v1/payments/reconciliations?orderId=${orderId}`,
      'session',
    );
  });
});

describe('payment accounting session gate', () => {
  beforeEach(() => {
    mocks.cookieGet.mockReset();
    mocks.currentUser.mockReset();
    mocks.requestAdminCatalog.mockReset();
  });

  it('returns 401 for a missing or expired session and never forwards the request', async () => {
    const invoke = () =>
      forwardPaymentAccounting(request(), '/gateway-settlements', ['finance.record']);
    expect((await invoke()).status).toBe(401);
    expect(mocks.currentUser).not.toHaveBeenCalled();
    mocks.cookieGet.mockReturnValue({ value: 'expired' });
    mocks.currentUser.mockResolvedValue(null);
    expect((await invoke()).status).toBe(401);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it('returns 403 for a valid session without the finance permission', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'session' });
    mocks.currentUser.mockResolvedValue({ roles: ['ADMIN'], permissions: ['finance.read'] });
    const response = await forwardPaymentAccounting(request(), '/gateway-settlements', [
      'finance.record',
    ]);
    expect(response.status).toBe(403);
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });
});

describe.each(operations)('$name critical-operation BFF', ({ invoke }) => {
  beforeEach(() => {
    mocks.cookieGet.mockReset();
    mocks.readJsonResponse.mockReset();
    mocks.requestAdminCatalog.mockReset();
  });

  it('rejects the mutation before contacting the API when the session is missing', async () => {
    mocks.cookieGet.mockReturnValue(undefined);

    const response = await invoke();

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ message: 'Authentication required.' });
    expect(mocks.requestAdminCatalog).not.toHaveBeenCalled();
  });

  it.each([403, 409])('preserves an upstream %s response', async (status) => {
    const payload = { message: status === 403 ? 'Forbidden.' : 'Concurrent operation conflict.' };
    mocks.cookieGet.mockReturnValue({ value: 'admin-session-token' });
    mocks.requestAdminCatalog.mockResolvedValue(new Response(JSON.stringify(payload), { status }));
    mocks.readJsonResponse.mockResolvedValue(payload);

    const response = await invoke();

    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toEqual(payload);
    expect(mocks.requestAdminCatalog).toHaveBeenCalledTimes(1);
    expect(mocks.requestAdminCatalog).toHaveBeenCalledWith(
      expect.stringMatching(/^\/api\/v1\//),
      'admin-session-token',
      expect.objectContaining({ method: expect.stringMatching(/^(POST|PATCH)$/) }),
    );
  });

  it('maps an unavailable upstream service to a controlled 502 response', async () => {
    mocks.cookieGet.mockReturnValue({ value: 'admin-session-token' });
    mocks.requestAdminCatalog.mockImplementation(() => {
      throw new Error('upstream unavailable');
    });

    const response = await invoke();

    expect(response.status).toBe(502);
    expect(await response.json()).toEqual(
      expect.objectContaining({ message: expect.stringContaining('unavailable') }),
    );
  });
});
