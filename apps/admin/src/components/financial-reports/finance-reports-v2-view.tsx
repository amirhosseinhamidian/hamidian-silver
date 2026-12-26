'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import type { AdminPermission } from '@/lib/auth/access-control';
import {
  dashboardPresets,
  dashboardRange,
  type DashboardPreset,
} from '@/lib/finance/dashboard-period';
import { rangeLabel, validRange, type DateRange } from '@/lib/finance/report-period';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import {
  FinanceReportCash,
  FinanceReportDocuments,
  FinanceReportPerformance,
  FinanceReportSuppliers,
} from './finance-reports-v2-tabs';

type Schemas = components['schemas'];
const endpoint = '/api/finance/reports-v2';
const tabs = [
  ['profit', 'سود و زیان'],
  ['sales', 'فروش و کانال‌ها'],
  ['cash', 'گردش مالی'],
  ['suppliers', 'گزارش تأمین‌کنندگان'],
  ['documents', 'اسناد و مستندات'],
] as const;
type Tab = (typeof tabs)[number][0];

export function FinanceReportsV2View({ permissions }: { permissions: readonly AdminPermission[] }) {
  const canExport = permissions.includes('finance.export');
  const canReadDocuments = permissions.includes('finance.documents.read');
  const [tab, setTab] = useState<Tab>('profit');
  const [period, setPeriod] = useState<DashboardPreset>('monthly');
  const [custom, setCustom] = useState<DateRange>(() => dashboardRange('monthly', 0));
  const [channel, setChannel] = useState('');
  const [exportOpen, showExport] = useState(false);
  const [documentStatus, setDocumentStatus] = useState('');
  const range = period === 'custom' ? custom : dashboardRange(period, 0);
  const valid = validRange(range) && range.to <= dashboardRange('monthly', 0).to;
  const rangeQuery = new URLSearchParams(range);
  const query = new URLSearchParams(rangeQuery);
  if (channel) query.set('channel', channel);
  const keyed = query.toString();
  const performance = useFinanceResource<Schemas['FinanceReportPerformanceDto']>(
    valid && (tab === 'profit' || tab === 'sales') ? `${endpoint}/performance?${keyed}` : null,
  );

  return (
    <main className="admin-container space-y-5 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">گزارش‌ها و اسناد مالی</h1>
          <Link href="/finance" className="mt-2 inline-block text-sm font-semibold underline">
            داشبورد مالی
          </Link>
        </div>
        {canExport && (
          <Button disabled={!valid} onClick={() => showExport(true)}>
            دریافت خروجی
          </Button>
        )}
      </header>
      <section
        aria-label="فیلتر سراسری گزارش‌ها"
        className="space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <Select
            aria-label="بازهٔ زمانی گزارش"
            className="sm:w-52"
            value={period}
            options={dashboardPresets
              .filter(([value]) => value !== 'year')
              .map(([value, label]) => ({ value, label }))}
            onValueChange={(value) => {
              if (value === 'custom' && valid) setCustom(range);
              setPeriod(value as DashboardPreset);
            }}
          />
          <Select
            aria-label="کانال گزارش"
            className="sm:w-52"
            value={channel}
            options={[
              { label: 'همه کانال‌ها', value: '' },
              ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
            ]}
            onValueChange={setChannel}
          />
          {valid && <span className="text-sm">{rangeLabel(range)}</span>}
        </div>
        {period === 'custom' && (
          <FinanceRangeFields label="بازهٔ دلخواه" value={custom} onChange={setCustom} />
        )}
        {!valid && <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه تا امروز انتخاب کنید.</p>}
      </section>

      <nav aria-label="بخش‌های گزارش‌های مالی" className="flex flex-wrap gap-2">
        {tabs
          .filter(([value]) => value !== 'documents' || canReadDocuments)
          .map(([value, label]) => (
            <Button
              key={value}
              size="sm"
              variant={tab === value ? 'primary' : 'outline'}
              aria-pressed={tab === value}
              onClick={() => setTab(value)}
            >
              {label}
            </Button>
          ))}
      </nav>
      {valid && (
        <>
          {performance.loading && <p role="status">در حال دریافت عملکرد مالی…</p>}
          {performance.error && <p role="alert">{performance.error}</p>}
          {performance.value && (
            <FinanceReportPerformance data={performance.value} sales={tab === 'sales'} />
          )}
          {tab === 'cash' && (
            <FinanceReportCash
              key={keyed}
              endpoint={endpoint}
              query={keyed}
              canReadLedger={canReadDocuments}
            />
          )}
          {tab === 'suppliers' && (
            <FinanceReportSuppliers
              key={String(rangeQuery)}
              endpoint={endpoint}
              query={String(rangeQuery)}
              channelFiltered={!!channel}
            />
          )}
          {tab === 'documents' && canReadDocuments && (
            <FinanceReportDocuments
              key={keyed}
              endpoint={endpoint}
              query={keyed}
              status={documentStatus}
              setStatus={setDocumentStatus}
              includesOrderReceipts={permissions.includes('orders.read')}
            />
          )}
        </>
      )}
      <Dialog open={exportOpen} onOpenChange={showExport}>
        {exportOpen && (
          <DialogContent title="دریافت خروجی گزارش">
            <ReportDownloads
              endpoint={endpoint}
              query={keyed}
              canReadDocuments={canReadDocuments}
              documentStatus={tab === 'documents' ? documentStatus : ''}
            />
          </DialogContent>
        )}
      </Dialog>
    </main>
  );
}

