'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { FinanceDocuments } from '@/components/finance/finance-documents';
import { AttachmentGallery } from '@/components/finance/attachment-gallery';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import {
  requestFinanceAccount,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import type { AdminPermission } from '@/lib/auth/access-control';
import { millions, toman } from '@/lib/finance/report-money';
import {
  periodRange,
  persianDay,
  presets,
  validRange,
  type DateRange,
  type Preset,
} from '@/lib/finance/report-period';
import { formatAdminDateTime, formatAdminInteger as number } from '@/lib/presentation/formatters';
import {
  flowEndpoint,
  flowMethods,
  flowStatuses,
  flowSummary,
  type Flow,
  type FlowList,
  type FlowReport,
  type Manual,
  type ReviewCounts,
} from '@/lib/transactions/finance-cash-flow';
import { FinanceManualMovementForm } from './finance-manual-movement-form';

type Modal =
  { mode: 'create' } | { mode: 'flow'; row: Flow } | { mode: 'correct' | 'void'; movement: Manual };
const lens = [
  ['all', 'همه تراکنش‌ها'],
  ['IN', 'دریافت‌ها'],
  ['OUT', 'پرداخت‌ها'],
  ['REVIEW', 'نیازمند بررسی'],
] as const;

export function FinanceCashFlowView({ permissions }: { permissions: readonly AdminPermission[] }) {
  const can = (permission: AdminPermission) => permissions.includes(permission);
  const [range, setRange] = useState(() => periodRange('monthly'));
  const [preset, setPreset] = useState<Preset>('monthly');
  const [historyRange, setHistory] = useState<DateRange>();
  const [account, setAccount] = useState('');
  const [method, setMethod] = useState('');
  const [status, setStatus] = useState('');
  const [tab, setTab] = useState<(typeof lens)[number][0]>('all');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [version, refresh] = useState(0);
  const [modal, setModal] = useState<Modal>();
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [accountError, setAccountError] = useState('');

  useEffect(() => {
    const abort = new AbortController();
    void requestFinanceAccount<FinancialAccount[]>('', { signal: abort.signal }).then(
      (rows) => {
        if (!abort.signal.aborted) setAccounts(rows);
      },
      () => {
        if (!abort.signal.aborted) setAccountError('دریافت فهرست حساب‌ها انجام نشد.');
      },
    );
    return () => abort.abort();
  }, []);

  const history = historyRange ?? range;
  const table = query(history, account);
  table.set('page', String(page));
  if (method) table.set('method', method);
  if (search) table.set('search', search);
  if (tab === 'IN' || tab === 'OUT') table.set('direction', tab);
  if (tab === 'REVIEW' || status) table.set('status', tab === 'REVIEW' ? tab : status);

  const report = useFinanceResource<FlowReport[]>(
    validRange(range) ? `${flowEndpoint}/report?${query(range, account)}` : null,
    version,
  );
  const list = useFinanceResource<FlowList>(
    validRange(history) ? `${flowEndpoint}?${table}` : null,
    version,
  );
  const review = useFinanceResource<ReviewCounts>(`${flowEndpoint}/review-counts`, version);
  const reviewCount =
    (review.value?.reconciliations ?? 0) +
    (review.value?.recovery ?? 0) +
    (review.value?.receipts ?? 0);
  const columns: DataTableColumn<Flow>[] = [
    { id: 'date', header: 'تاریخ', cell: (row) => persianDay(row.day) },
    {
      id: 'title',
      header: 'عنوان',
      cell: (row) => (
        <div>
          <span>{row.title}</span>
          {row.orderNumber && (
            <p className="text-xs text-[var(--admin-color-muted)]">{row.orderNumber}</p>
          )}
        </div>
      ),
    },
    { id: 'method', header: 'روش', cell: (row) => flowMethods[row.method] },
    { id: 'account', header: 'حساب', cell: accountName },
    { id: 'amount', header: 'مبلغ ثبت‌شده', cell: (row) => toman(row.amountToman) },
    { id: 'status', header: 'وضعیت', cell: (row) => flowStatuses[row.status] },
    {
      id: 'actions',
      header: 'جزئیات و مدارک',
      cell: (row) => (
        <Button variant="outline" size="sm" onClick={() => setModal({ mode: 'flow', row })}>
          مشاهده
        </Button>
      ),
    },
  ];
  const selectedMovement =
    modal?.mode === 'correct' || modal?.mode === 'void' ? modal.movement : undefined;

  function filterSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
    setPage(1);
  }

  return (
    <Dialog
      open={!!modal}
      onOpenChange={(open) => {
        if (!open) setModal(undefined);
      }}
    >
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link href="/reconciliations" className="underline">
              مغایرت باز {review.value ? number(review.value.reconciliations) : ''}
            </Link>
            <Link href="/payments" className="underline">
              بازیابی {review.value ? number(review.value.recovery) : ''}
            </Link>
            <Link href="/transactions?view=attempts" className="underline">
              رسید در بررسی {review.value ? number(review.value.receipts) : ''}
            </Link>
            {review.error && <p role="alert">{review.error}</p>}
          </div>
          {can('finance.record') && (
            <DialogTrigger asChild>
              <Button onClick={() => setModal({ mode: 'create' })}>ثبت گردش مستقل</Button>
            </DialogTrigger>
          )}
        </div>
        <section
          aria-label="فیلتر گزارش گردش"
          className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr]"
        >
          <Select
            aria-label="دورهٔ گزارش"
            value={preset}
            options={presets.map(([value, label]) => ({ value, label }))}
            onValueChange={(value) => {
              setPreset(value as Preset);
              setRange(periodRange(value as Preset));
              setPage(1);
            }}
          />
          <Select
            aria-label="حساب مالی"
            value={account}
            onValueChange={(id) => {
              setAccount(id);
              setPage(1);
            }}
            options={[
              { value: '', label: 'همه حساب‌ها' },
              { value: 'unassigned', label: 'حساب نامشخص' },
              ...accounts.map((item) => ({
                value: item.id,
                label: item.isActive ? item.label : `${item.label} (غیرفعال)`,
              })),
            ]}
          />
          <FinanceRangeFields
            label="بازهٔ گزارش"
            value={range}
            onChange={(value) => {
              setRange(value);
              setPage(1);
            }}
          />
          {!validRange(range) && <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.</p>}
          {accountError && <p role="alert">{accountError}</p>}
        </section>
        {account && (
          <p className="text-sm text-[var(--admin-color-muted)]">
            مبالغ این نما گردش بازه‌اند. ماندهٔ قطعی به افتتاحیه و تکمیل گردش حساب وابسته است.
          </p>
        )}
        {report.loading && <p role="status">در حال دریافت گزارش…</p>}
        {report.error && <p role="alert">{report.error}</p>}
        {report.value && <Summary rows={report.value} />}
        <section className="space-y-3" aria-labelledby="cash-flow-history">
          <h2 id="cash-flow-history" className="text-lg font-bold">
            تاریخچه تراکنش‌ها
          </h2>
          <div className="flex flex-wrap gap-2" role="group" aria-label="نمای تاریخچه">
            {lens.map(([value, label]) => (
              <Button
                key={value}
                size="sm"
                variant={value === tab ? 'primary' : 'outline'}
                aria-pressed={value === tab}
                onClick={() => {
                  setTab(value);
                  setPage(1);
                }}
              >
                {label}
                {value === 'REVIEW' && review.value ? ` (${number(reviewCount)})` : ''}
              </Button>
            ))}
          </div>
          <div className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-2">
            <FinanceRangeFields
              label="بازهٔ تاریخچه"
              value={history}
              onChange={(value) => {
                setHistory(value);
                setPage(1);
              }}
            />
            <form className="flex min-w-0 gap-2" onSubmit={filterSearch}>
              <Input
                name="search"
                type="search"
                aria-label="جست‌وجوی تراکنش"
                placeholder="شناسه، عنوان، مرجع یا شماره سفارش"
                maxLength={120}
              />
              <Button type="submit" variant="outline">
                جست‌وجو
              </Button>
            </form>
            <Select
              aria-label="روش پرداخت"
              value={method}
              onValueChange={(value) => {
                setMethod(value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'همه روش‌ها' },
                ...Object.entries(flowMethods).map(([value, label]) => ({ value, label })),
              ]}
            />
            <Select
              aria-label="وضعیت تراکنش"
              value={tab === 'REVIEW' ? tab : status}
              disabled={tab === 'REVIEW'}
              onValueChange={(value) => {
                setStatus(value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'همه وضعیت‌ها' },
                ...Object.entries(flowStatuses).map(([value, label]) => ({ value, label })),
              ]}
            />
          </div>
          {historyRange && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setHistory(undefined);
                setPage(1);
              }}
            >
              پیروی از بازهٔ گزارش
            </Button>
          )}
          {!validRange(history) && <p role="alert">بازهٔ تاریخچه معتبر نیست.</p>}
          {validRange(history) && (
            <DataTable
              caption="گردش‌های مالی"
              getRowKey={(row) => `${row.source}-${row.id}`}
              rows={list.value?.rows ?? []}
              columns={columns}
              loading={list.loading}
              emptyTitle="گردشی با این فیلترها پیدا نشد."
              error={list.error ? { description: list.error } : undefined}
            />
          )}
          {list.value && (page > 1 || list.value.total > list.value.limit) && (
            <div className="flex items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                قبلی
              </Button>
              <span>صفحهٔ {number(page)}</span>
              <Button
                variant="outline"
                size="sm"
                disabled={page * list.value.limit >= list.value.total}
                onClick={() => setPage(page + 1)}
              >
                بعدی
              </Button>
            </div>
          )}
        </section>
      </div>
      {modal && (
        <DialogContent
          title={
            modal.mode === 'flow'
              ? 'جزئیات گردش مالی'
              : modal.mode === 'correct'
                ? 'اصلاح گردش مستقل'
                : modal.mode === 'void'
                  ? 'ابطال گردش مستقل'
                  : 'ثبت گردش مستقل'
          }
        >
          {modal.mode === 'flow' ? (
            <FlowDetails
              row={modal.row}
              readDocuments={can('finance.documents.read')}
              readReceipt={can('orders.read')}
              canCorrect={can('finance.correct')}
              canVoid={can('finance.void')}
              onChange={(mode, movement) => setModal({ mode, movement })}
            />
          ) : (
            <FinanceManualMovementForm
              key={modal.mode}
              mode={modal.mode}
              movement={selectedMovement}
              accounts={accounts}
              canApprove={can('finance.approve')}
              onSaved={() => {
                setModal(undefined);
                refresh((next) => next + 1);
              }}
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function Summary({ rows }: { rows: readonly FlowReport[] }) {
  const { incoming, outgoing, net, review, days, methods } = flowSummary(rows);
  const money = (value: bigint) =>
    value > -BigInt(10_000) && value < BigInt(10_000) && value !== BigInt(0)
      ? toman(value)
      : millions(value);
  const points = (key: 'incoming' | 'outgoing') =>
    [...days].map(([day, value]) => ({ key: day, label: persianDay(day), amount: value[key] }));
  return (
    <section className="space-y-3" aria-label="شاخص‌های گردش">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['دریافت تأییدشده', money(incoming), toman(incoming)],
          ['پرداخت انجام‌شده', money(outgoing), toman(outgoing)],
          ['خالص جریان نقدی', money(net), toman(net)],
          ['نیازمند بررسی در بازه', number(review), undefined],
        ].map(([label, value, exact]) => (
          <div
            key={label}
            className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
          >
            <p className="text-sm text-[var(--admin-color-muted)]">{label}</p>
            <p className="mt-2 break-words text-xl font-black" title={exact}>
              {value}
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-3">
        <FinanceBars title="روند دریافت" entries={points('incoming')} format={toman} />
        <FinanceBars title="روند پرداخت" entries={points('outgoing')} format={toman} />
        <FinanceBars
          title="دریافت به تفکیک روش"
          entries={[...methods].map(([method, amount]) => ({
            key: method,
            label: flowMethods[method],
            amount,
          }))}
          format={toman}
        />
      </div>
    </section>
  );
}

function FlowDetails({
  row,
  readDocuments,
  readReceipt,
  canCorrect,
  canVoid,
  onChange,
}: {
  row: Flow;
  readDocuments: boolean;
  readReceipt: boolean;
  canCorrect: boolean;
  canVoid: boolean;
  onChange: (mode: 'correct' | 'void', entry: Manual) => void;
}) {
  const detail = useFinanceResource<Manual>(
    row.source === 'MANUAL' ? `${flowEndpoint}/manual/${row.id}` : null,
  );
  const documentRoot = [
    'SUPPLIER',
    'SUPPLIER_RETURN',
    'PLATING',
    'EXPENSE',
    'REFUND_PAYOUT',
  ].includes(row.source)
    ? `${flowEndpoint}/documents/${row.source.toLowerCase().replace('_', '-')}/${row.id}`
    : row.journalId
      ? `${flowEndpoint}/documents/journal/${row.journalId}`
      : null;
  const sourceLink = flowLink(row);
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        {[
          ['عنوان', row.title],
          ['تاریخ مؤثر', persianDay(row.day)],
          ['زمان ثبت', row.recordedAt ? formatAdminDateTime(row.recordedAt) : 'ثبت نشده'],
          ['مبلغ', toman(row.amountToman)],
          ['حساب', accountName(row)],
          ['وضعیت', flowStatuses[row.status]],
          ['مرجع', row.reference ?? 'ثبت نشده'],
          ['کارمزد', BigInt(row.feeToman) > BigInt(0) ? toman(row.feeToman) : '—'],
          ['سند دفتر', row.journalId ? 'ثبت شده' : 'سند ندارد'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-[var(--admin-color-surface-muted)] p-3">
            <dt>{label}</dt>
            <dd className="mt-1 break-words font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {sourceLink && (
        <Link href={sourceLink} className="block underline">
          مشاهده در مسیر اصلی
        </Link>
      )}
      {readReceipt &&
        row.method === 'CARD' &&
        ['RECEIPT', 'AWAITING_RECEIPT'].includes(row.source) && (
          <AttachmentGallery
            scopeKey={row.id}
            groups={[
              {
                id: 'card',
                items: [
                  {
                    id: row.id,
                    source: 'saved',
                    title: 'رسید کارت‌به‌کارت',
                    downloadPath: `/api/payment-receipts/${row.id}`,
                  },
                ],
              },
            ]}
          />
        )}
      {readDocuments && row.source !== 'FUND' && documentRoot && (
        <FinanceDocuments
          path={documentRoot}
          title={row.source === 'SUPPLIER_RETURN' ? 'مستندات واریزی اصلی' : 'مستندات مالی'}
        />
      )}
      {detail.error && <p role="alert">{detail.error}</p>}
      {detail.value && (
        <section className="space-y-2">
          <h3 className="font-bold">سابقهٔ گردش</h3>
          {detail.value.revisions.map((item) => (
            <details
              key={item.version}
              className="rounded-lg border border-[var(--admin-color-border)] p-3"
            >
              <summary className="cursor-pointer">
                {number(item.version)} · {formatAdminDateTime(item.createdAt)} ·{' '}
                {item.action === 'VOID' ? 'ابطال' : item.action === 'CORRECT' ? 'اصلاح' : 'ایجاد'}
              </summary>
              <p>
                {item.reason} · {toman(item.amountToman)} · {persianDay(item.paidDay)}
              </p>
              {item.similarityReason && <p>دلیل تایید گردش مشابه {item.similarityReason}</p>}
            </details>
          ))}
          {!detail.value.voidedAt && (
            <div className="flex flex-wrap gap-2">
              {canCorrect && (
                <Button
                  variant="outline"
                  onClick={() => detail.value && onChange('correct', detail.value)}
                >
                  اصلاح گردش
                </Button>
              )}
              {canVoid && (
                <Button
                  variant="outline"
                  onClick={() => detail.value && onChange('void', detail.value)}
                >
                  ابطال گردش
                </Button>
              )}
            </div>
          )}
        </section>
      )}
    </div>
  );
}

function query(range: DateRange, account: string) {
  const result = new URLSearchParams(range);
  if (account) result.set('account', account);
  return result;
}

function accountName(row: Flow) {
  return [row.fromAccount, row.toAccount].filter(Boolean).join(' ← ') || 'حساب نامشخص';
}

function flowLink(row: Flow) {
  switch (row.source) {
    case 'RECONCILIATION':
    case 'RECONCILIATION_REFUND':
      return row.orderId ? `/reconciliations?orderId=${row.orderId}` : '/reconciliations';
    case 'RECOVERY':
      return '/payments';
    case 'RECEIPT':
    case 'AWAITING_RECEIPT':
    case 'FEE':
    case 'SETTLEMENT':
      return '/transactions?view=attempts';
    case 'FUND':
      return '/finance/funds';
    case 'SUPPLIER':
    case 'SUPPLIER_RETURN':
      return '/supplier-transfers';
    case 'PLATING':
      return '/plating-expenses';
    case 'EXPENSE':
      return '/current-expenses';
    case 'REFUND_PAYOUT':
    case 'REFUND':
      return '/refunds';
    default:
      return null;
  }
}
