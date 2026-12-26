'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { FinanceBars, FinanceRangeFields } from '@/components/finance/finance-report-controls';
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
import {
  endpoint,
  summarizeCurrentExpenses,
  type Category,
  type Expense,
  type ExpenseList,
  type ExpenseReminders,
  type ReportRow,
} from '@/lib/current-expenses/model';
import { millions, toman } from '@/lib/finance/report-money';
import {
  periodRange,
  persianDay,
  presets,
  rangeLabel,
  validRange,
  type DateRange,
  type Preset,
} from '@/lib/finance/report-period';
import { requestFinanceResource } from '@/lib/finance/resource-client';
import { formatAdminInteger as number } from '@/lib/presentation/formatters';
import { CurrentExpenseDetails } from './current-expense-detail';
import { CurrentExpenseForm } from './current-expense-form';
import { ManageExpenseCategories } from './expense-categories';

type Modal =
  | { mode: 'categories' }
  | { mode: 'create' }
  | { mode: 'detail'; id: string }
  | { mode: 'correct'; expense: Expense };

export function CurrentExpensesView({
  permissions,
  initialRecord,
}: {
  permissions: readonly AdminPermission[];
  initialRecord?: string;
}) {
  const can = (permission: AdminPermission) => permissions.includes(permission);
  const [kind, setKind] = useState<Expense['kind']>('OPERATING');
  const [range, setRange] = useState(() => periodRange('monthly'));
  const [preset, setPreset] = useState<Preset>('monthly');
  const [historyRange, setHistoryRange] = useState<DateRange>();
  const [category, chooseCategory] = useState('');
  const [historyCategory, setHistoryCategory] = useState<string>();
  const [account, setAccount] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [revision, refresh] = useState(0);
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [accountError, setAccountError] = useState('');
  const [categoryError, setCategoryError] = useState('');
  const [modal, setModal] = useState<Modal | undefined>(
    initialRecord ? { mode: 'detail', id: initialRecord } : undefined,
  );
  const asset = kind === 'FIXED_ASSET';

  useEffect(() => {
    let current = true;
    const abort = new AbortController();
    void requestFinanceAccount<FinancialAccount[]>('', { signal: abort.signal }).then(
      (items) => {
        if (current) setAccounts(items);
      },
      () => {
        if (current) setAccountError('دریافت حساب‌های مالی انجام نشد.');
      },
    );
    void requestFinanceResource<Category[]>(`${endpoint}/categories`, {
      signal: abort.signal,
    }).then(
      (items) => {
        if (current) setCategories(items);
      },
      () => {
        if (current) setCategoryError('دریافت فهرست دسته‌ها انجام نشد.');
      },
    );
    return () => {
      current = false;
      abort.abort();
    };
  }, []);

  const effective = historyRange ?? range;
  const history = query(effective, historyCategory ?? category);
  history.set('kind', kind);
  history.set('page', String(page));
  if (account) history.set('account', account);
  if (search) history.set('search', search);
  const report = useFinanceResource<ReportRow[]>(
    !asset && validRange(range) ? `${endpoint}/report?${query(range, category)}` : null,
    revision,
  );
  const list = useFinanceResource<ExpenseList>(
    validRange(effective) ? `${endpoint}?${history}` : null,
    revision,
  );
  const editing = modal?.mode === 'correct' ? modal.expense : undefined;
  const categoryOptions = [
    { value: '', label: 'همه دسته‌ها' },
    ...categories.map(({ id, name, isActive }) => ({
      value: id,
      label: isActive ? name : `${name} (غیرفعال)`,
    })),
  ];

  function readDetails(id: string) {
    setModal({ mode: 'detail', id });
  }
  function saveCategory(item: Category) {
    setCategories((old) => [...old.filter(({ id }) => id !== item.id), item]);
    refresh((value) => value + 1);
  }
  function switchKind(value: Expense['kind']) {
    setKind(value);
    setPage(1);
  }
  function searchHistory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSearch(String(new FormData(event.currentTarget).get('search') ?? '').trim());
    setPage(1);
  }
  const columns: DataTableColumn<Expense>[] = [
    { id: 'paid', header: 'تاریخ پرداخت', cell: (row) => persianDay(row.paidDay) },
    { id: 'category', header: 'دسته', cell: (row) => row.categoryName },
    {
      id: 'description',
      header: asset ? 'شرح خرید' : 'مورد هزینه',
      cell: (row) => <span className="block max-w-64 truncate">{row.description}</span>,
    },
    { id: 'amount', header: 'مبلغ', cell: (row) => toman(row.amountToman) },
    {
      id: 'account',
      header: 'حساب پرداخت‌کننده',
      cell: (row) => row.accountLabel ?? (row.externalSource ? 'خارج از فهرست' : 'تعیین نشده'),
    },
    { id: 'posting', header: 'دفتر', cell: (row) => (row.posted ? 'ثبت شده' : 'سند ندارد') },
    {
      id: 'details',
      header: 'جزئیات و رسید',
      cell: (row) => (
        <Button variant="outline" size="sm" onClick={() => readDetails(row.id)}>
          مشاهده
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
          <h1 className="text-2xl font-black sm:text-3xl">هزینه‌های جاری</h1>
          <div className="flex flex-wrap gap-2">
            {can('finance.write') && (
              <Button variant="outline" onClick={() => setModal({ mode: 'categories' })}>
                مدیریت دسته‌های هزینه
              </Button>
            )}
            {can('finance.record') && (
              <DialogTrigger asChild>
                <Button onClick={() => setModal({ mode: 'create' })}>
                  {asset ? 'ثبت خرید دارایی بادوام' : 'ثبت هزینه'}
                </Button>
              </DialogTrigger>
            )}
          </div>
        </header>
        <div className="flex flex-wrap gap-2" role="group" aria-label="نوع نما">
          <Button
            aria-pressed={!asset}
            variant={asset ? 'outline' : 'primary'}
            onClick={() => switchKind('OPERATING')}
          >
            مخارج کاری
          </Button>
          <Button
            aria-pressed={asset}
            variant={asset ? 'primary' : 'outline'}
            onClick={() => switchKind('FIXED_ASSET')}
          >
            خرید دارایی بادوام
          </Button>
        </div>
        <section
          aria-label="فیلترهای سراسری"
          className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-[1fr_1fr_2fr]"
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
          <Select
            aria-label="فیلتر دستهٔ سراسری"
            value={category}
            options={categoryOptions}
            onValueChange={(value) => {
              chooseCategory(value);
              setPage(1);
            }}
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
          {categoryError && <p role="alert">{categoryError}</p>}
        </section>
        {report.loading && <p role="status">در حال دریافت آمار…</p>}
        {report.error && <p role="alert">{report.error}</p>}
        {report.value && <ExpenseSummary rows={report.value} range={range} />}
        {!asset && <Reminders version={revision} onSelect={readDetails} />}
        <section aria-labelledby="current-expense-history" className="space-y-3">
          <h2 id="current-expense-history" className="text-lg font-bold">
            {asset ? 'تاریخچه خرید دارایی بادوام' : 'تاریخچه هزینه‌ها'}
          </h2>
          <div className="grid items-end gap-3 rounded-xl border border-[var(--admin-color-border)] p-4 lg:grid-cols-2">
            <FinanceRangeFields
              label="بازهٔ تاریخچه"
              value={effective}
              onChange={(value) => {
                setHistoryRange(value);
                setPage(1);
              }}
            />
            <form className="flex min-w-0 gap-2" onSubmit={searchHistory}>
              <Input
                type="search"
                name="search"
                aria-label="جست‌وجوی تاریخچه"
                placeholder="مورد هزینه، دسته یا اسم حساب"
                maxLength={150}
              />
              <Button type="submit" variant="outline">
                جست‌وجو
              </Button>
            </form>
            <Select
              aria-label="فیلتر حساب تاریخچه"
              value={account}
              onValueChange={(value) => {
                setAccount(value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'همه حساب‌ها' },
                { value: 'unassigned', label: 'بدون حساب ثبت‌شده' },
                ...accounts.map(({ id, label }) => ({ value: id, label })),
              ]}
            />
            <Select
              aria-label="فیلتر دستهٔ تاریخچه"
              value={historyCategory ?? category}
              options={categoryOptions}
              onValueChange={(value) => {
                setHistoryCategory(value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2 text-sm">
            {validRange(effective) ? (
              <p>{rangeLabel(effective)}</p>
            ) : (
              <p role="alert">بازهٔ تاریخچه معتبر نیست.</p>
            )}
            {(historyRange || historyCategory !== undefined) && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                  setHistoryRange(undefined);
                  setHistoryCategory(undefined);
                  setPage(1);
                }}
              >
                پیروی از فیلتر سراسری
              </Button>
            )}
          </div>
          {accountError && <p role="alert">{accountError}</p>}
          {validRange(effective) && (
            <DataTable
              caption={asset ? 'خریدهای دارایی بادوام' : 'هزینه‌های جاری'}
              getRowKey={(item) => item.id}
              rows={list.value?.rows ?? []}
              columns={columns}
              loading={list.loading}
              emptyTitle="ثبتی در این بازه وجود ندارد."
              error={list.error ? { description: list.error } : undefined}
            />
          )}
          {list.value && (
            <Pagination
              page={page}
              limit={list.value.limit}
              total={list.value.total}
              onChange={setPage}
            />
          )}
        </section>
      </div>
      {modal && (
        <DialogContent
          title={
            modal.mode === 'categories'
              ? 'مدیریت دسته‌های هزینه'
              : modal.mode === 'detail'
                ? 'جزئیات پرداخت'
                : modal.mode === 'correct'
                  ? 'اصلاح پرداخت'
                  : asset
                    ? 'ثبت خرید دارایی بادوام'
                    : 'ثبت هزینه جاری'
          }
        >
          {modal.mode === 'categories' ? (
            <ManageExpenseCategories categories={categories} onSaved={saveCategory} />
          ) : modal.mode === 'detail' ? (
            <CurrentExpenseDetails
              key={modal.id}
              version={revision}
              id={modal.id}
              categories={categories}
              canCorrect={can('finance.correct')}
              readReceipts={can('finance.documents.read')}
              writeReceipts={can('finance.documents.write')}
              onEdit={(expense) => setModal({ mode: 'correct', expense })}
            />
          ) : (
            <CurrentExpenseForm
              key={editing?.id ?? kind}
              expense={editing}
              kind={editing?.kind ?? kind}
              categories={categories}
              initialCategory={
                categories.find((item) => item.id === category && item.isActive)?.id ?? ''
              }
              accounts={accounts.filter((item) => item.isActive || item.id === editing?.accountId)}
              canSelect={can('finance.accounts.select')}
              canAttach={can('finance.documents.write')}
              onCategoryAdded={can('finance.write') ? saveCategory : undefined}
              onAccountAdded={
                can('finance.accounts.manage') && can('finance.accounts.select')
                  ? (item) => setAccounts((old) => [...old, item])
                  : undefined
              }
              onSave={(id) => {
                refresh((value) => value + 1);
                readDetails(id);
              }}
            />
          )}
        </DialogContent>
      )}
    </Dialog>
  );
}

function ExpenseSummary({ rows, range }: { rows: ReportRow[]; range: DateRange }) {
  const { amount, count, days, categories, average } = summarizeCurrentExpenses(rows, range);
  return (
    <section className="space-y-3" aria-label="آمار هزینه‌های جاری">
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ['مجموع هزینه‌ها', summaryAmount(amount), toman(amount)],
          ['میانگین روزانهٔ بازه', summaryAmount(average), toman(average)],
          ['بیشترین دسته هزینه', categories[0]?.[1].name ?? 'ثبت نشده', undefined],
          ['تعداد هزینه‌ها', number(count), undefined],
        ].map(([name, value, exact]) => (
          <div
            key={name}
            className="rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4"
          >
            <p className="text-sm text-[var(--admin-color-muted)]">{name}</p>
            <p className="mt-2 break-words text-xl font-black" title={exact}>
              {value}
            </p>
          </div>
        ))}
      </div>
      <div className="grid gap-3 lg:grid-cols-2">
        <FinanceBars
          title="روند هزینه‌ها"
          entries={[...days].map(([day, value]) => ({
            key: day,
            label: persianDay(day),
            amount: value,
          }))}
          format={toman}
        />
        <FinanceBars
          title="ترکیب هزینه‌ها"
          entries={categories.map(([id, item]) => ({
            key: id,
            label: item.name,
            amount: item.value,
          }))}
          format={toman}
        />
      </div>
    </section>
  );
}

