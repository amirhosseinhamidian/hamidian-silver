'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useState } from 'react';
import { AttachmentGallery } from '@/components/finance/attachment-gallery';
import { FinanceBars } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { DataTable } from '@/components/ui/data-table';
import { Dialog, DialogContent } from '@/components/ui/dialog';
import { Select } from '@/components/ui/select';
import { dashboardMoney } from '@/lib/finance/dashboard-period';
import { toman } from '@/lib/finance/report-money';
import { persianDay } from '@/lib/finance/report-period';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
const labels: Record<string, string> = { ...orderChannelLabels, UNALLOCATED: 'تخصیص‌نیافته' };
const quality = { KNOWN: 'معلوم', ESTIMATED: 'تخمینی', INCOMPLETE: 'نامشخص' };
const basis: Record<string, string> = {
  DIRECT: 'مستقیم',
  DRIVER: 'محرک مستند',
  NET_SALES: 'فروش نسبی مصوب',
  ITEM_COST: 'بهای اقلام',
  ITEM_WEIGHT: 'وزن اقلام',
  PLATED_QUANTITY: 'تعداد آبکاری',
  UNALLOCATED: 'تخصیص‌نیافته',
};
const costSources: Record<string, string> = {
  DEPRECIATION: 'استهلاک',
  PLATING_SUPPLY: 'آبکاری تأمین',
  PLATING_OPERATING: 'آبکاری عملیاتی',
  GATEWAY_FEES: 'کارمزد درگاه',
  TAX: 'مالیات',
};
const costComponents: Record<string, string> = {
  COST: 'بهای مستند',
  ESTIMATED_COST: 'بهای تخمینی',
  OPERATING: 'هزینهٔ عملیاتی',
  TAX: 'مالیات واقعی',
  ESTIMATED_TAX: 'برآورد مالیات',
};
const panel =
  'rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4';

