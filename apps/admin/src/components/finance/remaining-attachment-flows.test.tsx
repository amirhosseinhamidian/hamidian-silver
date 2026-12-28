import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';

import { FundMovementForm } from '@/components/finance-funds/fund-movement-form';
import type { Fund } from '@/components/finance-funds/fund-movement-display';
import { FinanceReportDocuments } from '@/components/financial-reports/finance-reports-v2-tabs';
import { SupplementalReceipt } from '@/components/orders/order-adjustments';
import { RefundPayoutForm } from '@/components/refunds/refund-queue-forms';
import type { AdminOrder } from '@/lib/orders/orders-model';
import type { Refund } from '@/lib/refunds/refund-queue';
import { FinanceDocuments } from './finance-documents';

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

afterEach(() => vi.unstubAllGlobals());

const id = '10000000-0000-4000-8000-000000000001';
const fileId = '10000000-0000-4000-8000-000000000002';
const receipt = new File(['mock document'], 'receipt.png', { type: 'image/png' });
const invoice = new File(['mock document'], 'invoice.pdf', { type: 'application/pdf' });

function choose(label: string, file: File) {
  fireEvent.change(screen.getByLabelText(label, { selector: 'input' }), {
    target: { files: [file] },
  });
}

function send(label: string) {
  fireEvent.click(screen.getByRole('button', { name: label }));
}

function failedOnce(path: string, success: object) {
  const bodies: FormData[] = [];
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    expect(url).toBe(path);
    expect(init?.method).toBe('POST');
    expect(init?.body).toBeInstanceOf(FormData);
    bodies.push(init?.body as FormData);
    return Response.json(success, { status: bodies.length === 1 ? 502 : 201 });
  });
  vi.stubGlobal('fetch', request);
  return bodies;
}

it('resubmits the same fund movement and attachment after an ambiguous error', async () => {
  const fund: Fund = {
    id,
    name: 'صندوق آزمایشی',
    description: null,
    goal: null,
    progressPercent: null,
    allocationMode: 'MANUAL',
    allocationValue: null,
    allocationActive: false,
    accountId: null,
    accountLabel: null,
    location: null,
    valueToman: null,
    valueUsd: null,
    costBasisToman: null,
    changeToman: null,
    usdRate: null,
    positions: [],
    createdAt: '2026-12-27T00:00:00Z',
    archivedAt: null,
    archiveReason: null,
  };
  const onSaved = vi.fn();
  const bodies = failedOnce(`/api/finance/funds/${id}/movements`, {});
  const { container } = render(
    <FundMovementForm
      fund={fund}
      kind="DEPOSIT"
      onSaved={onSaved}
      access={{
        canRecord: true,
        canCorrect: false,
        canReadDocuments: false,
        canWriteDocuments: true,
        canManageAccounts: false,
        canSelectAccount: false,
      }}
    />,
  );
  const amount = screen.getByRole('textbox', { name: 'مقدار واقعی' });
  fireEvent.change(amount, { target: { value: '80000' } });
  choose('رسید و مستندات (اختیاری)', invoice);
  const day = container.querySelector<HTMLInputElement>('input[name="day"]');
  expect(day).not.toBeNull();
  day!.value = '2026-12-27';
  fireEvent.submit(container.querySelector('form')!);
  await screen.findByText(/همان درخواست را دوباره/);
  expect(amount).toBeDisabled();
  expect(screen.getByRole('button', { name: 'حذف invoice.pdf' })).toBeDisabled();
  send('تأیید ثبت گردش');
  await waitFor(() => expect(onSaved).toHaveBeenCalledOnce());
  expect(bodies[1]).toBe(bodies[0]);
  expect(bodies[0].get('quantity')).toBe('80000');
  expect((bodies[0].get('files') as File).name).toBe('invoice.pdf');
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
});

it('requires a receipt for a staged refund and reuses the full multipart submission on retry', async () => {
  const row: Refund = {
    id,
    orderId: fileId,
    orderNumber: 'HS-TEST',
    channel: 'WEBSITE',
    customer: 'مشتری آزمایشی',
    status: 'PENDING',
    amountToman: 200000,
    paidToman: 0,
    remainingToman: 200000,
    reason: null,
    createdAt: '2026-12-27T00:00:00Z',
    confirmedAt: null,
    disbursements: [],
  };
  const onSaved = vi.fn();
  const bodies = failedOnce(`/api/finance/refund-queue/${id}/disbursements`, row);
  render(<RefundPayoutForm row={row} canSelect={false} canManage={false} onSaved={onSaved} />);
  fireEvent.click(screen.getByRole('checkbox', { name: 'وجه به مشتری واریز شده است.' }));
  send('ثبت بازپرداخت');
  expect(await screen.findByRole('alert')).toHaveTextContent('تصویر رسید معتبر');
  expect(bodies).toHaveLength(0);
  choose('تصویر رسید بازپرداخت', receipt);
  send('ثبت بازپرداخت');
  await screen.findByText(/همان درخواست را دوباره/);
  expect(screen.getByRole('button', { name: 'حذف receipt.png' })).toBeDisabled();
  send('ثبت بازپرداخت');
  await waitFor(() => expect(onSaved).toHaveBeenCalledWith(row));
  expect(bodies[1]).toBe(bodies[0]);
  expect((bodies[0].get('receipt') as File).name).toBe('receipt.png');
  expect(bodies[0].get('amountToman')).toBe('200000');
});

