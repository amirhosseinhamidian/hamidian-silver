'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';

import { ReconciledOrderRecovery } from '@/components/payments/reconciled-order-recovery';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  isReconciledOrderRecoveryCandidate,
  parsePaymentReconciliations,
  type PaymentReconciliation,
} from '@/lib/payments/payment-operations-model';
import { formatAdminToman } from '@/lib/presentation/formatters';

export function OrderPaymentReconciliations({
  orderId,
  canRecover,
}: Readonly<{ orderId: string; canRecover: boolean }>) {
  const router = useRouter();
  const [rows, setRows] = useState<readonly PaymentReconciliation[] | 'error' | null>(null);
  const [requestVersion, setRequestVersion] = useState(0);
  const [recovered, setRecovered] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(
          `/api/orders/${encodeURIComponent(orderId)}/payment-reconciliations`,
          {
            cache: 'no-store',
            signal: controller.signal,
          },
        );
        const data = response.ok ? parsePaymentReconciliations(await response.json()) : null;
        if (!data || data.some((row) => row.paymentAttempt.payment.order.id !== orderId)) {
          throw new Error('Invalid reconciliation response for this order.');
        }
        if (!controller.signal.aborted) setRows(data);
      } catch {
        if (!controller.signal.aborted) setRows('error');
      }
    }
    void load();
    return () => controller.abort();
  }, [orderId, requestVersion]);

  function reload() {
    setRows(null);
    setRequestVersion((version) => version + 1);
  }

  if (rows?.length === 0 && !recovered) return null;

  return (
    <Card title="مغایرت‌گیری پرداخت">
      <div className="space-y-4">
        {recovered ? (
          <Alert tone="success">سفارش بازیابی شد و مغایرت در سابقه ثبت شد.</Alert>
        ) : null}
        {rows === null ? (
          <p role="status" className="text-sm text-[var(--admin-color-muted)]">
            در حال دریافت مغایرت‌های سفارش…
          </p>
        ) : rows === 'error' ? (
          <>
            <Alert tone="danger">دریافت مغایرت‌های این سفارش ناموفق بود.</Alert>
            <Button type="button" variant="outline" size="sm" onClick={reload}>
              تلاش دوباره
            </Button>
          </>
        ) : (
          <>
            {rows.map((row) => (
              <div
                key={row.id}
                className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={row.status === 'OPEN' ? 'warning' : 'success'}>
                    {row.status === 'OPEN' ? 'مغایرت باز' : 'رفع‌شده'}
                  </Badge>
                  <span className="text-sm font-bold">{formatAdminToman(row.amountToman)}</span>
                  <span className="text-sm text-[var(--admin-color-muted)]">
                    مرجع پرداخت <bdi>{row.providerReference}</bdi>
                  </span>
                </div>
                <p className="break-words text-sm">{row.reason}</p>
                {row.resolutionNote ? (
                  <p className="whitespace-pre-wrap break-words text-sm">
                    <strong>یادداشت بررسی</strong> {row.resolutionNote}
                  </p>
                ) : null}
                {canRecover && isReconciledOrderRecoveryCandidate(row) ? (
                  <ReconciledOrderRecovery
                    row={row}
                    onRecovered={() => {
                      setRecovered(true);
                      reload();
                      router.refresh();
                    }}
                  />
                ) : null}
              </div>
            ))}
            {rows.length ? (
              <ButtonLink
                href={`/reconciliations?orderId=${encodeURIComponent(orderId)}`}
                variant="outline"
                size="sm"
              >
                مشاهده در مغایرت‌گیری مالی
              </ButtonLink>
            ) : null}
          </>
        )}
      </div>
    </Card>
  );
}
