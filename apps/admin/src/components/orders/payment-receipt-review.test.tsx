import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PaymentReceiptReview } from '@/components/orders/payment-receipt-review';
import type { AdminPaymentAttempt } from '@/lib/orders/orders-model';

const refresh = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

vi.mock('@/components/ui/dual-calendar-picker', () => ({
  DualCalendarPicker: ({
    label,
    onChange,
  }: {
    label: string;
    onChange: (value: string) => void;
  }) => (
    <label>
      {label}
      <input onChange={(event) => onChange(event.target.value)} />
    </label>
  ),
}));

vi.mock('@/components/ui/select', () => ({
  Select: ({
    id,
    value,
    options,
    onValueChange,
  }: {
    id: string;
    value: string;
    options: { value: string; label: string }[];
    onValueChange: (value: string) => void;
  }) => (
    <select id={id} value={value} onChange={(event) => onValueChange(event.target.value)}>
      <option value="">انتخاب کنید</option>
      {options.map((option) => (
        <option key={option.value} value={option.value}>
          {option.label}
        </option>
      ))}
    </select>
  ),
}));

afterEach(() => {
  vi.unstubAllGlobals();
  refresh.mockClear();
});

const attempt: AdminPaymentAttempt = {
  id: '40000000-0000-4000-8000-000000000001',
  provider: 'card_to_card',
  status: 'AWAITING_REVIEW',
  amountToman: 1_250_000,
  providerReference: null,
  failureCode: null,
  failureMessage: null,
  verifiedAt: null,
  receiptMimeType: 'image/jpeg',
  receiptOriginalName: 'receipt.jpg',
  receiptSizeBytes: 150_000,
  receiptUploadedAt: '2026-09-19T10:00:00.000Z',
  createdAt: '2026-09-19T10:00:00.000Z',
};

describe('PaymentReceiptReview', () => {
  it('requires a rejection reason and sends it to the receipt rejection endpoint', async () => {
    const request = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ success: true }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', request);

    render(<PaymentReceiptReview attempt={attempt} canConfirm />);

    fireEvent.click(screen.getByRole('button', { name: 'رد رسید' }));
    fireEvent.change(screen.getByLabelText('دلیل رد رسید'), {
      target: { value: 'تصویر رسید خوانا نیست.' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تأیید رد رسید' }));

    await waitFor(() => {
      expect(request).toHaveBeenCalledWith(
        '/api/payment-receipts/40000000-0000-4000-8000-000000000001',
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ reason: 'تصویر رسید خوانا نیست.' }),
        },
      );
    });
    expect(
      await screen.findByText('رسید رد شده و امکان ثبت رسید جدید برای مشتری باز است.'),
    ).toBeInTheDocument();
    expect(refresh).toHaveBeenCalled();
  });

  it('requires a matching bank movement before sending confirmation', async () => {
    const bankId = '40000000-0000-4000-8000-000000000002';
    const request = vi.fn(async (path: string, init?: RequestInit) => {
      if (!init?.method && !path.endsWith('bank-options')) {
        return new Response('fixture image', { headers: { 'Content-Type': 'image/jpeg' } });
      }
      const body = path.endsWith('bank-options')
        ? [{ id: bankId, label: 'بانک آزمایشی' }]
        : { success: true };
      return new Response(JSON.stringify(body), { status: 200 });
    });
    vi.stubGlobal('fetch', request);
    render(<PaymentReceiptReview attempt={attempt} canConfirm />);

    fireEvent.click(screen.getByRole('button', { name: 'تأیید رسید و پرداخت' }));
    await screen.findByRole('option', { name: 'بانک آزمایشی' });
    fireEvent.change(screen.getByLabelText(/^حساب\ مقصد/), { target: { value: bankId } });
    fireEvent.change(screen.getByLabelText(/^مرجع\ گردش\ بانک/), { target: { value: 'TEST-123' } });
    fireEvent.change(screen.getByLabelText('زمان وصول به وقت تهران'), {
      target: { value: '1405/06/28 10:30' },
    });
    fireEvent.change(screen.getByLabelText(/^مبلغ\ وصول‌شده\ \(تومان\)/), {
      target: { value: '۱' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تأیید وصول' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'مبلغ گردش بانک با مبلغ ثبت‌شدهٔ رسید مطابقت ندارد.',
    );
    expect(request.mock.calls.filter(([, init]) => init?.method === 'POST')).toHaveLength(0);

    fireEvent.change(screen.getByLabelText(/^مبلغ\ وصول‌شده\ \(تومان\)/), {
      target: { value: '۱٬۲۵۰٬۰۰۰' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'تأیید وصول' }));
    await waitFor(() =>
      expect(request).toHaveBeenLastCalledWith(
        '/api/payment-receipts/40000000-0000-4000-8000-000000000001',
        {
          cache: 'no-store',
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            accountId: bankId,
            bankReference: 'TEST-123',
            receivedAt: '2026-09-19T10:30:00+03:30',
            amountToman: 1250000,
          }),
        },
      ),
    );
    expect(await screen.findByRole('button', { name: 'رسید تأیید شده' })).toBeVisible();
  });
});