it('keeps the supplemental receipt under the same idempotency key and clears the draft after success', async () => {
  const order: AdminOrder = {
    id,
    orderNumber: 'HS-TEST',
    status: 'PENDING_PAYMENT',
    customerNote: null,
    merchandiseTotalToman: 200000,
    platingTotalToman: 0,
    discountTotalToman: 0,
    shippingTotalToman: 0,
    taxTotalToman: 0,
    grandTotalToman: 200000,
    payment: null,
    shipment: null,
    reservationExpiresAt: '',
    paidAt: null,
    cancelledAt: null,
    deliveredAt: null,
    createdAt: '',
    updatedAt: '',
    shippingSelection: null,
    returnAuthorization: null,
    customer: { id: fileId, name: null, phone: '' },
    address: null,
    items: [],
    timeline: [],
  };
  const bodies: FormData[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (path: string, init?: RequestInit) => {
      if (path === '/api/finance/accounts/options') {
        return Response.json([
          {
            id: fileId,
            label: 'حساب آزمایشی',
            kind: 'BANK',
            isActive: true,
            defaults: ['SOCIAL_RECEIPT'],
          },
        ]);
      }
      expect(path).toBe(`/api/orders/${id}/receipt`);
      bodies.push(init?.body as FormData);
      return Response.json({}, { status: bodies.length === 1 ? 502 : 201 });
    }),
  );
  render(<SupplementalReceipt order={order} />);
  send('افزودن رسید دریافت');
  expect(await screen.findByRole('combobox')).toHaveTextContent('حساب آزمایشی');
  choose('تصویر رسید', receipt);
  send('ثبت رسید');
  await screen.findByText(/همان درخواست را دوباره/);
  expect(screen.getByRole('button', { name: 'حذف receipt.png' })).toBeDisabled();
  send('ثبت رسید');
  await screen.findByText('رسید برای بررسی ثبت شد.');
  expect(bodies[1]).toBe(bodies[0]);
  expect(bodies[0].get('idempotencyKey')).toBeTruthy();
  expect((bodies[0].get('file') as File).name).toBe('receipt.png');
  send('افزودن رسید دریافت');
  expect(screen.queryByText('receipt.png')).not.toBeInTheDocument();
});

it('refreshes only the document collection after a retry and clears drafts on changing owners', async () => {
  const path = `/api/finance/plating-expenses/${id}/documents`;
  const nextPath = `/api/finance/plating-expenses/${fileId}/documents`;
  let posts = 0;
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    expect([path, nextPath]).toContain(url);
    if (init?.method === 'POST') {
      expect(url).toBe(path);
      expect(((init.body as FormData).get('files') as File).name).toBe('invoice.pdf');
      posts++;
      return Response.json({}, { status: posts === 1 ? 502 : 201 });
    }
    return Response.json(
      posts > 1 && url === path ? [{ id: fileId, mimeType: 'application/pdf' }] : [],
    );
  });
  vi.stubGlobal('fetch', request);
  const { rerender } = render(<FinanceDocuments path={path} write />);
  choose('انتخاب مستند', invoice);
  send('افزودن مستندات');
  await screen.findByRole('alert');
  expect(screen.getByText('invoice.pdf')).toBeVisible();
  send('افزودن مستندات');
  expect(await screen.findByRole('link', { name: 'دریافت فایل اصلی مستند ۱' })).toHaveAttribute(
    'href',
    `${path}/${fileId}`,
  );
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
  choose('انتخاب مستند', invoice);
  rerender(<FinanceDocuments path={nextPath} write />);
  expect(screen.queryByText('invoice.pdf')).not.toBeInTheDocument();
  expect(screen.queryByRole('link', { name: 'دریافت فایل اصلی مستند ۱' })).not.toBeInTheDocument();
  await waitFor(() => expect(request).toHaveBeenCalledWith(nextPath, expect.anything()));
});

it('shows compact report attachments without exposing order receipts to finance-only readers', async () => {
  const endpoint = '/api/finance/reports-v2';
  const request = vi.fn(async () =>
    Response.json({
      present: 1,
      eligible: 1,
      total: 1,
      limit: 25,
      rows: [
        {
          source: 'EXPENSE',
          id,
          day: '2026-12-27',
          title: 'هزینه آزمایشی',
          files: [
            {
              id: fileId,
              owner: 'expense',
              ownerId: id,
              mimeType: 'application/pdf',
              category: 'INVOICE',
            },
            { id, owner: 'payment', ownerId: id, mimeType: 'image/png', category: 'RECEIPT' },
          ],
        },
      ],
    }),
  );
  vi.stubGlobal('fetch', request);
  render(
    <FinanceReportDocuments
      endpoint={endpoint}
      query=""
      includesOrderReceipts={false}
      status=""
      setStatus={vi.fn()}
    />,
  );
  expect(await screen.findByRole('link', { name: 'دریافت فایل اصلی فاکتور ۱' })).toHaveAttribute(
    'href',
    `/api/finance/cash-flow/documents/expense/${id}/${fileId}`,
  );
  expect(screen.queryByRole('link', { name: /دریافت فایل اصلی رسید/ })).not.toBeInTheDocument();
  expect(request).toHaveBeenCalledTimes(1);
});
