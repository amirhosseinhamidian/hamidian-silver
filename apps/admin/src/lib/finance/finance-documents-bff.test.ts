import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  cookie: vi.fn(),
  currentUser: vi.fn(),
  catalog: vi.fn(),
}));

vi.mock('next/headers', () => ({ cookies: async () => ({ get: mocks.cookie }) }));
vi.mock('@/lib/auth/session', () => ({ getAdminCurrentUser: mocks.currentUser }));
vi.mock('@/lib/catalog/catalog-api', () => ({
  requestAdminCatalog: mocks.catalog,
  readJsonResponse: vi.fn(),
}));

import { GET as readCashDocument } from '@/app/api/finance/cash-flow/[[...path]]/route';
import {
  GET as readSupplierDocument,
  POST as writeSupplierDocument,
} from '@/app/api/finance/supplier-transfers/[[...path]]/route';
import { GET as readReceipt } from '@/app/api/payment-receipts/[attemptId]/route';

const ownerId = '12000000-0000-4000-8000-000000000001';
const fileId = '12000000-0000-4000-8000-000000000002';

function request(path: string, method = 'GET', body?: FormData) {
  return new Request('http://admin.local/api/' + path, { method, body });
}

function context(...path: string[]) {
  return { params: Promise.resolve({ path }) };
}

beforeEach(() => {
  mocks.cookie.mockReset();
  mocks.currentUser.mockReset();
  mocks.catalog.mockReset();
});

it('denies a missing or expired session before forwarding a financial document read', async () => {
  const get = () =>
    readSupplierDocument(
      request('finance/supplier-transfers'),
      context(ownerId, 'documents', fileId),
    );
  expect((await get()).status).toBe(401);
  expect(mocks.currentUser).not.toHaveBeenCalled();
  mocks.cookie.mockReturnValue({ value: 'expired' });
  mocks.currentUser.mockResolvedValue(null);
  expect((await get()).status).toBe(401);
  expect(mocks.catalog).not.toHaveBeenCalled();
});

it('keeps the read and write permissions independent and forwards an allowed multipart write', async () => {
  mocks.cookie.mockReturnValue({ value: 'session' });
  const file = new File(['%PDF-1.7'], 'fixture.pdf', { type: 'application/pdf' });
  const data = new FormData();
  data.set('files', file);
  const upload = () =>
    writeSupplierDocument(
      request('finance/supplier-transfers', 'POST', data),
      context(ownerId, 'documents', 'INVOICE'),
    );
  mocks.currentUser.mockResolvedValue({
    roles: ['ADMIN'],
    permissions: ['finance.read', 'finance.documents.read'],
  });
  expect((await upload()).status).toBe(403);
  mocks.currentUser.mockResolvedValue({
    roles: ['ADMIN'],
    permissions: ['finance.read', 'finance.documents.write'],
  });
  expect(
    (
      await readSupplierDocument(
        request('finance/supplier-transfers'),
        context(ownerId, 'documents', fileId),
      )
    ).status,
  ).toBe(403);
  expect(mocks.catalog).not.toHaveBeenCalled();
  mocks.catalog.mockResolvedValue(Response.json({ documents: [] }, { status: 201 }));
  expect((await upload()).status).toBe(201);
  expect(mocks.catalog).toHaveBeenCalledWith(
    `/api/v1/finance/supplier-transfers/${ownerId}/documents/INVOICE`,
    'session',
    expect.objectContaining({ method: 'POST', body: expect.anything() }),
  );
});

it('keeps the owner scoped in cash flow and preserves original download bytes and private headers', async () => {
  mocks.cookie.mockReturnValue({ value: 'session' });
  mocks.currentUser.mockResolvedValue({
    roles: ['ADMIN'],
    permissions: ['finance.read', 'finance.documents.read'],
  });
  const bytes = 'fixture private document';
  mocks.catalog
    .mockResolvedValueOnce(
      new Response(bytes, {
        headers: {
          'Content-Type': 'application/octet-stream',
          'Content-Disposition': 'attachment; filename="fixture.pdf"',
        },
      }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 404 }));
  const get = (owner: string) =>
    readCashDocument(
      request('finance/cash-flow'),
      context('documents', 'supplier-return', owner, fileId),
    );
  const download = await get(ownerId);
  expect(download.status).toBe(200);
  expect(download.headers.get('Cache-Control')).toBe('private, no-store');
  expect(download.headers.get('X-Content-Type-Options')).toBe('nosniff');
  expect(download.headers.get('Content-Disposition')).toBe('attachment; filename="fixture.pdf"');
  expect(await download.text()).toBe(bytes);
  expect(mocks.catalog).toHaveBeenCalledWith(
    `/api/v1/finance/cash-flow/documents/supplier-return/${ownerId}/${fileId}`,
    'session',
    {},
  );
  expect((await get(fileId)).status).toBe(404);
  expect(mocks.catalog).toHaveBeenLastCalledWith(
    `/api/v1/finance/cash-flow/documents/supplier-return/${fileId}/${fileId}`,
    'session',
    {},
  );
});

it('preserves the payment API permission denial and keeps an accepted receipt private', async () => {
  const read = () =>
    readReceipt(request('payment-receipts'), { params: Promise.resolve({ attemptId: fileId }) });
  expect((await read()).status).toBe(401);
  expect(mocks.catalog).not.toHaveBeenCalled();
  mocks.cookie.mockReturnValue({ value: 'session' });
  mocks.catalog.mockResolvedValueOnce(new Response(null, { status: 403 }));
  expect((await read()).status).toBe(403);
  mocks.catalog.mockResolvedValueOnce(
    new Response('fixture image', { headers: { 'Content-Type': 'image/png' } }),
  );
  const receipt = await read();
  expect(receipt.status).toBe(200);
  expect(receipt.headers.get('Cache-Control')).toBe('private, no-store, max-age=0');
  expect(receipt.headers.get('Content-Type')).toBe('image/png');
  expect(await receipt.text()).toBe('fixture image');
});
