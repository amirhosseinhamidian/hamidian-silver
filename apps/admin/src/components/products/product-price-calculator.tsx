'use client';

import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { calculateProductPrice } from '@/lib/catalog/product-price-calculator';
import { formatAdminToman, toPersianDigits } from '@/lib/presentation/formatters';

type WeightSource = Readonly<{ id: string; label: string; weight: string }>;

export function ProductPriceCalculator({
  sources,
  disabled,
  onApply,
}: Readonly<{
  sources: readonly WeightSource[];
  disabled: boolean;
  onApply: (amount: number) => void;
}>) {
  const id = useId();
  const [sourceId, setSourceId] = useState('');
  const [enteredWeight, setEnteredWeight] = useState<string>();
  const [rate, setRate] = useState('');
  const [applied, setApplied] = useState<number>();
  const multiple = sources.length > 1;
  const source = multiple ? sources.find((item) => item.id === sourceId) : sources[0];
  const manual = multiple && sourceId === 'manual';
  const canCalculate = !multiple || manual || Boolean(source);
  const weight =
    manual || !multiple
      ? (enteredWeight ?? (!multiple ? (source?.weight ?? '') : ''))
      : (source?.weight ?? '');
  const result = calculateProductPrice(weight, rate);
  const amount = canCalculate ? result.amount : undefined;

  return (
    <details className="mt-4 space-y-3 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
      <summary className="cursor-pointer text-sm font-bold">ماشین‌حساب قیمت</summary>
      {multiple ? (
        <FormField id={`${id}-source`} label="مبنای وزن">
          {(props) => (
            <Select
              {...props}
              value={manual || source ? sourceId : ''}
              placeholder="انتخاب تنوع یا وزن دستی"
              disabled={disabled}
              options={[
                ...sources.map((item) => ({ value: item.id, label: item.label })),
                { value: 'manual', label: 'وزن دستی' },
              ]}
              onValueChange={(value) => {
                setSourceId(value);
                setEnteredWeight(undefined);
              }}
            />
          )}
        </FormField>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField
          id={`${id}-weight`}
          label="وزن مبنای قیمت به گرم"
          hint="حداکثر سه رقم اعشار"
          error={canCalculate ? result.errors.weight : undefined}
        >
          {(props) => (
            <Input
              {...props}
              value={toPersianDigits(weight)}
              inputMode="decimal"
              disabled={disabled || (multiple && !manual)}
              onChange={(event) => setEnteredWeight(event.currentTarget.value)}
            />
          )}
        </FormField>
        <FormField id={`${id}-rate`} label="نرخ دستی هر گرم به تومان" error={result.errors.rate}>
          {(props) => (
            <MoneyInput
              {...props}
              wholeToman
              value={rate}
              disabled={disabled}
              onChange={(event) => setRate(event.currentTarget.value)}
            />
          )}
        </FormField>
      </div>
      {multiple && !canCalculate ? (
        <p className="text-sm text-[var(--admin-color-muted)]">
          برای محاسبه، تنوع یا وزن دستی را صریحاً انتخاب کنید.
        </p>
      ) : null}
      {multiple && source && !weight ? (
        <p className="text-sm text-[var(--admin-color-muted)]">
          برای این تنوع وزنی ثبت نشده است. می‌توانید وزن دستی را انتخاب کنید.
        </p>
      ) : null}
      {canCalculate && result.overflow ? <Alert tone="danger">{result.overflow}</Alert> : null}
      <output
        aria-live="polite"
        className="block text-sm font-bold"
        htmlFor={`${id}-weight ${id}-rate`}
      >
        نتیجهٔ محاسبه {amount === undefined ? '—' : formatAdminToman(amount)}
      </output>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          size="sm"
          disabled={disabled || amount === undefined}
          onClick={() => {
            if (amount === undefined) return;
            onApply(amount);
            setApplied(amount);
          }}
        >
          اعمال به قیمت پیش‌فرض
        </Button>
        {applied !== undefined ? (
          <span role="status" className="text-sm">
            آخرین مبلغ اعمال‌شده در فرم {formatAdminToman(applied)}
          </span>
        ) : null}
      </div>
    </details>
  );
}
