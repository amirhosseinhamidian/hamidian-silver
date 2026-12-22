'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import type { AdminOrderItem } from '@/lib/orders/orders-model';

type ChangeSource = components['schemas']['SetOrderStockSourceDto'];

export function OrderStockSource({ orderId, item }: { orderId: string; item: AdminOrderItem }) {
  const label = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const attempt = useRef<{ reason: string; requestId: string } | undefined>(undefined);
  const expectedSource = item.stockSource ?? 'SUPPLIER';
  const source = expectedSource === 'DEDICATED' ? 'SUPPLIER' : 'DEDICATED';
  const sourceLabel = source === 'DEDICATED' ? 'موجودی اختصاصی گالری' : 'تأمین بیرونی';

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 3) {
      setError('دلیل تغییر را با حداقل سه نویسه ثبت کنید.');
      return;
    }
    if (attempt.current?.reason !== reason)
      attempt.current = { reason, requestId: crypto.randomUUID() };
    const body: ChangeSource = {
      source,
      expectedSource,
      reason,
      requestId: attempt.current.requestId,
    };
    setError('');
    setSaving(true);
    try {
      const response = await fetch(`/api/orders/${orderId}/items/${item.id}/stock-source`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        const payload = await response.json().catch(() => null);
        const message = payload?.error?.message ?? payload?.message;
        setError(
          typeof message === 'string' && /[آ-ی]/.test(message)
            ? message
            : 'تغییر منبع ممکن نشد. وضعیت موجودی و سفارش را بررسی کنید.',
        );
        return;
      }
      attempt.current = undefined;
      setOpen(false);
      router.refresh();
    } catch {
      setError('ارتباط با بخش سفارش برقرار نشد. می‌توانید درخواست را دوباره بفرستید.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Dialog
      key={expectedSource}
      open={open}
      onOpenChange={(value) => {
        if (!saving) {
          setOpen(value);
          setError('');
        }
      }}
    >
      <DialogTrigger asChild>
        <Button type="button" size="sm" variant="outline">
          تغییر منبع تأمین
        </Button>
      </DialogTrigger>
      <DialogContent
        size="sm"
        title="تغییر منبع تأمین"
        description={item.productName + ' · منبع تازه ' + sourceLabel}
      >
        <form onSubmit={submit} className="space-y-3">
          <FormField id={label} label="دلیل تغییر منبع" required>
            {(control) => (
              <Textarea {...control} name="reason" maxLength={500} required disabled={saving} />
            )}
          </FormField>
          {error && (
            <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
              {error}
            </p>
          )}
          <Button type="submit" disabled={saving}>
            {saving ? 'در حال ثبت…' : 'تأیید تغییر منبع'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
