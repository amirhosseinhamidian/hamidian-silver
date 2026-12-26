'use client';

import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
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
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  transferError,
  transferRequest,
  type Transfer,
  type TransferList,
  type TransferSupplier,
} from '@/lib/supplier-transfers/client';
import {
  periodRange,
  persianDay,
  presets,
  summarize,
  supplierReportCsv,
  type DateRange,
  type Preset,
  type ReportRow,
} from '@/lib/supplier-transfers/report';
import { SupplierTransferDetails } from './supplier-transfer-detail';
import { SupplierTransferForm } from './supplier-transfer-form';
import {
  rangeLabel,
  SupplierTransferPeriods,
  SupplierTransferSummary,
  toman,
  TransferRangeFields,
} from './supplier-transfer-report';
import { useTransferResource } from './use-transfer-resource';

type DialogMode =
  | { kind: 'create' }
  | { kind: 'detail'; id: string }
  | { kind: 'correct' | 'return'; transfer: Transfer };

export function SupplierTransfersView({
  permissions,
  initialSupplier = '',
  initialCreate = false,
  initialRecord,
}: {
  permissions: readonly AdminPermission[];
  initialSupplier?: string;
  initialCreate?: boolean;
  initialRecord?: string;
}) {
  const [supplier, setSupplier] = useState(initialSupplier);
  const [preset, setPreset] = useState<Preset>('monthly');
  const [range, setRange] = useState(() => periodRange('monthly'));
  const [historyRange, setHistoryRange] = useState<DateRange>();
  const [periodDetails, setPeriodDetails] = useState(false);
  const [tab, setTab] = useState<'history' | 'report'>('history');
  const [search, setSearch] = useState('');
  const [account, setAccount] = useState('');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [modal, setModal] = useState<DialogMode | undefined>(
    initialRecord
      ? { kind: 'detail', id: initialRecord }
      : initialCreate
        ? { kind: 'create' }
        : undefined,
  );
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [accountError, setAccountError] = useState('');
  const [exportPending, setExportPending] = useState(false);
  const [exportError, setExportError] = useState('');
  const can = (permission: AdminPermission) => permissions.includes(permission);

  useEffect(() => {
    let current = true;
    void requestFinanceAccount<FinancialAccount[]>().then(
      (values) => {
        if (current) setAccounts(values);
      },
      (error: unknown) => {
        if (current) setAccountError(transferError(error));
      },
    );
    return () => {
      current = false;
    };
  }, []);

  const suppliers = useTransferResource<TransferSupplier[]>('/suppliers');
  const reportQuery = query(range, supplier);
  const history = historyRange ?? range;
  const tableQuery = query(history, supplier);
  tableQuery.set('page', String(page));
  if (search) tableQuery.set('search', search);
  if (account) tableQuery.set('account', account);
  if (periodDetails) tableQuery.set('activity', 'period');

  const stats = useTransferResource<ReportRow[]>(
    validRange(range) ? `/report?${reportQuery}` : null,
    revision,
  );
  const registry = useTransferResource<TransferList>(
    tab === 'history' && validRange(history) ? `?${tableQuery}` : null,
    revision,
  );
  const report = stats.value && summarize(stats.value, range, preset);

  const supplierTitle = initialSupplier
    ? suppliers.value?.find((option) => option.id === initialSupplier)?.name
    : undefined;
  const editing =
    modal?.kind === 'correct' || modal?.kind === 'return' ? modal.transfer : undefined;
  const order = ({ id }: Transfer) => setModal({ kind: 'detail', id });

  function save(id: string, keepOpen: boolean) {
    refresh((current) => current + 1);
    if (!keepOpen) setModal({ kind: 'detail', id });
  }

  async function exportReport() {
    setExportError('');
    setExportPending(true);
    try {
      const data = await transferRequest<ReportRow[]>(`/report/export?${reportQuery}`);
      const blob = new Blob([supplierReportCsv(data, range, preset)], {
        type: 'text/csv;charset=utf-8',
      });
      const download = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = download;
      link.download = `supplier-transfers-${range.from}-${range.to}.csv`;
      document.body.append(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(download), 1000);
    } catch (error) {
      setExportError(transferError(error));
    } finally {
      setExportPending(false);
    }
  }

  function selectPeriod(value: DateRange) {
    setHistoryRange(value);
    setPeriodDetails(true);
    setSearch('');
    setAccount('');
    setPage(1);
    setTab('history');
  }

  function changeSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
    setPage(1);
  }

  const columns: DataTableColumn<Transfer>[] = [
    { id: 'date', header: 'تاریخ واریز', cell: (row) => persianDay(row.paidDay) },
    { id: 'supplier', header: 'تأمین‌کننده', cell: (row) => row.supplierName },
    {
      id: 'amount',
      header: 'مبلغ',
      cell: (row) => (
        <>
          {toman(row.amountToman)}
          {periodDetails && (row.paidDay < history.from || row.paidDay > history.to) && (
            <p className="text-xs text-[var(--admin-color-muted)]">اصل واریز خارج از بازهٔ برگشت</p>
          )}
        </>
      ),
    },
    { id: 'account', header: 'حساب پرداخت‌کننده', cell: (row) => row.accountLabel ?? 'تعیین نشده' },
    { id: 'status', header: 'دفتر', cell: (row) => (row.posted ? 'ثبت شده' : 'سند ندارد') },
    {
      id: 'details',
      header: 'مشاهده و مستندات',
      cell: (row) => (
        <Button variant="outline" size="sm" onClick={() => order(row)}>
          جزئیات
        </Button>
      ),
    },
  ];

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
            <h1 className="text-2xl font-black sm:text-3xl">واریزی تأمین‌کنندگان</h1>
            {supplierTitle && <p className="mt-2 text-sm font-semibold">{supplierTitle}</p>}
            {initialSupplier && (
              <Link className="mt-2 inline-block text-sm underline" href="/suppliers">
                مدیریت تأمین‌کنندگان
              </Link>
            )}
          </div>
          {can('finance.record') && (
            <DialogTrigger asChild>
              <Button onClick={() => setModal({ kind: 'create' })}>ثبت واریزی</Button>
            </DialogTrigger>
          )}
        </header>

        <div className="flex flex-wrap gap-2" role="group" aria-label="نمای واریزی‌ها">
          <Button
            variant={tab === 'history' ? 'primary' : 'outline'}
            aria-pressed={tab === 'history'}
            onClick={() => setTab('history')}
          >
            نمای کلی و تاریخچه
          </Button>
          <Button
            variant={tab === 'report' ? 'primary' : 'outline'}
            aria-pressed={tab === 'report'}
            onClick={() => setTab('report')}
          >
            گزارش دوره‌ای
          </Button>
        </div>

        <section
          className="space-y-3 rounded-xl border border-[var(--admin-color-border)] p-4"
          aria-label="فیلترهای سراسری"
        >
          <div className="grid gap-3 lg:grid-cols-[1fr_1fr_2fr] lg:items-end">
            <Select
              aria-label="دورهٔ گزارش"
              value={preset}
              onValueChange={(value) => {
                setPreset(value as Preset);
                setRange(periodRange(value as Preset));
                setPage(1);
              }}
              options={presets.map(([value, label]) => ({ value, label }))}
            />
            <Select
              aria-label="فیلتر تأمین‌کننده"
              value={supplier}
              onValueChange={(id) => {
                setSupplier(id);
                setPage(1);
              }}
              options={[
                { value: '', label: 'همه تأمین‌کنندگان' },
                ...(suppliers.value ?? []).map(({ id, name }) => ({ value: id, label: name })),
              ]}
            />
            <TransferRangeFields
              label="بازهٔ سراسری"
              value={range}
              onChange={(value) => {
                setRange(value);
                setPage(1);
              }}
            />
          </div>
          <p className="text-xs text-[var(--admin-color-muted)]">
            سالانه: ۱۲ ماه اخیر · سال جاری: از ابتدای سال شمسی
          </p>
          {suppliers.error && <p role="alert">{suppliers.error}</p>}
          {!validRange(range) && <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.</p>}
        </section>

        {stats.loading && <p role="status">در حال محاسبهٔ آمار واریزی‌ها…</p>}
        {stats.error && <p role="alert">{stats.error}</p>}
        {report && <SupplierTransferSummary report={report} />}

        {tab === 'report' && (
          <section className="space-y-3" aria-labelledby="supplier-period-heading">
            <div className="flex flex-wrap justify-between gap-3">
              <h2 id="supplier-period-heading" className="text-lg font-bold">
                گزارش دوره‌ای
              </h2>
              {can('finance.export') && (
                <Button
                  variant="outline"
                  onClick={() => void exportReport()}
                  disabled={!report || exportPending}
                >
                  {exportPending ? 'در حال آماده‌سازی…' : 'دریافت گزارش CSV'}
                </Button>
              )}
            </div>
            {exportError && <p role="alert">{exportError}</p>}
            {report && <SupplierTransferPeriods report={report} onSelect={selectPeriod} />}
          </section>
        )}

        {tab === 'history' && (
          <section className="space-y-3" aria-labelledby="supplier-history-heading">
            <h2 id="supplier-history-heading" className="text-lg font-bold">
              تاریخچه واریزی‌ها
            </h2>
            <div className="grid gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr] lg:items-end">
              <form
                onSubmit={changeSearch}
                key={periodDetails ? 'period' : 'history'}
                className="flex min-w-0 gap-2"
              >
                <Input
                  type="search"
                  aria-label="جست‌وجوی تاریخچه"
                  name="search"
                  minLength={0}
                  maxLength={150}
                  placeholder="نام، توضیح یا شناسه واریزی"
                  defaultValue={search}
                />
                <Button type="submit" variant="outline">
                  جست‌وجو
                </Button>
              </form>
              <Select
                aria-label="فیلتر حساب"
                value={account}
                onValueChange={(id) => {
                  setAccount(id);
                  setPage(1);
                }}
                options={[
                  { value: '', label: 'همه حساب‌ها' },
                  { value: 'unassigned', label: 'بدون حساب' },
                  ...accounts.map(({ id, label }) => ({ value: id, label })),
                ]}
              />
              <TransferRangeFields
                label="بازهٔ تاریخچه"
                value={history}
                onChange={(value) => {
                  setHistoryRange(value);
                  setPage(1);
                }}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              <p>
                {validRange(history)
                  ? rangeLabel(history)
                  : 'بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.'}
              </p>
              {historyRange && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setHistoryRange(undefined);
                    setPeriodDetails(false);
                    setPage(1);
                  }}
                >
                  پیروی از بازهٔ سراسری
                </Button>
              )}
              {periodDetails && (
                <p className="text-[var(--admin-color-muted)]">
                  واریزی‌ها و سوابق دارای برگشت در این دوره
                </p>
              )}
            </div>
            {accountError && <p role="alert">{accountError}</p>}
            {validRange(history) && (
              <DataTable
                caption="تاریخچه واریزی تأمین‌کنندگان"
                loading={registry.loading}
                rows={registry.value?.rows ?? []}
                columns={columns}
                getRowKey={(row) => row.id}
                emptyTitle="واریزی در این بازه پیدا نشد"
                error={registry.error ? { description: registry.error } : undefined}
              />
            )}
            {registry.value && registry.value.total > registry.value.limit && (
              <div className="flex flex-wrap items-center gap-2" aria-label="صفحه‌بندی تاریخچه">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1}
                  onClick={() => setPage(page - 1)}
                >
                  قبلی
                </Button>
                <span>
                  صفحهٔ {formatAdminInteger(page)} از{' '}
                  {formatAdminInteger(Math.ceil(registry.value.total / registry.value.limit))}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page * registry.value.limit >= registry.value.total}
                  onClick={() => setPage(page + 1)}
                >
                  بعدی
                </Button>
              </div>
            )}
          </section>
        )}
      </div>

      {modal && (
        <DialogContent
          title={
            modal.kind === 'detail'
              ? 'جزئیات واریزی'
              : modal.kind === 'correct'
                ? 'اصلاح واریزی تأمین‌کننده'
                : modal.kind === 'return'
                  ? 'ثبت برگشت وجه تأمین‌کننده'
                  : 'ثبت واریزی تأمین‌کننده'
          }
          size={modal.kind === 'detail' ? 'lg' : 'md'}
        >
          {modal.kind === 'detail' ? (
            <SupplierTransferDetails
              key={modal.id}
              id={modal.id}
              revision={revision}
              readDocuments={can('finance.documents.read')}
              writeDocuments={can('finance.documents.write')}
              canCorrect={can('finance.correct')}
              canReturn={can('finance.record')}
              onCorrect={(transfer) => setModal({ kind: 'correct', transfer })}
              onReturn={(transfer) => setModal({ kind: 'return', transfer })}
            />
          ) : (
            <SupplierTransferForm
              key={modal.kind}
              mode={modal.kind}
              transfer={editing}
              suppliers={suppliers.value ?? []}
              initialSupplier={supplier}
              canAttach={can('finance.documents.write')}
              accounts={accounts.filter((item) => item.isActive || item.id === editing?.accountId)}
              canSelect={can('finance.accounts.select')}
              onSaved={save}
              onAccountAdded={
                can('finance.accounts.manage') && can('finance.accounts.select')
                  ? (item) => setAccounts((list) => [...list, item])
                  : undefined
              }
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function query(range: DateRange, supplier: string) {
  const params = new URLSearchParams(range);
  if (supplier) params.set('supplierId', supplier);
  return params;
}

function validRange(range: DateRange) {
  return (
    !!range.from &&
    !!range.to &&
    range.from <= range.to &&
    Date.parse(range.to) - Date.parse(range.from) <= 366 * 86400000
  );
}