function ReportDownloads({
  endpoint,
  query,
  canReadDocuments,
  documentStatus,
}: {
  endpoint: string;
  query: string;
  canReadDocuments: boolean;
  documentStatus: string;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  async function download(kind: 'profit' | 'cash' | 'package', format: 'xlsx' | 'pdf' | 'zip') {
    if (pending) return;
    setPending(true);
    setError('');
    try {
      const url =
        kind === 'package'
          ? `${endpoint}/package?${query}${documentStatus ? `&documentStatus=${documentStatus}` : ''}`
          : `${endpoint}/export?${query}&report=${kind}&format=${format}`;
      const result = await fetch(url, { cache: 'no-store' });
      if (!result.ok) {
        throw new Error(
          result.status === 400
            ? 'بازهٔ کوچک‌تری برای خروجی انتخاب کنید.'
            : result.status === 403
              ? 'مجوز دریافت این فایل را ندارید.'
              : 'آماده‌سازی خروجی انجام نشد.',
        );
      }
      const file = URL.createObjectURL(await result.blob());
      const link = document.createElement('a');
      link.href = file;
      link.download =
        /filename="([a-z0-9.-]+)"/i.exec(result.headers.get('Content-Disposition') ?? '')?.[1] ??
        `finance.${format}`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(file), 1000);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'دریافت خروجی انجام نشد.');
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="space-y-3">
      <p className="text-sm">
        مبالغ دقیق به تومان و بر اساس فیلتر فعلی‌اند. فایل‌ها برای بررسی داخلی حسابدار تهیه می‌شوند.
      </p>
      {(['profit', 'cash'] as const).map((kind) => (
        <div className="flex flex-wrap items-center gap-2" key={kind}>
          <strong className="min-w-32 text-sm">
            {kind === 'profit' ? 'سود و زیان' : 'ریز گردش‌های مالی'}
          </strong>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void download(kind, 'xlsx')}
          >
            Excel
          </Button>
          <Button
            variant="outline"
            size="sm"
            disabled={pending}
            onClick={() => void download(kind, 'pdf')}
          >
            PDF
          </Button>
        </div>
      ))}
      {canReadDocuments && (
        <Button
          variant="outline"
          disabled={pending}
          onClick={() => void download('package', 'zip')}
        >
          بستهٔ مستندات ZIP
        </Button>
      )}
      {pending && <p role="status">در حال آماده‌سازی فایل…</p>}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
