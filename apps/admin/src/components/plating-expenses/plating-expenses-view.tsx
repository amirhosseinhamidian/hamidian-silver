'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import {
  requestFinanceAccount,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { millions, toman } from '@/lib/finance/report-money';
import { Button } from '@/components/ui/button';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import type { AdminPermission } from '@/lib/auth/access-control';
import {
  endpoint,
  purposeLabels,
  summarizeExpenses,
  type Expense,
  type ExpenseDay,
  type ExpenseDetail,
  type ExpenseDocument,
  type ExpenseList,
} from '@/lib/plating-expenses/model';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  periodRange,
  persianDay,
  presets,
  rangeLabel,
  validRange,
  type DateRange,
  type Preset,
} from '@/lib/finance/report-period';
import {
  ExpenseFiles,
  PlatingExpenseForm,
  receiptFiles,
  uploadReceipts,
} from './plating-expense-form';

type Modal =
  | { mode: 'create' }
  | { mode: 'detail'; id: string }
  | { mode: 'correct' | 'void'; expense: Expense };
const number = new Intl.NumberFormat('fa-IR');

export function PlatingExpensesView({
  permissions,
  initialRecord,
}: {
  permissions: readonly AdminPermission[];
  initialRecord?: string;
}) {
  const can = (permission: AdminPermission) => permissions.includes(permission);
  const [preset, setPreset] = useState<Preset>('monthly');
  const [range, setRange] = useState(() => periodRange('monthly'));
  const [override, setOverride] = useState<DateRange>();
  const [search, setSearch] = useState('');
  const [account, setAccount] = useState('');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [accountError, setAccountError] = useState('');
  const [modal, setModal] = useState<Modal | undefined>(
    initialRecord ? { mode: 'detail', id: initialRecord } : undefined,
  );

  useEffect(() => {
    let active = true;
    void requestFinanceAccount<FinancialAccount[]>().then(
      (rows) => {
        if (active) setAccounts(rows);
      },
      () => {
        if (active) setAccountError('خواندن فهرست حساب‌های مالی انجام نشد.');
      },
    );
    return () => {
      active = false;
    };
  }, []);

  const history = override ?? range;
  const filters = new URLSearchParams({ ...history, page: String(page) });
  if (search) filters.set('search', search);
  if (account) filters.set('account', account);
  const report = useFinanceResource<ExpenseDay[]>(
    validRange(range) ? `${endpoint}/report?${new URLSearchParams(range)}` : null,
    revision,
  );
  const list = useFinanceResource<ExpenseList>(
    validRange(history) ? `${endpoint}?${filters}` : null,
    revision,
  );
  const editing = modal?.mode === 'correct' || modal?.mode === 'void' ? modal.expense : undefined;
  function show(id: string) {
    setModal({ mode: 'detail', id });
  }
  const columns: DataTableColumn<Expense>[] = [
    { id: 'date', header: 'تاریخ پرداخت', cell: (row) => persianDay(row.paidDay) },
    { id: 'amount', header: 'مبلغ', cell: (row) => toman(row.amountToman) },
    {
      id: 'count',
      header: 'تعداد محصولات',
      cell: (row) => (row.productCount === null ? 'ثبت نشده' : number.format(row.productCount)),
    },
    { id: 'account', header: 'حساب پرداخت‌کننده', cell: (row) => row.accountLabel ?? 'تعیین نشده' },
    {
      id: 'note',
      header: 'توضیحات',
      cell: (row) => <span className="block max-w-64 truncate">{row.note ?? '—'}</span>,
    },
    {
      id: 'status',
      header: 'وضعیت',
      cell: (row) => (row.voidedAt ? 'ابطال‌شده' : row.posted ? 'ثبت دفتر' : 'سند ندارد'),
    },
    {
      id: 'details',
      header: 'جزئیات و رسید',
      cell: (row) => (
        <Button size="sm" variant="outline" onClick={() => show(row.id)}>
          مشاهده
        </Button>
      ),
    },
  ];
  function searchHistory(event: FormEvent<HTMLFormElement>) {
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
        <header className="flex flex-wrap items-start justify-between gap-3">
          <h1 className="text-2xl font-black sm:text-3xl">هزینه‌های آبکاری</h1>
          {can('finance.record') && (
            <DialogTrigger asChild>
              <Button onClick={() => setModal({ mode: 'create' })}>ثبت هزینه آبکاری</Button>
            </DialogTrigger>
          )}
        </header>
        <section
          aria-label="فیلتر گزارش"
          className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_2fr]"
        >
          <Select
            aria-label="دوره گزارش"
            value={preset}
            onValueChange={(value) => {
              setPreset(value as Preset);
              setRange(periodRange(value as Preset));
              setPage(1);
            }}
            options={presets.map(([value, label]) => ({ value, label }))}
          />
          <FinanceRangeFields
            label="بازهٔ سراسری"
            value={range}
            onChange={(value) => {
              setRange(value);
              setPage(1);
            }}
          />
          {!validRange(range) && <p role="alert">بازهٔ معتبر حداکثر ۳۶۷ روزه انتخاب کنید.</p>}
        </section>
        {report.loading && <p role="status">در حال دریافت گزارش…</p>}
        {report.error && <p role="alert">{report.error}</p>}
        {report.value && <ExpenseSummary rows={report.value} />}
        <section aria-labelledby="expense-history" className="space-y-3">
          <h2 id="expense-history" className="text-lg font-bold">
            تاریخچه هزینه‌های آبکاری
          </h2>
          <div className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr]">
            <form onSubmit={searchHistory} className="flex min-w-0 gap-2">
              <Input
                name="search"
                type="search"
                aria-label="جست‌وجوی تاریخچه"
                placeholder="شناسه، توضیح یا حساب"
                maxLength={150}
              />
              <Button variant="outline" type="submit">
                جست‌وجو
              </Button>
            </form>
            <Select
              aria-label="فیلتر حساب"
              value={account}
              onValueChange={(value) => {
                setAccount(value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'همه حساب‌ها' },
                { value: 'unassigned', label: 'بدون حساب' },
                ...accounts.map(({ id, label }) => ({ value: id, label })),
              ]}
            />
            <FinanceRangeFields
              label="بازهٔ تاریخچه"
              value={history}
              onChange={(value) => {
                setOverride(value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {validRange(history) ? (
              <p>{rangeLabel(history)}</p>
            ) : (
              <p role="alert">بازهٔ تاریخچه معتبر نیست.</p>
            )}
            {override && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setOverride(undefined);
                  setPage(1);
                }}
              >
                پیروی از بازهٔ سراسری
              </Button>
            )}
          </div>
          {accountError && <p role="alert">{accountError}</p>}
          {validRange(history) && (
            <DataTable
              caption="تاریخچه هزینه‌های آبکاری"
              getRowKey={(row) => row.id}
              rows={list.value?.rows ?? []}
              columns={columns}
              loading={list.loading}
              error={list.error ? { description: list.error } : undefined}
              emptyTitle="هزینه‌ای در این بازه ثبت نشده است."
            />
          )}
          {list.value && list.value.total > list.value.limit && (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="outline"
                size="sm"
                disabled={page === 1}
                onClick={() => setPage(page - 1)}
              >
                قبلی
              </Button>
              <span>
                صفحهٔ {number.format(page)} از{' '}
                {number.format(Math.ceil(list.value.total / list.value.limit))}
              </span>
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
            modal.mode === 'detail'
              ? 'جزئیات هزینه آبکاری'
              : modal.mode === 'correct'
                ? 'اصلاح هزینه آبکاری'
                : modal.mode === 'void'
                  ? 'ابطال هزینه آبکاری'
                  : 'ثبت هزینه آبکاری'
          }
          description={
            modal.mode === 'void'
              ? 'رکورد و رسید حفظ می‌شوند و مبلغ از گزارش هزینه کسر می‌شود.'
              : undefined
          }
        >
          {modal.mode === 'detail' ? (
            <ExpenseDetails
              key={modal.id}
              id={modal.id}
              revision={revision}
              canCorrect={can('finance.correct')}
              canVoid={can('finance.void')}
              readDocuments={can('finance.documents.read')}
              writeDocuments={can('finance.documents.write')}
              onChange={(mode, expense) => setModal({ mode, expense })}
            />
          ) : (
            <PlatingExpenseForm
              key={modal.mode}
              mode={modal.mode}
              expense={editing}
              accounts={accounts.filter((item) => item.isActive || item.id === editing?.accountId)}
              canSelect={can('finance.accounts.select')}
              canAttach={can('finance.documents.write')}
              onAccountAdded={
                can('finance.accounts.manage') && can('finance.accounts.select')
                  ? (item) => setAccounts((list) => [...list, item])
                  : undefined
              }
              onSave={(id) => {
                refresh((value) => value + 1);
                show(id);
              }}
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function ExpenseSummary({ rows }: { rows: ExpenseDay[] }) {
  const { amount, products, missing, entries } = summarizeExpenses(rows);
  const stats = [
    {
      title: 'مجموع هزینه آبکاری',
      value: entries ? millions(amount) : 'هزینه‌ای ثبت نشده',
      exact: entries ? toman(amount) : undefined,
    },
    {
      title: 'تعداد محصولات آبکاری‌شده',
      value: products === null ? 'ثبت نشده' : number.format(products),
    },
    { title: 'تعداد دفعات ثبت هزینه', value: number.format(entries) },
  ];
  function points(kind: 'amountToman' | 'productCount') {
    return rows.map((row) => ({
      key: row.day,
      label: persianDay(row.day),
      amount: row[kind] === null ? null : BigInt(row[kind]),
    }));
  }
  return (
    <section className="space-y-3" aria-label="آمار آبکاری بر اساس تاریخ پرداخت">
      <div className="grid gap-3 sm:grid-cols-3">
        {stats.map(({ title, value, exact }) => (
          <div
            key={title}
            className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
          >
            <p className="text-sm text-[var(--admin-color-muted)]">{title}</p>
            <p className="mt-2 text-xl font-black" title={exact}>
              {value}
            </p>
          </div>
        ))}
      </div>
      {missing > 0 && (
        <p className="text-sm text-[var(--admin-color-muted)]">
          تعداد محصولات برای {number.format(missing)} ثبت وارد نشده است. آمار تعداد بر اساس مقادیر
          واردشده است.
        </p>
      )}
      <div className="grid gap-3 lg:grid-cols-2">
        <FinanceBars
          title="روند روزانه هزینه آبکاری"
          entries={points('amountToman')}
          format={toman}
        />
        <FinanceBars
          title="تعداد ثبت‌شدهٔ محصولات به تفکیک روز پرداخت"
          entries={points('productCount')}
          format={(value) => number.format(value)}
        />
      </div>
    </section>
  );
}

function ExpenseDetails({
  id,
  revision,
  canCorrect,
  canVoid,
  readDocuments,
  writeDocuments,
  onChange,
}: {
  id: string;
  revision: number;
  canCorrect: boolean;
  canVoid: boolean;
  readDocuments: boolean;
  writeDocuments: boolean;
  onChange: (mode: 'correct' | 'void', expense: ExpenseDetail) => void;
}) {
  const result = useFinanceResource<ExpenseDetail>(`${endpoint}/${id}`, revision);
  if (result.error) return <p role="alert">{result.error}</p>;
  const row = result.value;
  if (!row) return <p role="status">در حال دریافت جزئیات…</p>;
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        {[
          ['تاریخ پرداخت', persianDay(row.paidDay)],
          ['تاریخ انجام', row.serviceDay ? persianDay(row.serviceDay) : 'ثبت نشده'],
          ['مبلغ هزینه', toman(row.amountToman)],
          [
            'تعداد محصولات',
            row.productCount === null ? 'ثبت نشده' : number.format(row.productCount),
          ],
          ['حساب', row.accountLabel ?? 'تعیین نشده'],
          ['ماهیت', purposeLabels[row.purpose]],
          ['وضعیت', row.voidedAt ? 'ابطال‌شده' : row.posted ? 'ثبت دفتر' : 'سند ندارد'],
          ['توضیح', row.note ?? 'ثبت نشده'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-[var(--admin-color-surface-muted)] p-3">
            <dt>{label}</dt>
            <dd className="mt-1 break-words font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {!row.voidedAt && (
        <div className="flex flex-wrap gap-2">
          {canCorrect && (
            <Button variant="outline" onClick={() => onChange('correct', row)}>
              اصلاح هزینه
            </Button>
          )}
          {canVoid && (
            <Button variant="outline" onClick={() => onChange('void', row)}>
              ابطال هزینه
            </Button>
          )}
        </div>
      )}
      {(readDocuments || writeDocuments) && (
        <ExpenseDocuments id={id} read={readDocuments} write={writeDocuments} />
      )}
      <section className="space-y-2">
        <h3 className="font-bold">سابقهٔ تغییرات</h3>
        {row.revisions.map(({ version, createdAt, reason, values }) => (
          <details
            key={version}
            className="rounded-lg border border-[var(--admin-color-border)] p-3"
          >
            <summary className="cursor-pointer">
              نسخه {formatAdminInteger(version)} · {formatAdminDateTime(createdAt)} ·{' '}
              {reason ?? 'ثبت اولیه'}
            </summary>
            <p className="mt-2">
              {persianDay(values.paidDay)} · {toman(values.amountToman)} ·{' '}
              {purposeLabels[values.purpose]}
            </p>
            <p>
              تاریخ انجام {values.serviceDay ? persianDay(values.serviceDay) : 'ثبت نشده'} · تعداد{' '}
              {values.productCount === null ? 'ثبت نشده' : number.format(values.productCount)}
            </p>
            {values.note && <p className="break-words">{values.note}</p>}
          </details>
        ))}
      </section>
    </div>
  );
}

function ExpenseDocuments({ id, read, write }: { id: string; read: boolean; write: boolean }) {
  const [version, refresh] = useState(0);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<{ text: string; failed: boolean }>();
  const docs = useFinanceResource<ExpenseDocument[]>(
    read ? `${endpoint}/${id}/documents` : null,
    version,
  );
  async function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setMessage(undefined);
    try {
      const files = receiptFiles(data);
      if (!files.length) throw new Error('یک رسید انتخاب کنید.');
      await uploadReceipts(id, files);
      form.reset();
      setMessage({ text: 'رسید ثبت شد.', failed: false });
      refresh((value) => value + 1);
    } catch (error) {
      setMessage({
        text: error instanceof Error ? error.message : 'ثبت رسید ناموفق بود.',
        failed: true,
      });
    } finally {
      setPending(false);
    }
  }
  return (
    <section className="space-y-2">
      <h3 className="font-bold">مستندات</h3>
      {docs.loading && <p role="status">در حال دریافت رسید…</p>}
      {docs.error && <p role="alert">{docs.error}</p>}
      {docs.value?.length === 0 && <p>رسیدی ثبت نشده است.</p>}
      {docs.value?.map((document, index) => (
        <a
          key={document.id}
          className="block text-[var(--admin-color-primary)] underline"
          href={`${endpoint}/${id}/documents/${document.id}`}
        >
          دریافت رسید {number.format(index + 1)}
        </a>
      ))}
      {write && (
        <form className="space-y-2" onSubmit={attach}>
          <ExpenseFiles disabled={pending} />
          <Button variant="outline" type="submit" disabled={pending}>
            {pending ? 'در حال بارگذاری…' : 'افزودن رسید'}
          </Button>
          {message && <p role={message.failed ? 'alert' : 'status'}>{message.text}</p>}
        </form>
      )}
    </section>
  );
}
