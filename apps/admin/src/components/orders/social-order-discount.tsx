'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import type { components } from '@hamidian/contracts';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { formatAdminToman, parseAdminWholeToman } from '@/lib/presentation/formatters';

export function SocialOrderDiscount({
  orderId,
  discountToman,
  grandTotalToman,
  receivedToman,
}: Readonly<{
  orderId: string;
  discountToman: number;
  grandTotalToman: number;
  receivedToman: number;
}>) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [amount, setAmount] = useState(String(discountToman));
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const submitting = useRef(false);
  const gross = grandTotalToman + discountToman;
  const amountToman = amount.trim() ? parseAdminWholeToman(amount) : 0;
  const finalTotal = amountToman !== null && amountToman < gross ? gross - amountToman : null;
  const amountError =
    finalTotal === null
      ? 'تخفیف را به تومان و کمتر از جمع پیش از تخفیف وارد کنید.'
      : finalTotal < receivedToman
        ? 'مبلغ نهایی پس از تخفیف نباید از دریافتی تأییدشده کمتر باشد.'
        : '';

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current || amountToman === null || amountError) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 3) {
      setError('دلیل اصلاح تخفیف را وارد کنید.');
      return;
    }

    const input: components['schemas']['UpdateSocialOrderDiscountDto'] = {
      discountToman: amountToman,
      expectedGrandTotalToman: grandTotalToman,
      expectedDiscountToman: discountToman,
      reason,
    };
    submitting.current = true;
    setSaving(true);
    setError('');
    try {
      const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/social-discount`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(input),
      });
      const result = await response.json();
      if (!response.ok) {
        const message = result?.error?.message ?? result?.message;
        throw new Error(
          typeof message === 'string' && /[آ-ی]/.test(message)
            ? message
            : 'ذخیرهٔ تخفیف انجام نشد.',
        );
      }
      setSuccess(
        result.balanceToman === 0
          ? 'تخفیف اصلاح شد و سفارش وارد آماده‌سازی شد.'
          : 'تخفیف سفارش اصلاح شد.',
      );
      setOpen(false);
      router.refresh();
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ذخیرهٔ تخفیف انجام نشد.');
    } finally {
      submitting.current = false;
      setSaving(false);
    }
  }

  return (
    <div className="mt-3 space-y-2">
      {success && (
        <p role="status" className="text-sm text-[var(--admin-color-success)]">
          {success}
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (submitting.current) return;
          if (next) {
            setAmount(String(discountToman));
            setError('');
            setSuccess('');
          }
          setOpen(next);
        }}
      >
        <DialogTrigger asChild>
          <Button variant="outline" size="sm">
            ویرایش تخفیف سفارش سوشال
          </Button>
        </DialogTrigger>
        <DialogContent title="ویرایش تخفیف کل فاکتور" size="sm">
          <form className="space-y-3" onSubmit={(event) => void save(event)}>
            <dl className="grid gap-1 text-sm">
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>جمع پیش از تخفیف</dt>
                <dd>{formatAdminToman(gross)}</dd>
              </div>
              <div className="flex flex-wrap justify-between gap-x-2">
                <dt>دریافتی تأییدشده</dt>
                <dd>{formatAdminToman(receivedToman)}</dd>
              </div>
            </dl>
            <FormField
              id="edit-social-discount"
              label="تخفیف کل فاکتور (تومان)"
              error={amountError}
            >
              {(control) => (
                <MoneyInput
                  {...control}
                  wholeToman
                  value={amount}
                  onChange={(event) => setAmount(event.target.value)}
                  disabled={saving}
                />
              )}
            </FormField>
            <FormField id="edit-social-discount-reason" label="دلیل اصلاح تخفیف" required>
              {(control) => (
                <Textarea
                  {...control}
                  name="reason"
                  rows={2}
                  minLength={3}
                  maxLength={500}
                  required
                  disabled={saving}
                />
              )}
            </FormField>
            {finalTotal !== null && !amountError && (
              <dl className="grid gap-1 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3 text-sm">
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt>مبلغ نهایی</dt>
                  <dd>{formatAdminToman(finalTotal)}</dd>
                </div>
                <div className="flex flex-wrap justify-between gap-x-2">
                  <dt>مانده پس از اصلاح</dt>
                  <dd>{formatAdminToman(finalTotal - receivedToman)}</dd>
                </div>
              </dl>
            )}
            {error && <Alert tone="danger">{error}</Alert>}
            <Button
              type="submit"
              loading={saving}
              disabled={Boolean(amountError) || amountToman === discountToman}
            >
              ذخیرهٔ تخفیف
            </Button>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
