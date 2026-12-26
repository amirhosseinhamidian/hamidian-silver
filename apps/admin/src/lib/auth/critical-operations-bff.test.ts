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
