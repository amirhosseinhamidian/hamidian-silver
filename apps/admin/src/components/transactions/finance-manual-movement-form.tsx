'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import type { FinancialAccount } from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { periodRange } from '@/lib/finance/report-period';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { parseAdminWholeToman } from '@/lib/presentation/formatters';
import { flowEndpoint, manualKinds, type Manual } from '@/lib/transactions/finance-cash-flow';

export function FinanceManualMovementForm({
  mode,
  movement,
  accounts,
  canApprove,
  onSaved,
}: {
  mode: 'create' | 'correct' | 'void';
  movement?: Manual;
  accounts: readonly FinancialAccount[];
  canApprove: boolean;
  onSaved: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState<Manual['kind']>(movement?.kind ?? 'TRANSFER');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);
  const [retry, setRetry] = useState(false);
  const [error, setError] = useState('');
  const running = useRef(false);
  const op = useRef<{ id: string; values: object } | null>(null);
  const voiding = mode === 'void';
  const creating = mode === 'create';
  const locked = busy || retry;
  const source = kind !== 'NON_OPERATING_RECEIPT';
  const destination = kind !== 'OWNER_WITHDRAWAL';
  const options = [
    { value: '', label: 'انتخاب حساب', disabled: true },
    ...accounts
      .filter((item) => item.isActive && item.kind !== 'GATEWAY')
      .map((item) => ({ value: item.id, label: item.label })),
  ];

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError('');
    try {
      if (!op.current) {
        const form = new FormData(event.currentTarget);
        const reason = String(form.get('reason') ?? '').trim();
        const amount = parseAdminWholeToman(String(form.get('amount') ?? ''));
        const paidDay = String(form.get('paidDay') ?? '');
        if (
          !reason ||
          (!voiding && (!paidDay || amount === null || !/^[1-9]\d{0,14}$/.test(String(amount))))
        ) {
          throw new Error('مبلغ صحیح، تاریخ و دلیل لازم را وارد کنید.');
        }
        if (
          creating &&
          ((source && !from) || (destination && !to) || (source && destination && from === to))
        ) {
          throw new Error('حساب‌های مبدأ و مقصد را متناسب با گردش انتخاب کنید.');
        }
        const values = {
          reason,
          ...(!voiding && {
            paidDay,
            amountToman: String(amount),
            similarityReason: String(form.get('similarityReason') ?? '').trim() || undefined,
          }),
          ...(creating
            ? {
                kind,
                fromAccountId: source ? from : undefined,
                toAccountId: destination ? to : undefined,
                reference: String(form.get('reference') ?? '').trim() || undefined,
              }
            : { version: movement?.version }),
        };
        op.current = { id: crypto.randomUUID(), values };
      }
      await requestFinanceResource(
        creating
          ? `${flowEndpoint}/manual`
          : `${flowEndpoint}/manual/${movement?.id}${voiding ? '/void' : ''}`,
        {
          method: mode === 'correct' ? 'PATCH' : 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: op.current.id, ...op.current.values }),
        },
      );
      onSaved();
    } catch (issue) {
      if (op.current) {
        const rejected =
          issue instanceof FinanceRequestError && [400, 401, 403, 404, 409].includes(issue.status);
        setRetry(!rejected);
        if (rejected) op.current = null;
      }
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'درخواست با سوابق سازگار نیست. مرجع قطعی، مرز حسابداری و گردش‌های مشابه را بررسی کنید. برای ادامهٔ گردش مشابه، کاربر مجاز باید دلیل ثبت کند.'
          : issue instanceof Error
            ? issue.message
            : 'ثبت گردش انجام نشد.',
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit} aria-busy={busy}>
      <fieldset disabled={locked} className="min-w-0 space-y-3">
        {creating && (
          <>
            <FormField id={`${id}-kind`} label="نوع گردش">
              {(control) => (
                <Select
                  {...control}
                  value={kind}
                  disabled={locked}
                  onValueChange={(value) => setKind(value as Manual['kind'])}
                  options={Object.entries(manualKinds).map(([value, label]) => ({ value, label }))}
                />
              )}
            </FormField>
            <div className="grid gap-3 sm:grid-cols-2">
              {source && (
                <FormField id={`${id}-from`} label="حساب مبدأ" required>
                  {(control) => (
                    <Select
                      {...control}
                      value={from}
                      onValueChange={setFrom}
                      options={options}
                      disabled={locked}
                    />
                  )}
                </FormField>
              )}
              {destination && (
                <FormField id={`${id}-to`} label="حساب مقصد" required>
                  {(control) => (
                    <Select
                      {...control}
                      value={to}
                      onValueChange={setTo}
                      options={options}
                      disabled={locked}
                    />
                  )}
                </FormField>
              )}
            </div>
            <FormField
              id={`${id}-ref`}
              label={source ? 'مرجع حساب مبدأ (اختیاری)' : 'مرجع حساب مقصد (اختیاری)'}
            >
              {(control) => <Input {...control} name="reference" maxLength={120} dir="ltr" />}
            </FormField>
          </>
        )}
        {!voiding && (
          <>
            <DualCalendarPicker
              kind="date"
              name="paidDay"
              label="تاریخ گردش"
              required
              defaultValue={movement?.paidDay ?? periodRange('daily').to}
            />
            <FormField id={`${id}-amount`} label="مبلغ (تومان)" required>
              {(control) => (
                <MoneyInput
                  {...control}
                  name="amount"
                  wholeToman
                  defaultValue={movement?.amountToman ?? ''}
                />
              )}
            </FormField>
          </>
        )}
        <FormField
          id={`${id}-reason`}
          label={voiding ? 'دلیل ابطال' : mode === 'correct' ? 'دلیل اصلاح' : 'علت گردش'}
          required
        >
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </FormField>
        {!voiding && canApprove && (
          <details className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3">
            <summary className="cursor-pointer text-sm">تأیید گردش مشابه</summary>
            <FormField id={`${id}-similarity`} label="دلیل ادامه پس از بررسی گردش مشابه">
              {(control) => <Textarea {...control} name="similarityReason" maxLength={500} />}
            </FormField>
          </details>
        )}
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
      <Button type="submit" disabled={busy} variant={voiding ? 'danger' : 'primary'}>
        {busy
          ? 'در حال ثبت…'
          : voiding
            ? 'تأیید ابطال'
            : mode === 'correct'
              ? 'ثبت اصلاح'
              : 'ثبت گردش'}
      </Button>
    </form>
  );
}
