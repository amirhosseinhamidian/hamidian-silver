'use client';

import Link from 'next/link';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import { periodRange, summarize, type ReportRow } from '@/lib/supplier-transfers/report';
import { toman } from './supplier-transfer-report';
import { useTransferResource } from './use-transfer-resource';

export function SupplierTransferProfile({ supplierId }: { supplierId: string }) {
  const range = periodRange('monthly');
  const params = new URLSearchParams({ ...range, supplierId });
  const stats = useTransferResource<ReportRow[]>(`/report?${params}`);
  const result = stats.value && summarize(stats.value, range, 'monthly').totals;
  return (
    <section className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3 text-sm">
      <h3 className="font-bold">واریزی‌های این ماه</h3>
      {stats.loading && <p role="status">در حال دریافت آمار واریزی‌ها…</p>}
      {stats.error && <p role="alert">{stats.error}</p>}
      {result && (
        <p>
          {formatAdminInteger(result.count)} واریزی به مبلغ {toman(result.paid)} · برگشت{' '}
          {toman(result.returned)}
        </p>
      )}
      <Link
        className="underline"
        href={`/supplier-transfers?supplierId=${encodeURIComponent(supplierId)}`}
      >
        روند، سوابق و مستندات واریزی
      </Link>
    </section>
  );
}
