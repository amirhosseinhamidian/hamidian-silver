'use client';

import { useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';

export function SocialOrderPreference({
  orderId,
  smsEnabled,
  canEdit,
}: {
  orderId: string;
  smsEnabled: boolean;
  canEdit: boolean;
}) {
  const [enabled, setEnabled] = useState(smsEnabled);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const pending = useRef(false);

  async function save() {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError('');
    try {
      const response = await fetch(
        `/api/orders/${encodeURIComponent(orderId)}/social-preferences`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ customerSmsEnabled: !enabled }),
        },
      );
      if (!response.ok) throw new Error('ذخیرهٔ تنظیم پیامک انجام نشد.');
      const result = (await response.json()) as { customerSmsEnabled: boolean };
      setEnabled(result.customerSmsEnabled);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ارتباط با سرویس سفارش برقرار نشد.');
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  return (
    <Card title="پیامک مشتری">
      <div className="flex flex-wrap items-center gap-3">
        <p role="status" className="text-sm">
          {enabled ? 'پیامک این سفارش فعال است.' : 'پیامک این سفارش غیرفعال است.'}
        </p>
        {canEdit && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            loading={busy}
            onClick={() => void save()}
          >
            {enabled ? 'غیرفعال کردن پیامک' : 'فعال کردن پیامک'}
          </Button>
        )}
      </div>
      {error && (
        <p role="alert" className="mt-2 text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
    </Card>
  );
}