function summaryAmount(value: bigint) {
  return value > BigInt(0) && value < BigInt(10_000) ? toman(value) : millions(value);
}

function Reminders({ version, onSelect }: { version: number; onSelect: (id: string) => void }) {
  const [page, setPage] = useState(1);
  const resource = useFinanceResource<ExpenseReminders>(
    `${endpoint}/reminders?page=${page}`,
    version,
  );
  const today = periodRange('daily').to;
  return (
    <details className="space-y-2 rounded-xl border border-[var(--admin-color-border)] p-4">
      <summary className="cursor-pointer font-semibold">
        یادآور پرداخت‌ها {resource.value ? `(${number(resource.value.total)})` : ''}
      </summary>
      {resource.loading && <p role="status">در حال دریافت یادآورها…</p>}
      {resource.error && <p role="alert">{resource.error}</p>}
      {resource.value?.rows.length === 0 && (
        <p className="text-sm">یادآوری فعالی در این صفحه وجود ندارد.</p>
      )}
      <ul className="space-y-2 text-sm">
        {resource.value?.rows.map((item) => (
          <li
            key={item.id}
            className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--admin-color-border)] pb-2"
          >
            <span>
              {item.description} · {persianDay(item.reminderDay)}
              {item.reminderDay < today
                ? ' · گذشته از موعد'
                : item.reminderDay === today
                  ? ' · امروز'
                  : ''}
            </span>
            <Button variant="outline" size="sm" onClick={() => onSelect(item.id)}>
              مشاهده پرداخت مرجع
            </Button>
          </li>
        ))}
      </ul>
      {resource.value && <Pagination {...resource.value} page={page} onChange={setPage} />}
    </details>
  );
}

function Pagination({
  page,
  limit,
  total,
  onChange,
}: {
  page: number;
  limit: number;
  total: number;
  onChange: (page: number) => void;
}) {
  if (page === 1 && total <= limit) return null;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button variant="outline" size="sm" disabled={page === 1} onClick={() => onChange(page - 1)}>
        قبلی
      </Button>
      <span>صفحهٔ {number(page)}</span>
      <Button
        variant="outline"
        size="sm"
        disabled={page * limit >= total}
        onClick={() => onChange(page + 1)}
      >
        بعدی
      </Button>
    </div>
  );
}

function query(range: DateRange, category: string) {
  const params = new URLSearchParams(range);
  if (category) params.set('categoryId', category);
  return params;
}
