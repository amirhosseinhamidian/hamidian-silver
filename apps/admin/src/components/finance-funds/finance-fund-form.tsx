'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  requestFinanceAccount,
  type AccountOption,
} from '@/components/finance-accounts/finance-account-picker';
import { marketRateLabels } from '@/components/market-rates/market-rates';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { toAsciiDigits } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
type Asset = Schemas['FundAsset'];
type Allocation = Schemas['FundAllocationMode'];
export const fundsEndpoint = '/api/finance/funds';
export const fundAssetLabels: Record<Asset, string> = { TOMAN: 'تومان', ...marketRateLabels };
export const fundAllocationLabels: Record<Allocation, string> = {
  MANUAL: 'بدون تخصیص دوره‌ای',
  FIXED: 'مبلغ ثابت',
  PERCENT: 'درصد از سود پس از مالیات',
};

const assetChoices = [
  { value: 'none', label: 'بدون هدف عددی' },
  ...Object.entries(fundAssetLabels).map(([value, label]) => ({
    value,
    label: value.startsWith('COIN_')
      ? label + ' (عدد)'
      : /^(GOLD|SILVER)/.test(value)
        ? label + ' (گرم)'
        : label,
  })),
];
const allocationChoices = Object.entries(fundAllocationLabels).map(([value, label]) => ({
  value,
  label,
}));

