'use client';

import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { PaymentReconciliation } from '@/lib/payments/payment-operations-model';
import { formatAdminInteger, formatAdminToman } from '@/lib/presentation/formatters';

type StockLine = { variantId: string; required: number; available: number };

function isStockLine(value: unknown): value is StockLine {
  if (!value || typeof value !== 'object') return false;
  const row = value as Partial<StockLine>;
  return (
    typeof row.variantId === 'string' &&
    typeof row.required === 'number' &&
    typeof row.available === 'number'
  );
}

export function ReconciledOrderRecovery({
  row,
  onRecovered,
}: Readonly<{ row: PaymentReconciliation; onRecovered: () => void }>) {
  const noteId = useId();
  const [stock, setStock] = useState<StockLine[] | null>(null);
  const [note, setNote] = useState('');
  const [refundChecked, setRefundChecked] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function recover(dryRun: boolean) {
    if (pending) return;
    setPending(true);
    setError('');
    if (dryRun) {
      setStock(null);
      setRefundChecked(false);
    }
    try {
      const response = await fetch(
        `/api/payments/reconciliations/${encodeURIComponent(row.id)}/recover-order`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            dryRun,
            expectedAttemptId: row.paymentAttempt.id,
            expectedOrderNumber: row.paymentAttempt.payment.order.orderNumber,
            expectedAmountToman: row.amountToman,
            ...(!dryRun && {
              noExternalRefundConfirmed: refundChecked,
              resolutionNote: note.trim(),
            }),
          }),
        },
      );
      const result = await response.json();
      if (!response.ok) {
        setStock(null);
        const message = result?.error?.message;
        setError(
          response.status === 409 && typeof message === 'string'
            ? message
            : 'بررسی بازیابی انجام نشد. دسترسی و وضعیت سرویس پرداخت را بررسی کنید.',
        );
        return;
      }
      if (result?.success && (!dryRun || result.alreadyVerified)) {
        onRecovered();
      } else if (
        result?.dryRun === true &&
        Array.isArray(result.stock) &&
        result.stock.every(isStockLine)
      ) {
        setStock(result.stock);
      } else {
        setError('نتیجهٔ پیش‌نمایش قابل خواندن نیست.');
      }
    } catch {
      setStock(null);
      setError('ارتباط با سرویس پرداخت برقرار نشد.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="بازیابی سفارش منقضی‌شده">
      <div className="space-y-3">
        <Button
          type="button"
          variant="outline"
          loading={pending && !stock}
          disabled={pending}
          onClick={() => void recover(true)}
        >
          پیش‌نمایش بازیابی
        </Button>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {stock ? (
          <>
            <Alert tone="info">
              پرداخت {formatAdminToman(row.amountToman)} در درگاه تأیید شد. ثبت بازیابی موجودی آزاد
              را کسر می‌کند و سفارش را به وضعیت پرداخت‌شده می‌برد.
            </Alert>
            <ul className="space-y-1 text-sm">
              {stock.map(({ variantId, required, available }) => (
                <li key={variantId}>
                  تعداد موردنیاز {formatAdminInteger(required)}، موجودی آزاد{' '}
                  {formatAdminInteger(available)}
                </li>
              ))}
            </ul>
            <Checkbox
              label="در پنل ایران‌درگاه بررسی کردم که وجه برگشت یا استرداد نشده است."
              checked={refundChecked}
              disabled={pending}
              onChange={(event) => setRefundChecked(event.currentTarget.checked)}
            />
            <FormField id={noteId} label="یادداشت بررسی و بازیابی" required>
              {(controlProps) => (
                <Textarea
                  {...controlProps}
                  value={note}
                  maxLength={1000}
                  disabled={pending}
                  onChange={(event) => setNote(event.currentTarget.value)}
                />
              )}
            </FormField>
            <Button
              type="button"
              loading={pending}
              disabled={!refundChecked || note.trim().length < 3}
              onClick={() => void recover(false)}
            >
              تأیید و بازیابی سفارش
            </Button>
          </>
        ) : null}
      </div>
    </Card>
  );
}