export function FinanceReportPerformance({
  data,
  sales,
}: {
  data: Schemas['FinanceReportPerformanceDto'];
  sales: boolean;
}) {
  const row = data.total;
  const summary = [
    { label: 'فروش خالص و درآمد حمل', amount: row.netRevenueToman, quality: 'ثبت‌شده در دفتر' },
    { label: 'بهای مستند کالای فروش‌رفته', amount: row.knownCostToman, quality: 'بهای معلوم' },
    { label: 'برآورد مصوب بها', amount: row.estimatedCostToman, quality: 'تخمینی' },
    {
      label: 'سود ناخالص',
      amount: row.grossProfit.amountToman,
      quality: quality[row.grossProfit.quality],
    },
    { label: 'هزینهٔ عملیاتی', amount: row.operatingExpenseToman, quality: 'هزینهٔ ثبت‌شده' },
    {
      label: 'سود پیش از مالیات',
      amount: row.beforeTax.amountToman,
      quality: quality[row.beforeTax.quality],
    },
    { label: 'مالیات واقعی', amount: row.confirmedIncomeTaxToman, quality: 'مالیات ثبت‌شده' },
    {
      label: 'سود پس از مالیات',
      amount: row.afterTax.amountToman,
      quality: quality[row.afterTax.quality],
    },
  ];
  const channelData = data.channels.filter(
    (channel) =>
      channel.netRevenueToman !== '0' ||
      channel.knownCostToman !== '0' ||
      channel.operatingExpenseToman !== '0' ||
      channel.recognizedOrders > 0,
  );
  return (
    <>
      {!sales && (
        <>
          <Metrics rows={[summary[0], summary[1], summary[4], summary[5]]} />
          {data.quality === 'INCOMPLETE' && (
            <p role="status" className="text-sm">
              پوشش بها یا تعدیلات این بازه برای محاسبهٔ سود کافی نیست.
            </p>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <FinanceBars
              title="مقایسه فروش و هزینه در بازه"
              format={dashboardMoney}
              entries={[summary[0], summary[1], summary[4]].map(({ label, amount }) => ({
                key: label,
                label,
                amount: BigInt(amount ?? '0'),
              }))}
            />
            <FinanceBars
              title="سود پیش از مالیات به تفکیک کانال"
              format={dashboardMoney}
              entries={channelData.map((channel) => ({
                key: channel.channel,
                label: labels[channel.channel] ?? channel.channel,
                amount:
                  channel.beforeTax.amountToman === null
                    ? null
                    : BigInt(channel.beforeTax.amountToman),
              }))}
            />
          </div>
          <DataTable
            caption="خلاصه سود و زیان"
            rows={summary}
            getRowKey={(item) => item.label}
            columns={[
              { id: 'label', header: 'عنوان', cell: (item) => item.label },
              {
                id: 'amount',
                header: 'مبلغ دقیق',
                cell: (item) => (item.amount === null ? 'نامشخص' : toman(item.amount)),
              },
              { id: 'quality', header: 'کفایت یا مبنا', cell: (item) => item.quality },
            ]}
          />
        </>
      )}
      {sales && (
        <FinanceBars
          title="فروش خالص و درآمد حمل به تفکیک کانال"
          format={dashboardMoney}
          entries={channelData.map((channel) => ({
            key: channel.channel,
            label: labels[channel.channel],
            amount: BigInt(channel.netRevenueToman),
          }))}
        />
      )}
      <DataTable
        caption="عملکرد کانال‌ها"
        rows={channelData}
        getRowKey={(item) => item.channel}
        columns={[
          { id: 'channel', header: 'کانال', cell: (item) => labels[item.channel] ?? item.channel },
          {
            id: 'orders',
            header: 'سفارش شناسایی‌شده',
            cell: (item) => formatAdminInteger(item.recognizedOrders),
          },
          { id: 'sales', header: 'فروش و حمل', cell: (item) => toman(item.netRevenueToman) },
          { id: 'cost', header: 'بهای معلوم', cell: (item) => toman(item.knownCostToman) },
          {
            id: 'expense',
            header: 'هزینهٔ عملیاتی',
            cell: (item) => toman(item.operatingExpenseToman),
          },
          {
            id: 'profit',
            header: 'سود قبل از مالیات',
            cell: (item) =>
              item.beforeTax.amountToman === null
                ? 'نامشخص'
                : `${toman(item.beforeTax.amountToman)} · ${quality[item.beforeTax.quality]}`,
          },
        ]}
      />
      <details>
        <summary className="cursor-pointer font-semibold">
          مبنای تخصیص و هزینه‌های تخصیص‌نیافته
        </summary>
        <div className="mt-3">
          <DataTable
            caption="جزئیات تخصیص هزینه"
            rows={data.allocations}
            getRowKey={(item) => `${item.source}:${item.channel}:${item.component}:${item.basis}`}
            columns={[
              {
                id: 'source',
                header: 'منبع هزینه',
                cell: (item) =>
                  data.sourceLabels[item.source] ?? costSources[item.source] ?? item.source,
              },
              {
                id: 'component',
                header: 'نوع مبلغ',
                cell: (item) => costComponents[item.component] ?? item.component,
              },
              { id: 'basis', header: 'مبنا', cell: (item) => basis[item.basis] },
              { id: 'channel', header: 'کانال', cell: (item) => labels[item.channel] },
              { id: 'amount', header: 'مبلغ', cell: (item) => toman(item.amountToman) },
            ]}
          />
        </div>
      </details>
    </>
  );
}

type Base = { endpoint: string; query: string };

export function FinanceReportCash({
  endpoint,
  query,
  canReadLedger,
}: Base & { canReadLedger: boolean }) {
  const [page, setPage] = useState(1);
  const [ledgerPage, setLedgerPage] = useState(1);
  const [ledgerOpen, showLedger] = useState(false);
  const [selected, select] = useState<string>();
  const result = useFinanceResource<Schemas['FinanceReportCashDto']>(
    `${endpoint}/cash?${query}&page=${page}`,
  );
  const ledger = useFinanceResource<Schemas['FinanceReportLedgerPageDto']>(
    ledgerOpen && canReadLedger ? `${endpoint}/ledger?${query}&page=${ledgerPage}` : null,
  );
  const detail = useFinanceResource<Schemas['FinanceReportLedgerDto']>(
    selected && canReadLedger ? `${endpoint}/ledger/${selected}` : null,
  );
  const value = result.value;
  return (
    <>
      {value && (
        <Metrics
          rows={[
            { label: 'ورود وجه', amount: value.incomingToman },
            { label: 'خروج وجه', amount: value.outgoingToman },
            {
              label: 'خالص جریان نقدی',
              amount: String(BigInt(value.incomingToman) - BigInt(value.outgoingToman)),
            },
          ]}
        />
      )}
      <DataTable
        caption="ریز گردش‌های تأییدشده"
        rows={value?.rows ?? []}
        loading={result.loading}
        error={result.error ? { description: result.error } : undefined}
        getRowKey={(item) => `${item.source}:${item.id}`}
        columns={[
          { id: 'day', header: 'روز تهران', cell: (item) => persianDay(item.day) },
          { id: 'title', header: 'عنوان', cell: (item) => item.title },
          { id: 'in', header: 'ورود', cell: (item) => toman(item.incomingToman) },
          { id: 'out', header: 'خروج', cell: (item) => toman(item.outgoingToman) },
          {
            id: 'ref',
            header: 'مرجع',
            cell: (item) => <bdi>{item.reference ?? item.orderNumber ?? item.id}</bdi>,
          },
          {
            id: 'journal',
            header: 'سند دفتر',
            cell: (item) =>
              item.journalId && canReadLedger ? (
                <Button variant="outline" size="sm" onClick={() => select(item.journalId!)}>
                  سند دوطرفه
                </Button>
              ) : item.journalId ? (
                'ثبت شده'
              ) : (
                'بدون سند دفتر'
              ),
          },
        ]}
      />
      {value && (
        <Pagination page={page} setPage={setPage} total={value.total} limit={value.limit} />
      )}
      {canReadLedger && (
        <details onToggle={(event) => showLedger(event.currentTarget.open)}>
          <summary className="cursor-pointer font-semibold">ریز دفتر دوطرفه در بازه</summary>
          <div className="mt-3 space-y-2">
            <DataTable
              caption="رویدادهای دفتر"
              rows={ledger.value?.rows ?? []}
              loading={ledger.loading}
              error={ledger.error ? { description: ledger.error } : undefined}
              getRowKey={(item) => item.id}
              columns={[
                {
                  id: 'date',
                  header: 'زمان مؤثر',
                  cell: (item) => formatAdminDateTime(item.effectiveAt),
                },
                { id: 'source', header: 'منبع', cell: (item) => <bdi>{item.sourceNamespace}</bdi> },
                { id: 'amount', header: 'جمع سند', cell: (item) => toman(item.totalToman) },
                {
                  id: 'detail',
                  header: 'جزئیات',
                  cell: (item) => (
                    <Button variant="outline" size="sm" onClick={() => select(item.id)}>
                      سند دوطرفه
                    </Button>
                  ),
                },
              ]}
            />
            {ledger.value && (
              <Pagination
                page={ledgerPage}
                setPage={setLedgerPage}
                total={ledger.value.total}
                limit={ledger.value.limit}
              />
            )}
          </div>
        </details>
      )}
      <Dialog
        open={!!selected}
        onOpenChange={(open) => {
          if (!open) select(undefined);
        }}
      >
        {selected && (
          <DialogContent title="جزئیات سند دوطرفه">
            {detail.loading && <p role="status">در حال دریافت سند…</p>}
            {detail.error && <p role="alert">{detail.error}</p>}
            {detail.value && (
              <>
                <p className="mb-3 text-sm">
                  زمان مؤثر {formatAdminDateTime(detail.value.effectiveAt)}
                </p>
                <p className="mb-3 break-all text-sm">
                  مرجع <bdi>{detail.value.evidenceRef ?? detail.value.sourceId}</bdi>
                </p>
                <ul className="space-y-2">
                  {detail.value.postings.map((line, index) => (
                    <li
                      key={index}
                      className="space-y-1 rounded-lg border border-[var(--admin-color-border)] p-2 text-sm"
                    >
                      <p>
                        <bdi>{line.accountRef}</bdi>
                      </p>
                      <p>
                        {line.side === 'DEBIT' ? 'بدهکار' : 'بستانکار'} · {toman(line.amountToman)}
                      </p>
                    </li>
                  ))}
                </ul>
              </>
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

export function FinanceReportSuppliers({
  endpoint,
  query,
  channelFiltered,
}: Base & { channelFiltered: boolean }) {
  const [page, setPage] = useState(1);
  const result = useFinanceResource<Schemas['SupplierTransferReportRowDto'][]>(
    `${endpoint}/suppliers?${query}`,
  );
  const rows = result.value ?? [];
  const total = rows.reduce(
    (sum, row) => ({
      paid: sum.paid + BigInt(row.paidToman),
      returned: sum.returned + BigInt(row.returnedToman),
    }),
    { paid: BigInt(0), returned: BigInt(0) },
  );
  const limit = 25;
  return (
    <>
      {channelFiltered && (
        <p role="status" className="text-sm">
          این گزارش واریزی‌های تجمیعی همهٔ کانال‌ها را نشان می‌دهد.
        </p>
      )}
      {result.value && (
        <Metrics
          rows={[
            { label: 'واریزی تأمین‌کننده', amount: String(total.paid) },
            { label: 'وجه برگشتی تأمین‌کننده', amount: String(total.returned) },
            { label: 'خالص واریزی', amount: String(total.paid - total.returned) },
          ]}
        />
      )}
      <DataTable
        caption="گردش تأمین‌کنندگان به تفکیک روز"
        rows={rows.slice((page - 1) * limit, page * limit)}
        loading={result.loading}
        error={result.error ? { description: result.error } : undefined}
        getRowKey={(row) => `${row.supplierId}:${row.day}`}
        columns={[
          { id: 'day', header: 'روز', cell: (row) => persianDay(row.day) },
          {
            id: 'name',
            header: 'تأمین‌کننده',
            cell: (row) => (
              <Link className="underline" href={`/supplier-transfers?supplierId=${row.supplierId}`}>
                {row.supplierName}
              </Link>
            ),
          },
          { id: 'paid', header: 'واریزی', cell: (row) => toman(row.paidToman) },
          { id: 'return', header: 'برگشتی', cell: (row) => toman(row.returnedToman) },
          {
            id: 'count',
            header: 'تعداد واریزی',
            cell: (row) => formatAdminInteger(row.paymentCount),
          },
        ]}
      />
      <Pagination page={page} setPage={setPage} total={rows.length} limit={limit} />
    </>
  );
}

const origins: Record<string, string> = {
  SUPPLIER: '/supplier-transfers',
  PLATING: '/plating-expenses',
  EXPENSE: '/current-expenses',
};
export function FinanceReportDocuments({
  endpoint,
  query,
  includesOrderReceipts,
  status,
  setStatus,
}: Base & { includesOrderReceipts: boolean; status: string; setStatus: (value: string) => void }) {
  const [page, setPage] = useState(1);
  const result = useFinanceResource<Schemas['FinanceReportDocumentsDto']>(
    `${endpoint}/documents?${query}&page=${page}${status ? `&documentStatus=${status}` : ''}`,
  );
  const value = result.value;
  const rows =
    value?.rows.map((row) => ({
      ...row,
      files: row.files.filter((file) => file.owner !== 'payment' || includesOrderReceipts),
    })) ?? [];
  return (
    <>
      <div className={panel}>
        <p className="mb-3 text-sm">
          پوشش از سهم رکوردهای مشمول دارای دست‌کم یک فایل محاسبه می‌شود. این شاخص وضعیت پیوست را
          نشان می‌دهد.
        </p>
        <Select
          className="sm:w-56"
          aria-label="وضعیت مستندات"
          value={status}
          onValueChange={(value) => {
            setStatus(value);
            setPage(1);
          }}
          options={[
            { value: '', label: 'همه وضعیت‌ها' },
            { value: 'present', label: 'دارای فایل' },
            { value: 'missing', label: 'نیازمند تکمیل' },
          ]}
        />
        {!includesOrderReceipts && (
          <p className="mt-2 text-xs">رسید سفارش‌ها در این نما به مجوز خواندن سفارش نیاز دارد.</p>
        )}
        {value && (
          <p className="mt-3 text-sm font-semibold">
            {formatAdminInteger(value.present)} دارای فایل از {formatAdminInteger(value.eligible)}{' '}
            رکورد مشمول ·{' '}
            {value.eligible
              ? new Intl.NumberFormat('fa-IR', {
                  style: 'percent',
                  maximumFractionDigits: 1,
                }).format(value.present / value.eligible)
              : 'بدون رکورد مشمول'}
            {' · '}
            {formatAdminInteger(value.eligible - value.present)} نیازمند تکمیل
          </p>
        )}
      </div>
      <DataTable
        caption="مدارک و موارد نیازمند تکمیل"
        rows={rows}
        loading={result.loading}
        error={result.error ? { description: result.error } : undefined}
        getRowKey={(row) => `${row.source}:${row.id}`}
        columns={[
          { id: 'day', header: 'روز', cell: (row) => persianDay(row.day) },
          { id: 'title', header: 'رکورد مالی', cell: (row) => row.title },
          {
            id: 'status',
            header: 'وضعیت',
            cell: (row) => (row.files.length ? 'دارای فایل' : 'نیازمند تکمیل'),
          },
          {
            id: 'files',
            header: 'پیوست‌ها',
            cell: (row) =>
              row.files.length ? (
                <AttachmentGallery
                  compact
                  scopeKey={`${row.source}:${row.id}`}
                  groups={[
                    {
                      id: 'report',
                      items: row.files.map((file, index) => ({
                        id: file.id,
                        title: `${file.category === 'INVOICE' ? 'فاکتور' : file.category === 'RECEIPT' ? 'رسید' : 'مدرک'} ${formatAdminInteger(index + 1)}`,
                        source: 'saved',
                        mimeType: file.mimeType,
                        downloadPath:
                          file.owner === 'payment'
                            ? `/api/payment-receipts/${file.ownerId}`
                            : `/api/finance/cash-flow/documents/${file.owner}/${file.ownerId}/${file.id}`,
                      })),
                    },
                  ]}
                />
              ) : (
                '—'
              ),
          },
          {
            id: 'origin',
            header: 'رکورد اصلی',
            cell: (row) =>
              origins[row.source] ? (
                <Link className="underline" href={`${origins[row.source]}?record=${row.id}`}>
                  مشاهدهٔ رکورد
                </Link>
              ) : (
                <bdi>{row.id}</bdi>
              ),
          },
        ]}
      />
      {value && (
        <Pagination page={page} setPage={setPage} total={value.total} limit={value.limit} />
      )}
    </>
  );
}

function Metrics({ rows }: { rows: { label: string; amount: string | null; quality?: string }[] }) {
  return (
    <dl className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {rows.map(({ label, amount, quality: status }) => (
        <div key={label} className={panel}>
          <dt className="text-sm">{label}</dt>
          <dd className="mt-2 text-lg font-bold">
            {amount === null ? 'نامشخص' : dashboardMoney(amount)}
          </dd>
          {status && <dd className="mt-1 text-xs text-[var(--admin-color-muted)]">{status}</dd>}
        </div>
      ))}
    </dl>
  );
}

function Pagination({
  page,
  setPage,
  total,
  limit,
}: {
  page: number;
  setPage: (value: number) => void;
  total: number;
  limit: number;
}) {
  if (total <= limit && page === 1) return null;
  return (
    <div className="flex flex-wrap items-center gap-2" aria-label="صفحه‌بندی گزارش">
      <Button size="sm" variant="outline" disabled={page === 1} onClick={() => setPage(page - 1)}>
        صفحه قبلی
      </Button>
      <span className="text-sm">
        صفحه {formatAdminInteger(page)} از{' '}
        {formatAdminInteger(Math.max(1, Math.ceil(total / limit)))}
      </span>
      <Button
        size="sm"
        variant="outline"
        disabled={page * limit >= total}
        onClick={() => setPage(page + 1)}
      >
        صفحه بعدی
      </Button>
    </div>
  );
}
