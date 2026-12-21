'use client';

import { useRef, useState, type FormEvent } from 'react';
import {
  FinanceAccountPicker,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { endpoint, purposeLabels, type Expense } from '@/lib/plating-expenses/model';
import { parseAdminWholeToman, toAsciiDigits } from '@/lib/presentation/formatters';
import { periodRange } from '@/lib/finance/report-period';

export function ExpenseFiles({ disabled }: { disabled: boolean }) {
  return (
    <FormField id="expense-receipt" label="رسید پرداخت (اختیاری)">
      {(control) => (
        <Input
          {...control}
          name="receipt"
          type="file"
          multiple
          disabled={disabled}
          accept="application/pdf,image/png,image/jpeg,image/webp"
        />
      )}
    </FormField>
  );
}

export function receiptFiles(data: FormData) {
  const files = data
    .getAll('receipt')
    .filter((item): item is File => item instanceof File && item.size > 0);
  if (files.length > 5 || files.some((item) => item.size > 5 * 1024 * 1024)) {
    throw new Error('حداکثر پنج فایل در هر بار و پنج مگابایت برای هر فایل مجاز است.');
  }
  return files;
}

export async function uploadReceipts(id: string, files: readonly File[]) {
  if (!files.length) return;
  const upload = new FormData();
  for (const file of files) upload.append('files', file);
  await requestFinanceResource(`${endpoint}/${id}/documents`, { method: 'POST', body: upload });
}

export function PlatingExpenseForm({
  mode,
  expense,
  accounts,
  canSelect,
  canAttach,
  onAccountAdded,
  onSave,
}: {
  mode: 'create' | 'correct' | 'void';
  expense?: Expense;
  accounts: FinancialAccount[];
  canSelect: boolean;
  canAttach: boolean;
  onAccountAdded?: (item: FinancialAccount) => void;
  onSave: (id: string) => void;
}) {
  const [account, setAccount] = useState(expense?.accountId ?? '');
  const [purpose, setPurpose] = useState<Expense['purpose']>(expense?.purpose ?? 'SUPPLY');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [saved, setSaved] = useState('');
  const [error, setError] = useState('');
  const request = useRef<{ id: string; values: object } | null>(null);
  const busy = useRef(false);
  const voiding = mode === 'void';
  const creating = mode === 'create';
  const frozen = pending || retry || !!saved;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    const data = new FormData(event.currentTarget);
    let record = saved;
    try {
      const files = receiptFiles(data);
      if (!record) {
        if (!request.current) {
          const reason = String(data.get('reason') ?? '').trim();
          if (!creating && !reason) throw new Error('دلیل را وارد کنید.');
          const fields = voiding ? {} : expenseFields(data, account, purpose);
          request.current = {
            id: crypto.randomUUID(),
            values: {
              ...fields,
              ...(!creating && { version: expense?.version, reason }),
            },
          };
        }

        const path = creating ? endpoint : `${endpoint}/${expense?.id}${voiding ? '/void' : ''}`;
        const row = await requestFinanceResource<Expense>(path, {
          method: mode === 'correct' ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ ...request.current.values, id: request.current.id }),
        });
        record = row.id;
        setSaved(record);
        setRetry(false);
      }
      await uploadReceipts(record, files);
      onSave(record);
    } catch (issue) {
      if (!record && request.current) {
        const rejected =
          issue instanceof FinanceRequestError &&
          [400, 401, 403, 404, 409, 413].includes(issue.status);
        if (rejected) request.current = null;
        setRetry(!rejected);
      }
      setError(
        `${record ? 'هزینه ثبت شد. می‌توانید بارگذاری رسید را تکرار کنید. ' : ''}${issue instanceof Error ? issue.message : 'ثبت انجام نشد.'}`,
      );
    } finally {
      setPending(false);
      busy.current = false;
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3" aria-busy={pending}>
      <fieldset disabled={frozen} className="min-w-0 space-y-3">
        {!voiding && (
          <>
            <div className="grid gap-3 sm:grid-cols-2">
              <DualCalendarPicker
                kind="date"
                name="paidDay"
                label="تاریخ پرداخت"
                required
                defaultValue={expense?.paidDay ?? periodRange('daily').to}
              />
              <FormField id="expense-products" label="تعداد محصولات (اختیاری)">
                {(control) => (
                  <Input
                    {...control}
                    inputMode="numeric"
                    name="productCount"
                    maxLength={10}
                    defaultValue={expense?.productCount ?? ''}
                  />
                )}
              </FormField>
            </div>
            <FormField id="expense-amount" label="مبلغ هزینه (تومان)" required>
              {(control) => (
                <MoneyInput
                  {...control}
                  name="amountToman"
                  wholeToman
                  defaultValue={expense?.amountToman ?? ''}
                />
              )}
            </FormField>
            {canSelect && (
              <FinanceAccountPicker
                accounts={accounts}
                purpose="PAYOUT"
                value={account}
                onChange={setAccount}
                onAccountAdded={onAccountAdded}
                disabled={frozen}
              />
            )}
            <FormField id="expense-note" label="توضیحات (اختیاری)">
              {(control) => (
                <Textarea
                  {...control}
                  name="note"
                  maxLength={500}
                  defaultValue={expense?.note ?? ''}
                />
              )}
            </FormField>
            <details
              className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
              open={expense?.serviceDay || expense?.purpose === 'OPERATING' ? true : undefined}
            >
              <summary className="cursor-pointer text-sm font-semibold">
                تاریخ انجام و ماهیت هزینه
              </summary>
              <DualCalendarPicker
                kind="date"
                name="serviceDay"
                label="تاریخ انجام در صورت اختلاف"
                defaultValue={expense?.serviceDay ?? ''}
              />
              <Select
                aria-label="ماهیت هزینه"
                value={purpose}
                disabled={frozen}
                onValueChange={(value) => setPurpose(value as Expense['purpose'])}
                options={Object.entries(purposeLabels).map(([value, label]) => ({ value, label }))}
              />
            </details>
          </>
        )}
        {!creating && (
          <FormField id="expense-reason" label={voiding ? 'دلیل ابطال' : 'دلیل اصلاح'} required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </FormField>
        )}
      </fieldset>
      {canAttach && !voiding && <ExpenseFiles disabled={pending} />}
      {retry && (
        <p role="status" className="text-sm">
          برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.
        </p>
      )}
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {saved && (
          <Button type="button" variant="outline" onClick={() => onSave(saved)}>
            پایان ثبت
          </Button>
        )}
        <Button type="submit" variant={voiding ? 'danger' : 'primary'} disabled={pending}>
          {pending
            ? 'در حال ثبت…'
            : saved
              ? 'تکمیل پیوست'
              : voiding
                ? 'تأیید ابطال'
                : creating
                  ? 'ثبت هزینه'
                  : 'ثبت اصلاح'}
        </Button>
      </div>
    </form>
  );
}

function expenseFields(data: FormData, account: string, purpose: Expense['purpose']) {
  const paidDay = String(data.get('paidDay') ?? '');
  const amount = parseAdminWholeToman(String(data.get('amountToman') ?? ''));
  const count = toAsciiDigits(String(data.get('productCount') ?? '').trim());
  if (!paidDay || amount === null || !/^[1-9]\d{0,14}$/.test(String(amount))) {
    throw new Error('تاریخ پرداخت و مبلغ صحیح مثبت به تومان لازم است.');
  }
  if (count && (!/^\d{1,10}$/.test(count) || Number(count) > 2147483647)) {
    throw new Error('تعداد محصولات باید عدد صحیح نامنفی باشد.');
  }
  return {
    paidDay,
    amountToman: String(amount),
    productCount: count ? Number(count) : null,
    accountId: account || null,
    purpose,
    serviceDay: String(data.get('serviceDay') ?? '') || null,
    note: String(data.get('note') ?? '').trim() || null,
  };
}
