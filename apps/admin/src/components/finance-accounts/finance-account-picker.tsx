'use client';

import type { components } from '@hamidian/contracts';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';

export type AccountOption = components['schemas']['FinanceAccountOptionDto'];
export type FinancialAccount = components['schemas']['FinanceAccountResponseDto'];
type AccountKind = AccountOption['kind'];
type Purpose = AccountOption['defaults'][number];
const noAccount = 'no-account';

export const accountKindLabels: Record<AccountKind, string> = {
  BANK: 'بانکی',
  CASH: 'صندوق نقدی',
  GATEWAY: 'واسط درگاه',
};

export async function requestFinanceAccount<T>(path = '', init?: RequestInit): Promise<T> {
  const response = await fetch(`/api/finance/accounts${path}`, {
    ...init,
    headers: init?.body ? { 'Content-Type': 'application/json' } : undefined,
    cache: 'no-store',
  });
  if (!response.ok) {
    if (response.status === 409) throw new Error('حساب تکراری است یا برای این عملیات فعال نیست.');
    if (response.status === 400) throw new Error('اطلاعات حساب را بررسی کنید.');
    if (response.status === 403) throw new Error('دسترسی لازم را ندارید.');
    throw new Error('ارتباط با بخش حساب‌های مالی برقرار نشد.');
  }
  return response.json() as Promise<T>;
}

export function FinanceAccountPicker({
  accounts,
  purpose,
  value,
  onChange,
  disabled,
  required = false,
  fieldError,
  onAccountAdded,
}: {
  accounts: readonly AccountOption[];
  purpose?: Purpose;
  value: string;
  onChange: (id: string) => void;
  disabled?: boolean;
  required?: boolean;
  fieldError?: string;
  onAccountAdded?: (account: FinancialAccount) => void;
}) {
  const id = useId();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-2">
      <FormField
        id={id}
        label={required ? 'حساب مقصد' : 'حساب'}
        error={fieldError}
        required={required}
      >
        {(control) => (
          <Select
            {...control}
            value={value || (required ? '' : noAccount)}
            placeholder="انتخاب حساب"
            required={required}
            disabled={disabled}
            onValueChange={(id) => {
              if (id) onChange(id === noAccount ? '' : id);
            }}
            options={[
              ...(required ? [] : [{ value: noAccount, label: 'بدون حساب' }]),
              ...accounts
                .filter((account) => purpose !== 'SOCIAL_RECEIPT' || account.kind === 'BANK')
                .map((account) => ({
                  value: account.id,
                  label:
                    purpose && account.defaults.includes(purpose)
                      ? `${account.label} (پیش‌فرض)`
                      : account.label,
                })),
            ]}
          />
        )}
      </FormField>
      {onAccountAdded && (
        <Dialog open={adding} onOpenChange={setAdding}>
          <DialogTrigger asChild>
            <Button type="button" variant="outline" disabled={disabled}>
              افزودن حساب
            </Button>
          </DialogTrigger>
          <DialogContent title="افزودن حساب مالی">
            <FinanceAccountQuickAdd
              bankOnly={purpose === 'SOCIAL_RECEIPT'}
              onCreated={(account) => {
                onAccountAdded(account);
                onChange(account.id);
                setAdding(false);
              }}
            />
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

export function FinanceAccountQuickAdd({
  onCreated,
  bankOnly = false,
}: {
  onCreated: (account: FinancialAccount) => void;
  bankOnly?: boolean;
}) {
  const id = useId();
  const [kind, setKind] = useState<AccountKind>('BANK');
  const [pending, setPending] = useState(false);
  const submitting = useRef(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    event.stopPropagation();
    if (submitting.current) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(
      [...new FormData(form)].filter(([, value]) => String(value).trim()),
    );
    submitting.current = true;
    setPending(true);
    setError('');
    try {
      const account = await requestFinanceAccount<FinancialAccount>('', {
        method: 'POST',
        body: JSON.stringify({ ...fields, kind }),
      });
      form.reset();
      onCreated(account);
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'ثبت حساب انجام نشد.');
    } finally {
      submitting.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      {!bankOnly && (
        <FormField id={`${id}-kind`} label="نوع حساب">
          {(control) => (
            <Select
              {...control}
              value={kind}
              disabled={pending}
              onValueChange={(value) => setKind(value as AccountKind)}
              options={Object.entries(accountKindLabels).map(([value, label]) => ({
                value,
                label,
              }))}
            />
          )}
        </FormField>
      )}
      <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
        <FormField id={`${id}-label`} label="عنوان نمایشی">
          {(control) => (
            <Input {...control} name="label" maxLength={150} required={kind === 'CASH'} />
          )}
        </FormField>
        {kind === 'BANK' && (
          <>
            <FormField id={`${id}-bank`} label="نام بانک">
              {(control) => (
                <Input {...control} name="bankName" required minLength={2} maxLength={100} />
              )}
            </FormField>
            <FormField id={`${id}-holder`} label="نام صاحب حساب">
              {(control) => (
                <Input {...control} name="holderName" required minLength={2} maxLength={150} />
              )}
            </FormField>
            <FormField id={`${id}-card`} label="شماره کارت">
              {(control) => (
                <Input
                  {...control}
                  name="cardNumber"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={32}
                />
              )}
            </FormField>
            <FormField id={`${id}-account`} label="شماره حساب">
              {(control) => (
                <Input
                  {...control}
                  name="accountNumber"
                  inputMode="numeric"
                  dir="ltr"
                  maxLength={50}
                />
              )}
            </FormField>
            <FormField id={`${id}-iban`} label="شبا (اختیاری)">
              {(control) => <Input {...control} name="ibanNumber" dir="ltr" maxLength={40} />}
            </FormField>
            <p className="text-sm text-[var(--admin-color-muted)] sm:col-span-2">
              دست‌کم شماره کارت یا شماره حساب را وارد کنید.
            </p>
          </>
        )}
        {kind === 'GATEWAY' && (
          <FormField id={`${id}-gateway`} label="درگاه">
            {(control) => (
              <Select
                {...control}
                name="gatewayCode"
                required
                disabled={pending}
                options={[
                  { value: 'irandargah', label: 'ایران‌درگاه' },
                  { value: 'mellat', label: 'بانک ملت' },
                  { value: 'zibal', label: 'زیبال' },
                  { value: 'zarinpal', label: 'زرین‌پال' },
                ]}
              />
            )}
          </FormField>
        )}
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? 'در حال ثبت…' : 'ثبت حساب'}
      </Button>
    </form>
  );
}