export function FinanceFundForm({
  onCreated,
  canSelectAccount,
}: {
  onCreated: () => void;
  canSelectAccount: boolean;
}) {
  const [asset, setAsset] = useState<Asset | 'none'>('none');
  const [mode, setMode] = useState<Allocation>('MANUAL');
  const [date, setDate] = useState('');
  const [accounts, setAccounts] = useState<AccountOption[]>([]);
  const [accountError, setAccountError] = useState('');
  const [saving, setSaving] = useState(false);
  const pending = useRef(false);
  const [error, setError] = useState('');
  const previous = useRef<{ key: string; id: string } | undefined>(undefined);

  useEffect(() => {
    if (!canSelectAccount) return;
    const controller = new AbortController();
    void requestFinanceAccount<AccountOption[]>('/options', { signal: controller.signal })
      .then(setAccounts)
      .catch(() => {
        if (!controller.signal.aborted) setAccountError('دریافت حساب‌های فعال ممکن نشد.');
      });
    return () => controller.abort();
  }, [canSelectAccount]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending.current) return;
    const fields = new FormData(event.currentTarget);
    const value = (name: string) => String(fields.get(name) ?? '').trim();
    const name = value('name');
    const goal = parseFundDecimal(value('goalQuantity'));
    const allocation = parseFundDecimal(value('allocationValue'));
    if (!name) return setError('نام صندوق را وارد کنید.');
    if ((asset !== 'none' && !goal) || (mode !== 'MANUAL' && !allocation)) {
      return setError('برای هدف یا روش تخصیص انتخاب‌شده، مقدار مثبت وارد کنید.');
    }
    const fieldsToSend = {
      name,
      description: value('description') || undefined,
      ...(asset !== 'none' && {
        goalAsset: asset,
        goalQuantity: goal,
        goalDate: date || undefined,
      }),
      allocationMode: mode,
      ...(mode !== 'MANUAL' && { allocationValue: allocation }),
      accountId:
        value('accountId') && value('accountId') !== 'none' ? value('accountId') : undefined,
      location: value('location') || undefined,
    };
    const key = JSON.stringify(fieldsToSend);
    if (previous.current?.key !== key) previous.current = { key, id: crypto.randomUUID() };
    pending.current = true;
    setSaving(true);
    setError('');
    try {
      await requestFinanceResource(fundsEndpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: previous.current.id, ...fieldsToSend }),
      });
      onCreated();
    } catch (failure) {
      if (failure instanceof FinanceRequestError && failure.status === 409)
        previous.current = undefined;
      setError(
        failure instanceof FinanceRequestError && failure.status === 400
          ? 'واحد هدف، دقت مقدار، تاریخ یا روش تخصیص را بررسی کنید.'
          : failure instanceof Error
            ? failure.message
            : 'ثبت صندوق انجام نشد.',
      );
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <fieldset disabled={saving} className="space-y-4">
        <FormField id="fund-name" label="نام صندوق" required>
          {(control) => <Input {...control} name="name" maxLength={120} required />}
        </FormField>
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="fund-asset" label="واحد هدف">
            {(control) => (
              <Select
                {...control}
                options={assetChoices}
                value={asset}
                disabled={saving}
                onValueChange={(value) => setAsset(value as Asset | 'none')}
              />
            )}
          </FormField>
          {asset !== 'none' && (
            <FormField id="fund-target" label="مقدار هدف" required>
              {(control) =>
                asset === 'TOMAN' ? (
                  <MoneyInput {...control} key={asset} name="goalQuantity" wholeToman required />
                ) : (
                  <Input
                    {...control}
                    key={asset}
                    name="goalQuantity"
                    inputMode="decimal"
                    maxLength={22}
                    required
                  />
                )
              }
            </FormField>
          )}
        </div>
        {asset !== 'none' && (
          <DualCalendarPicker
            label="تاریخ هدف (اختیاری)"
            kind="date"
            value={date}
            onChange={setDate}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField id="fund-allocation-mode" label="روش تخصیص ماهانه">
            {(control) => (
              <Select
                {...control}
                options={allocationChoices}
                value={mode}
                disabled={saving}
                onValueChange={(value) => setMode(value as Allocation)}
              />
            )}
          </FormField>
          {mode !== 'MANUAL' && (
            <FormField
              id="fund-allocation-value"
              label={mode === 'FIXED' ? 'مبلغ ماهانه به تومان' : 'درصد از سود پس از مالیات'}
              required
            >
              {(control) =>
                mode === 'FIXED' ? (
                  <MoneyInput {...control} key={mode} name="allocationValue" wholeToman required />
                ) : (
                  <Input
                    {...control}
                    key={mode}
                    name="allocationValue"
                    inputMode="decimal"
                    maxLength={6}
                    required
                  />
                )
              }
            </FormField>
          )}
        </div>
        {mode !== 'MANUAL' && (
          <p className="text-xs text-[var(--admin-color-muted)]">
            این قاعده برای پیشنهاد دوره‌ای ذخیره می‌شود.
          </p>
        )}
        <div className="grid gap-3 sm:grid-cols-2">
          {canSelectAccount && (
            <FormField id="fund-account" label="حساب نگهداری (اختیاری)" error={accountError}>
              {(control) => (
                <Select
                  {...control}
                  name="accountId"
                  defaultValue="none"
                  disabled={saving}
                  options={[
                    { value: 'none', label: 'بدون حساب' },
                    ...accounts.map(({ id, label }) => ({ value: id, label })),
                  ]}
                />
              )}
            </FormField>
          )}
          <FormField id="fund-location" label="محل نگهداری (اختیاری)">
            {(control) => <Input {...control} name="location" maxLength={150} />}
          </FormField>
        </div>
        <FormField id="fund-description" label="توضیحات (اختیاری)">
          {(control) => <Textarea {...control} name="description" maxLength={500} rows={2} />}
        </FormField>
      </fieldset>
      {error && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {error}
        </p>
      )}
      <Button disabled={saving} type="submit">
        {saving ? 'در حال ثبت…' : 'ثبت صندوق'}
      </Button>
    </form>
  );
}

export function parseFundDecimal(value: string) {
  const local = toAsciiDigits(value).replaceAll('٫', '.');
  if (!/^\d+(?:\.\d+)?$|^\d{1,3}(?:[٬,]\d{3})+(?:\.\d+)?$/.test(local)) return null;
  const amount = local.replaceAll('٬', '').replaceAll(',', '');
  return /^(?:0|[1-9]\d{0,14})(?:\.\d{1,6})?$/.test(amount) && /[1-9]/.test(amount) ? amount : null;
}
