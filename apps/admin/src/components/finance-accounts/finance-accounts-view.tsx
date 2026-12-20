'use client';

import { useEffect, useRef, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import {
  accountKindLabels,
  FinanceAccountPicker,
  FinanceAccountQuickAdd,
  requestFinanceAccount,
  type FinancialAccount,
  type AccountOption,
} from './finance-account-picker';

const purposes = [
  { code: 'SOCIAL_RECEIPT', label: 'دریافت سفارش سوشال' },
  { code: 'PAYOUT', label: 'پرداخت هزینه و واریزی' },
  { code: 'REFUND', label: 'بازپرداخت مشتری' },
] as const satisfies readonly { code: AccountOption['defaults'][number]; label: string }[];

export function FinanceAccountsView({ canManage }: { canManage: boolean }) {
  const [accounts, setAccounts] = useState<FinancialAccount[] | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [adding, setAdding] = useState(false);
  const [pending, setPending] = useState(false);
  const saving = useRef(false);

  async function load() {
    setError('');
    try {
      setAccounts(await requestFinanceAccount<FinancialAccount[]>());
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'فهرست حساب‌ها بارگیری نشد.');
    }
  }
  useEffect(() => {
    const abort = new AbortController();
    void requestFinanceAccount<FinancialAccount[]>('', { signal: abort.signal }).then(
      (data) => {
        if (!abort.signal.aborted) setAccounts(data);
      },
      () => {
        if (!abort.signal.aborted) setError('فهرست حساب‌ها بارگیری نشد.');
      },
    );
    return () => abort.abort();
  }, []);

  async function save(path: string, method: 'PATCH' | 'PUT', data: object) {
    if (saving.current) return;
    saving.current = true;
    setPending(true);
    setError('');
    setNotice('');
    try {
      await requestFinanceAccount(path, { method, body: JSON.stringify(data) });
      await load();
      setNotice('تغییر ثبت شد.');
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ذخیرهٔ تغییر انجام نشد.');
    } finally {
      saving.current = false;
      setPending(false);
    }
  }

  return (
    <div className="space-y-6 pt-6">
      {error && (
        <div className="flex flex-wrap items-center gap-3">
          <p role="alert" className="text-sm">
            {error}
          </p>
          <Button type="button" variant="outline" onClick={() => void load()}>
            دوباره تلاش کنید
          </Button>
        </div>
      )}
      {notice && (
        <p role="status" className="text-sm">
          {notice}
        </p>
      )}
      {canManage && (
        <section className="space-y-4">
          <Button type="button" aria-expanded={adding} onClick={() => setAdding(!adding)}>
            {adding ? 'بستن فرم حساب' : 'افزودن حساب'}
          </Button>
          {adding && (
            <FinanceAccountQuickAdd
              onCreated={() => {
                setAdding(false);
                setNotice('حساب ثبت شد.');
                void load();
              }}
            />
          )}
        </section>
      )}
      {accounts === null && !error && <p role="status">در حال بارگیری حساب‌ها…</p>}
      {accounts?.length === 0 && <p>حساب مالی ثبت نشده است.</p>}
      {accounts && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {purposes.map(({ code, label }) => {
              const selected = accounts.find((account) => account.defaults.includes(code));
              return (
                <section
                  key={code}
                  aria-label={label}
                  className="space-y-2 rounded-xl border border-[var(--admin-color-border)] p-4"
                >
                  <h2 className="font-bold">{label}</h2>
                  {canManage ? (
                    <FinanceAccountPicker
                      purpose={code}
                      value={selected?.id ?? ''}
                      disabled={pending}
                      accounts={accounts.filter((account) => account.isActive)}
                      onChange={(accountId) =>
                        void save(`/defaults/${code}`, 'PUT', { accountId: accountId || null })
                      }
                    />
                  ) : (
                    <p>{selected?.label ?? 'پیش‌فرض تعیین نشده'}</p>
                  )}
                </section>
              );
            })}
          </div>
          <ul className="grid gap-3 md:grid-cols-2">
            {accounts.map((account) => (
              <li
                key={account.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-xl border border-[var(--admin-color-border)] p-4"
              >
                <div className="min-w-0 space-y-2">
                  <h2 className="break-words font-bold">{account.label}</h2>
                  <p className="text-sm">
                    {accountKindLabels[account.kind]}
                    {account.accountLastFour && (
                      <>
                        {' '}
                        · حساب <bdi>{account.accountLastFour}</bdi>
                      </>
                    )}
                    {account.cardLastFour && (
                      <>
                        {' '}
                        · کارت <bdi>{account.cardLastFour}</bdi>
                      </>
                    )}
                  </p>
                  <Badge tone={account.isActive ? 'success' : 'neutral'}>
                    {account.isArchived ? 'بایگانی‌شده' : account.isActive ? 'فعال' : 'غیرفعال'}
                  </Badge>
                  <p className="text-sm text-[var(--admin-color-muted)]">
                    {account.balanceComplete
                      ? `${account.balanceToman} تومان`
                      : 'ماندهٔ قطعی در دسترس نیست.'}
                  </p>
                </div>
                {canManage && !account.isArchived && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={pending}
                    aria-label={`${account.isActive ? 'غیرفعال کردن' : 'فعال کردن'} ${account.label}`}
                    onClick={() =>
                      void save(`/${account.id}`, 'PATCH', { isActive: !account.isActive })
                    }
                  >
                    {account.isActive ? 'غیرفعال کردن' : 'فعال کردن'}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
