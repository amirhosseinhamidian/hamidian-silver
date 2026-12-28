'use client';

import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { AttachmentFilePicker } from '@/components/finance/attachment-file-picker';
import {
  financeDocumentSelection,
  receiptImageFormats,
} from '@/components/finance/attachment-types';
import {
  FinanceAccountPicker,
  requestFinanceAccount,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { toman } from '@/lib/finance/report-money';
import { periodRange } from '@/lib/finance/report-period';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { parseAdminWholeToman } from '@/lib/presentation/formatters';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { endpoint, type Refund, type RefundOrder } from '@/lib/refunds/refund-queue';

const definitive = (error: unknown) =>
  error instanceof FinanceRequestError && [400, 401, 403, 404, 409, 413].includes(error.status);

export function CancelRefundRequestForm({
  refundId,
  onSaved,
}: {
  refundId: string;
  onSaved: () => void;
}) {
  const id = useId();
  const busy = useRef(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    const reason = String(new FormData(event.currentTarget).get('reason') ?? '').trim();
    if (reason.length < 3) {
      setError('دلیل لغو را وارد کنید.');
      return;
    }
    busy.current = true;
    setPending(true);
    setError('');
    try {
      await requestFinanceResource(`/api/refunds/${refundId}/cancel`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      });
      onSaved();
    } catch (issue) {
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'درخواست تغییر کرده است یا پرداختی دارد. جزئیات بازپرداخت را بررسی کنید.'
          : 'لغو انجام نشد. مجوز و وضعیت درخواست را بررسی کنید.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <p>با لغو این درخواست، مبلغ تخصیص‌یافته برای بازپرداخت آزاد می‌شود.</p>
      <FormField id={id} label="دلیل لغو" required>
        {(control) => <Textarea {...control} name="reason" minLength={3} maxLength={1000} />}
      </FormField>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" variant="danger" disabled={pending}>
        {pending ? 'در حال لغو…' : 'لغو درخواست'}
      </Button>
    </form>
  );
}

export function RefundPayoutForm({
  row,
  canSelect,
  canManage,
  onSaved,
}: {
  row: Refund;
  canSelect: boolean;
  canManage: boolean;
  onSaved: (row: Refund) => void;
}) {
  const id = useId();
  const [accounts, setAccounts] = useState<FinancialAccount[]>([]);
  const [account, setAccount] = useState('');
  const [accountError, setAccountError] = useState('');
  const [receiptFiles, setReceiptFiles] = useState<File[]>([]);
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const operation = useRef<FormData | null>(null);

  useEffect(() => {
    if (!canSelect) return;
    const abort = new AbortController();
    void requestFinanceAccount<FinancialAccount[]>('', { signal: abort.signal }).then(
      (data) => {
        if (!abort.signal.aborted) setAccounts(data);
      },
      () => {
        if (!abort.signal.aborted) setAccountError('دریافت حساب‌های مالی انجام نشد.');
      },
    );
    return () => abort.abort();
  }, [canSelect]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (!operation.current) {
        const form = new FormData(event.currentTarget);
        const amount = parseAdminWholeToman(String(form.get('amountToman') ?? ''));
        const [receipt] = receiptFiles;
        if (
          !String(form.get('paidDay') ?? '') ||
          !amount ||
          amount > row.remainingToman ||
          !receipt ||
          !form.has('transferred')
        ) {
          throw new Error(
            'تاریخ، مبلغ تا سقف مانده، تصویر رسید معتبر و تأیید واریز را بررسی کنید.',
          );
        }
        form.set('amountToman', String(amount));
        form.set('id', crypto.randomUUID());
        form.set('receipt', receipt);
        if (account) form.set('accountId', account);
        form.delete('transferred');
        operation.current = form;
      }
      const result = await requestFinanceResource<Refund>(`${endpoint}/${row.id}/disbursements`, {
        method: 'POST',
        body: operation.current,
      });
      operation.current = null;
      setReceiptFiles([]);
      setRetry(false);
      onSaved(result);
    } catch (issue) {
      if (operation.current) {
        const rejected = definitive(issue);
        setRetry(!rejected);
        if (rejected) operation.current = null;
      }
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'مانده، تصویر رسید یا مرجع قبلاً ثبت شده‌اند یا رکورد تغییر کرده است. جزئیات را بررسی کنید.'
          : issue instanceof Error
            ? issue.message
            : 'ثبت بازپرداخت انجام نشد.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} aria-busy={pending} className="space-y-4">
      <dl className="grid gap-2 rounded-xl bg-[var(--admin-color-surface-muted)] p-3 text-sm sm:grid-cols-2">
        {[
          ['سفارش', row.orderNumber],
          ['مشتری', row.customer],
          ['کانال', orderChannelLabels[row.channel]],
          ['ماندهٔ قابل بازپرداخت', toman(String(row.remainingToman))],
          ['دلیل', row.reason ?? 'ثبت نشده'],
        ].map(([title, value]) => (
          <div key={title} className="min-w-0">
            <dt className="text-[var(--admin-color-muted)]">{title}</dt>
            <dd className="break-words font-bold">{value}</dd>
          </div>
        ))}
      </dl>
      <fieldset disabled={pending || retry} className="min-w-0 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id={`${id}-amount`} label="مبلغ واقعی (تومان)" required>
            {(control) => (
              <MoneyInput
                {...control}
                name="amountToman"
                wholeToman
                defaultValue={row.remainingToman}
              />
            )}
          </FormField>
          <DualCalendarPicker
            kind="date"
            name="paidDay"
            label="تاریخ واریز"
            required
            defaultValue={periodRange('daily').to}
          />
        </div>
        {canSelect && (
          <FinanceAccountPicker
            accounts={accounts.filter(({ isActive }) => isActive)}
            purpose="REFUND"
            value={account}
            onChange={setAccount}
            disabled={pending || retry}
            onAccountAdded={
              canManage ? (item) => setAccounts((previous) => [...previous, item]) : undefined
            }
          />
        )}
        {accountError && <p role="alert">{accountError}</p>}
        <FormField id={`${id}-ref`} label="شماره پیگیری (اختیاری)">
          {(control) => <Input {...control} name="reference" maxLength={120} dir="ltr" />}
        </FormField>
        <AttachmentFilePicker
          label="تصویر رسید بازپرداخت"
          formats={receiptImageFormats}
          maxBytes={financeDocumentSelection.maxBytes}
          maxFiles={1}
          files={receiptFiles}
          onFilesChange={setReceiptFiles}
          disabled={pending || retry}
          required
        />
        <FormField id={`${id}-note`} label="توضیحات (اختیاری)">
          {(control) => <Textarea {...control} name="note" maxLength={1000} />}
        </FormField>
        <Checkbox name="transferred" required label="وجه به مشتری واریز شده است." />
      </fieldset>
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
      <Button type="submit" disabled={pending}>
        {pending ? 'در حال ثبت…' : 'ثبت بازپرداخت'}
      </Button>
    </form>
  );
}

export function ManualRefundRequestForm({
  orderId,
  onSaved,
}: {
  orderId: string;
  onSaved: (row: Refund) => void;
}) {
  const id = useId();
  const [search, setSearch] = useState(orderId);
  const [term, setTerm] = useState(orderId);
  const [order, chooseOrder] = useState(orderId);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const busy = useRef(false);
  const op = useRef<{ id: string; orderId: string; amountToman: number; reason: string } | null>(
    null,
  );
  const results = useFinanceResource<RefundOrder[]>(
    term ? `${endpoint}/orders?${new URLSearchParams({ search: term })}` : null,
  );

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    setPending(true);
    setError('');
    try {
      if (!op.current) {
        const form = new FormData(event.currentTarget);
        const amount = parseAdminWholeToman(String(form.get('amount') ?? ''));
        const reason = String(form.get('reason') ?? '').trim();
        if (!results.value?.some((item) => item.id === order) || !amount || !reason) {
          throw new Error('یک سفارش معتبر، مبلغ پیشنهادی و دلیل انتخاب کنید.');
        }
        op.current = { id: crypto.randomUUID(), orderId: order, amountToman: amount, reason };
      }
      const row = await requestFinanceResource<Refund>(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(op.current),
      });
      onSaved(row);
    } catch (issue) {
      if (op.current) {
        const rejected = definitive(issue);
        setRetry(!rejected);
        if (rejected) op.current = null;
      }
      setError(issue instanceof Error ? issue.message : 'ثبت درخواست انجام نشد.');
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={pending || retry} className="min-w-0 space-y-3">
        <FormField id={`${id}-search`} label="شماره سفارش">
          {(control) => (
            <Input
              {...control}
              value={search}
              maxLength={80}
              onChange={(event) => setSearch(event.target.value)}
            />
          )}
        </FormField>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setTerm(search.trim());
            chooseOrder('');
          }}
        >
          یافتن سفارش
        </Button>
        {results.loading && <p role="status">در حال جست‌وجو…</p>}
        {results.error && <p role="alert">{results.error}</p>}
        {results.value?.length === 0 && <p>سفارش دارای دریافت معتبر پیدا نشد.</p>}
        <FormField id={`${id}-order`} label="سفارش" required>
          {(control) => (
            <Select
              {...control}
              value={order || 'choose-order'}
              onValueChange={(value) => {
                if (value && value !== 'choose-order') chooseOrder(value);
              }}
              disabled={pending || retry}
              options={[
                { value: 'choose-order', label: 'انتخاب سفارش', disabled: true },
                ...(results.value ?? []).map(({ id, orderNumber, channel }) => ({
                  value: id,
                  label: `${orderNumber} · ${orderChannelLabels[channel]}`,
                })),
              ]}
            />
          )}
        </FormField>
        <FormField id={`${id}-amount`} label="مبلغ پیشنهادی (تومان)" required>
          {(control) => <MoneyInput {...control} name="amount" wholeToman />}
        </FormField>
        <FormField id={`${id}-reason`} label="دلیل درخواست" required>
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </FormField>
      </fieldset>
      {retry && <p role="status">برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.</p>}
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'در حال ثبت…' : 'ثبت درخواست'}
      </Button>
    </form>
  );
}
