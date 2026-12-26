'use client';

import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Dialog, DialogContent } from '@/components/ui/dialog';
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
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { formatAdminDateTime, formatAdminInteger as number } from '@/lib/presentation/formatters';
import {
  endpoint,
  summarizeRefunds,
  type Document,
  type Refund,
  type RefundPage,
  type RefundReport,
} from '@/lib/refunds/refund-queue';
import {
  CancelRefundRequestForm,
  ManualRefundRequestForm,
  RefundPayoutForm,
} from './refund-queue-forms';

const statuses: Record<Refund['status'], string> = {
  PENDING: 'در انتظار بازپرداخت',
  CONFIRMED: 'تکمیل‌شده',
  CANCELLED: 'لغوشده',
  FAILED: 'ناموفق',
};
const channels = [
  { value: '', label: 'همه کانال‌ها' },
  ...Object.entries(orderChannelLabels).map(([value, label]) => ({ value, label })),
];
type Modal = { mode: 'manual' } | { mode: 'detail' | 'record' | 'cancel'; id: string };

export function RefundQueueView({
  permissions,
  orderId,
}: {
  permissions: readonly AdminPermission[];
  orderId: string;
}) {
  const can = (permission: AdminPermission) => permissions.includes(permission);
  const canRecord = can('finance.record') && can('finance.documents.write');
  const [range, setRange] = useState(() => periodRange('monthly'));
  const [preset, setPreset] = useState<Preset>('monthly');
  const [channel, setChannel] = useState('');
  const [historyRange, setHistoryRange] = useState<DateRange>();
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [queuePage, setQueuePage] = useState(1);
  const [historyPage, setHistoryPage] = useState(1);
  const [modal, setModal] = useState<Modal>();
  const [revision, refresh] = useState(0);

  const base = new URLSearchParams();
  if (channel) base.set('channel', channel);
  if (orderId) base.set('orderId', orderId);
  const queueQuery = new URLSearchParams(base);
  queueQuery.set('page', String(queuePage));
  const reportQuery = new URLSearchParams(base);
  reportQuery.set('from', range.from);
  reportQuery.set('to', range.to);
  const effective = historyRange ?? range;
  const historyQuery = new URLSearchParams(base);
  historyQuery.set('from', effective.from);
  historyQuery.set('to', effective.to);
  historyQuery.set('page', String(historyPage));
  if (search) historyQuery.set('search', search);
  if (status) historyQuery.set('status', status);

  const queue = useFinanceResource<RefundPage>(`${endpoint}?${queueQuery}`, revision);
  const report = useFinanceResource<RefundReport>(
    validRange(range) ? `${endpoint}/report?${reportQuery}` : null,
    revision,
  );
  const history = useFinanceResource<RefundPage>(
    validRange(effective) ? `${endpoint}/history?${historyQuery}` : null,
    revision,
  );
  const detail = useFinanceResource<Refund>(
    modal && modal.mode !== 'manual' ? `${endpoint}/${modal.id}` : null,
    revision,
  );

  const columns: DataTableColumn<Refund>[] = [
    { id: 'order', header: 'سفارش', cell: (row) => <bdi>{row.orderNumber}</bdi> },
    { id: 'customer', header: 'مشتری', cell: (row) => row.customer },
    { id: 'channel', header: 'کانال', cell: (row) => orderChannelLabels[row.channel] },
    {
      id: 'reason',
      header: 'دلیل',
      cell: (row) => <span className="block max-w-48 truncate">{row.reason || 'ثبت نشده'}</span>,
    },
    { id: 'date', header: 'تاریخ درخواست', cell: (row) => formatAdminDateTime(row.createdAt) },
  ];
  const detailColumn: DataTableColumn<Refund> = {
    id: 'detail',
    header: 'جزئیات',
    cell: (row) => (
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => setModal({ mode: 'detail', id: row.id })}
      >
        مشاهده
      </Button>
    ),
  };

  function save(row: Refund) {
    setModal({ mode: 'detail', id: row.id });
    refreshLists();
  }

  function refreshLists() {
    setQueuePage(1);
    setHistoryPage(1);
    refresh((value) => value + 1);
  }

  function searchHistory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
    setHistoryPage(1);
  }

  return (
    <Dialog
      open={!!modal}
      onOpenChange={(open) => {
        if (!open) setModal(undefined);
      }}
    >
      <div className="space-y-5">
        <header className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h1 className="text-2xl font-black sm:text-3xl">بازگشت وجه</h1>
            {orderId && (
              <Link className="mt-2 inline-block text-sm underline" href="/refunds">
                بازگشت به همه سفارش‌ها
              </Link>
            )}
          </div>
          {can('finance.record') && (
            <Button variant="outline" onClick={() => setModal({ mode: 'manual' })}>
              درخواست دستی
            </Button>
          )}
        </header>
        <section
          aria-label="فیلتر گزارش بازپرداخت"
          className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr]"
        >
          <Select
            aria-label="دورهٔ گزارش"
            value={preset}
            options={presets.map(([value, label]) => ({ value, label }))}
            onValueChange={(value) => {
              setPreset(value as Preset);
              setRange(periodRange(value as Preset));
              setHistoryPage(1);
            }}
          />
          <Select
            aria-label="کانال سفارش"
            value={channel}
            options={channels}
            onValueChange={(value) => {
              setChannel(value);
              setQueuePage(1);
              setHistoryPage(1);
            }}
          />
          <FinanceRangeFields
            label="بازهٔ گزارش"
            value={range}
            onChange={(value) => {
              setRange(value);
              setHistoryPage(1);
            }}
          />
          {!validRange(range) && <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.</p>}
        </section>
        {report.loading && <p role="status">در حال دریافت آمار…</p>}
        {report.error && <p role="alert">{report.error}</p>}
        {report.value && <RefundSummary report={report.value} />}
        <section className="space-y-3" aria-labelledby="pending-refunds">
          <h2 id="pending-refunds" className="text-lg font-bold">
            در انتظار بازپرداخت
          </h2>
          <p className="text-sm text-[var(--admin-color-muted)]">
            درخواست‌های باز بر اساس قدیمی‌ترین مورد نمایش داده می‌شوند.
          </p>
          <DataTable
            caption="صف بازگشت وجه"
            getRowKey={(row) => row.id}
            rows={queue.value?.rows ?? []}
            loading={queue.loading}
            error={queue.error ? { description: queue.error } : undefined}
            emptyTitle="درخواست بازی وجود ندارد."
            columns={[
              ...columns,
              { id: 'age', header: 'مدت انتظار', cell: (row) => age(row.createdAt) },
              {
                id: 'remaining',
                header: 'مانده',
                cell: (row) => toman(String(row.remainingToman)),
              },
              detailColumn,
              ...(canRecord
                ? [
                    {
                      id: 'record',
                      header: 'اقدام',
                      cell: (row: Refund) => (
                        <Button size="sm" onClick={() => setModal({ mode: 'record', id: row.id })}>
                          ثبت بازپرداخت
                        </Button>
                      ),
                    },
                  ]
                : []),
            ]}
          />
          {queue.value && (
            <Pagination page={queuePage} list={queue.value} onChange={setQueuePage} />
          )}
        </section>
        <section className="space-y-3" aria-labelledby="refund-history">
          <h2 id="refund-history" className="text-lg font-bold">
            تاریخچه بازگشت وجه
          </h2>
          <div className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr]">
            <form onSubmit={searchHistory} className="flex min-w-0 gap-2">
              <Input
                name="search"
                aria-label="جست‌وجوی تاریخچه"
                placeholder="شماره سفارش یا مشتری"
                maxLength={120}
              />
              <Button type="submit" variant="outline">
                جست‌وجو
              </Button>
            </form>
            <Select
              aria-label="وضعیت درخواست"
              value={status}
              onValueChange={(value) => {
                setStatus(value);
                setHistoryPage(1);
              }}
              options={[
                { value: '', label: 'همه وضعیت‌ها' },
                ...Object.entries(statuses).map(([value, label]) => ({ value, label })),
              ]}
            />
            <FinanceRangeFields
              label="بازهٔ تاریخچه"
              value={effective}
              onChange={(value) => {
                setHistoryRange(value);
                setHistoryPage(1);
              }}
            />
          </div>
          {historyRange && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setHistoryRange(undefined);
                setHistoryPage(1);
              }}
            >
              پیروی از بازهٔ گزارش
            </Button>
          )}
          {!validRange(effective) && <p role="alert">بازهٔ تاریخچه معتبر نیست.</p>}
          {validRange(effective) && (
            <DataTable
              caption="تاریخچه بازگشت وجه"
              getRowKey={(row) => row.id}
              rows={history.value?.rows ?? []}
              loading={history.loading}
              error={history.error ? { description: history.error } : undefined}
              emptyTitle="درخواستی در این بازه پیدا نشد."
              columns={[
                ...columns,
                { id: 'paid', header: 'پرداخت‌شده', cell: (row) => toman(String(row.paidToman)) },
                { id: 'status', header: 'وضعیت', cell: (row) => statuses[row.status] },
                detailColumn,
              ]}
            />
          )}
          {history.value && (
            <Pagination page={historyPage} list={history.value} onChange={setHistoryPage} />
          )}
        </section>
      </div>
      {modal && (
        <DialogContent
          title={
            modal.mode === 'manual'
              ? 'درخواست دستی بازپرداخت'
              : modal.mode === 'record'
                ? 'ثبت بازپرداخت واقعی'
                : modal.mode === 'cancel'
                  ? 'لغو درخواست بازپرداخت'
                  : 'جزئیات بازپرداخت'
          }
        >
          {modal.mode === 'manual' ? (
            <ManualRefundRequestForm orderId={orderId} onSaved={save} />
          ) : modal.mode === 'cancel' ? (
            <CancelRefundRequestForm
              refundId={modal.id}
              onSaved={() => {
                setModal({ mode: 'detail', id: modal.id });
                refreshLists();
              }}
            />
          ) : (
            <>
              {detail.loading && <p role="status">در حال دریافت جزئیات…</p>}
              {detail.error && <p role="alert">{detail.error}</p>}
              {detail.value &&
                (modal.mode === 'record' && detail.value.remainingToman > 0 ? (
                  <RefundPayoutForm
                    key={detail.value.id}
                    row={detail.value}
                    canSelect={can('finance.accounts.select')}
                    canManage={can('finance.accounts.manage')}
                    onSaved={save}
                  />
                ) : (
                  <RefundDetails
                    row={detail.value}
                    canRecord={canRecord}
                    readReceipt={can('finance.documents.read')}
                    readOrder={can('orders.read')}
                    onRecord={() => setModal({ mode: 'record', id: detail.value!.id })}
                    onCancel={
                      can('finance.write')
                        ? () => setModal({ mode: 'cancel', id: detail.value!.id })
                        : undefined
                    }
                  />
                ))}
            </>
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function RefundSummary({ report }: { report: RefundReport }) {
  const { total, days, channels } = summarizeRefunds(report.rows);
  const short = (value: bigint) =>
    value > BigInt(0) && value < BigInt(10_000) ? toman(value) : millions(value);
  return (
    <section aria-label="آمار بازگشت وجه" className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['مانده در انتظار', short(BigInt(report.pendingToman)), toman(report.pendingToman)],
          ['بازپرداخت در بازه', short(total), toman(total)],
          ['قدیمی‌ترین مورد باز', report.oldestPendingAt ? age(report.oldestPendingAt) : '—'],
          ['تعداد درخواست‌ها در بازه', number(report.requestCount)],
        ].map(([label, value, exact]) => (
          <div
            key={label}
            className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
          >
            <p className="text-sm text-[var(--admin-color-muted)]">{label}</p>
            <p className="mt-2 font-black" title={exact}>
              {value}
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <FinanceBars
          title="روند بازپرداخت"
          entries={[...days].map(([day, amount]) => ({ key: day, label: persianDay(day), amount }))}
          format={toman}
        />
        <FinanceBars
          title="بازپرداخت به تفکیک کانال"
          entries={[...channels].map(([channel, amount]) => ({
            key: channel,
            label: orderChannelLabels[channel],
            amount,
          }))}
          format={toman}
        />
      </div>
    </section>
  );
}

function RefundDetails({
  row,
  canRecord,
  readReceipt,
  readOrder,
  onRecord,
  onCancel,
}: {
  row: Refund;
  canRecord: boolean;
  readReceipt: boolean;
  readOrder: boolean;
  onRecord: () => void;
  onCancel?: () => void;
}) {
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        {[
          ['سفارش', row.orderNumber],
          ['مشتری', row.customer],
          ['کانال', orderChannelLabels[row.channel]],
          ['وضعیت', statuses[row.status]],
          ['مبلغ درخواست', toman(String(row.amountToman))],
          ['مبلغ پرداخت‌شده', toman(String(row.paidToman))],
          ['مانده', toman(String(row.remainingToman))],
          ['دلیل', row.reason || 'ثبت نشده'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-[var(--admin-color-surface-muted)] p-3">
            <dt>{label}</dt>
            <dd className="mt-1 break-words font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      {readOrder && (
        <Link className="block underline" href={`/orders/${row.orderId}`}>
          مشاهده سفارش
        </Link>
      )}
      <div className="flex flex-wrap gap-2">
        {canRecord && row.remainingToman > 0 && <Button onClick={onRecord}>ثبت بازپرداخت</Button>}
        {onCancel && row.status === 'PENDING' && row.paidToman === 0 && (
          <Button variant="outline" onClick={onCancel}>
            لغو درخواست
          </Button>
        )}
      </div>
      <section className="space-y-3">
        <h3 className="font-bold">پرداخت‌های مرحله‌ای</h3>
        {row.disbursements.length === 0 && (
          <p>
            {row.paidToman ? 'بازپرداخت در سوابق پیشین تأیید شده است.' : 'پرداختی ثبت نشده است.'}
          </p>
        )}
        {row.disbursements.map((item) => (
          <article
            key={item.id}
            className="space-y-1 rounded-lg border border-[var(--admin-color-border)] p-3"
          >
            <strong>
              {persianDay(item.paidDay)} · {toman(String(item.amountToman))}
            </strong>
            <p>
              {item.accountLabel ?? 'حساب تعیین نشده'} ·{' '}
              {item.posted ? 'دارای سند دفتر' : 'سند دفتر ندارد'}
            </p>
            <p>
              ثبت {formatAdminDateTime(item.createdAt)} · ثبت‌کننده <bdi>{item.actorId}</bdi>
            </p>
            {item.reference && (
              <p>
                پیگیری <bdi>{item.reference}</bdi>
              </p>
            )}
            {item.note && <p className="break-words">{item.note}</p>}
            {readReceipt && <PayoutDocuments id={item.id} />}
          </article>
        ))}
      </section>
    </div>
  );
}

function PayoutDocuments({ id }: { id: string }) {
  const path = `/api/finance/cash-flow/documents/refund-payout/${id}`;
  const data = useFinanceResource<Document[]>(path);
  return (
    <>
      {data.error && <p role="alert">{data.error}</p>}
      {data.value?.map((row, index) => (
        <a className="block underline" key={row.id} href={`${path}/${row.id}`}>
          دریافت رسید {number(index + 1)}
        </a>
      ))}
    </>
  );
}

function Pagination({
  page,
  list,
  onChange,
}: {
  page: number;
  list: RefundPage;
  onChange: (page: number) => void;
}) {
  if (page === 1 && list.total <= list.limit) return null;
  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onChange(page - 1)}>
        قبلی
      </Button>
      <span>صفحهٔ {number(page)}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={page * list.limit >= list.total}
        onClick={() => onChange(page + 1)}
      >
        بعدی
      </Button>
    </div>
  );
}

function age(value: string) {
  const days = Math.max(0, Math.floor((Date.now() - Date.parse(value)) / 86_400_000));
  return days ? `${number(days)} روز` : 'کمتر از یک روز';
}
