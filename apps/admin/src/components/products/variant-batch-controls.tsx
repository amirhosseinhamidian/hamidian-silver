'use client';

import { useId, useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import {
  displayVariantNumber,
  parseVariantNumbers,
  variantNumericFields,
  type VariantNumericErrors,
  type VariantNumericText,
} from '@/lib/catalog/variant-batch';
import { formatAdminInteger } from '@/lib/presentation/formatters';

type Target = { id: string; label: string; values: VariantNumericText };
type Preview = { rows: Target[]; updates: VariantNumericText };

export function VariantNumericInputs({
  id,
  values,
  errors,
  disabled,
  onChange,
}: Readonly<{
  id: string;
  values: VariantNumericText;
  errors?: VariantNumericErrors;
  disabled: boolean;
  onChange: (value: VariantNumericText) => void;
}>) {
  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      {variantNumericFields.map(({ key, label }) => (
        <FormField key={key} id={`${id}-${key}`} label={label} error={errors?.[key]}>
          {(props) => {
            const onValue = (value: string) => onChange({ ...values, [key]: value });
            const shared = {
              ...props,
              value: values[key] ?? '',
              disabled,
              placeholder: 'بدون تغییر',
            };
            return key === 'weightGrams' || key === 'lengthMm' ? (
              <Input
                {...shared}
                inputMode={key === 'weightGrams' ? 'decimal' : 'numeric'}
                onChange={(event) => onValue(event.currentTarget.value)}
              />
            ) : (
              <MoneyInput
                {...shared}
                wholeToman
                onChange={(event) => onValue(event.currentTarget.value)}
              />
            );
          }}
        </FormField>
      ))}
    </div>
  );
}

export function VariantBatchControls({
  rows,
  selectedIds,
  onSelectionChange,
  onApply,
  disabled,
}: Readonly<{
  rows: readonly Target[];
  selectedIds: readonly string[];
  onSelectionChange: (ids: string[]) => void;
  onApply: (ids: readonly string[], values: VariantNumericText) => void;
  disabled: boolean;
}>) {
  const id = useId();
  const [values, setValues] = useState<VariantNumericText>({});
  const [errors, setErrors] = useState<VariantNumericErrors>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [status, setStatus] = useState('');
  const selected = rows.filter((row) => selectedIds.includes(row.id));
  const affected =
    preview?.rows
      .map((row) => {
        const changes = variantNumericFields.filter(
          ({ key }) =>
            preview.updates[key] !== undefined &&
            parseVariantNumbers(row.values).values[key] !== Number(preview.updates[key]),
        );
        return { row, changes };
      })
      .filter(({ changes }) => changes.length) ?? [];

  function review() {
    const result = parseVariantNumbers(values);
    setErrors(result.errors);
    setStatus('');
    setPreview(null);
    if (Object.keys(result.errors).length) return;
    if (!Object.keys(result.values).length) {
      setStatus('حداقل یک مقدار برای اعمال وارد کنید.');
      return;
    }
    setPreview({
      rows: selected,
      updates: Object.fromEntries(
        Object.entries(result.values).map(([key, value]) => [key, String(value)]),
      ),
    });
  }

  return (
    <details className="my-4 space-y-3 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
      <summary className="cursor-pointer text-sm font-bold">اعمال گروهی مقادیر تنوع</summary>
      <p className="text-sm text-[var(--admin-color-muted)]">
        ردیف‌ها و مقدارهای مشترک را انتخاب کنید. فیلد خالی مقدار فعلی را حفظ می‌کند.
      </p>
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || !rows.length}
          onClick={() => onSelectionChange(rows.map(({ id }) => id))}
        >
          انتخاب همهٔ تنوع‌ها
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          disabled={disabled || !selected.length}
          onClick={() => onSelectionChange([])}
        >
          لغو انتخاب تنوع‌ها
        </Button>
      </div>
      <fieldset className="grid gap-2 sm:grid-cols-2">
        <legend className="mb-2 text-sm">تنوع‌های مقصد</legend>
        {rows.map((row) => (
          <Checkbox
            key={row.id}
            label={row.label}
            checked={selectedIds.includes(row.id)}
            disabled={disabled}
            onChange={(event) =>
              onSelectionChange(
                event.currentTarget.checked
                  ? [...selectedIds, row.id]
                  : selectedIds.filter((value) => value !== row.id),
              )
            }
          />
        ))}
      </fieldset>
      <VariantNumericInputs
        id={id}
        values={values}
        errors={errors}
        disabled={disabled}
        onChange={(next) => {
          setValues(next);
          setErrors({});
          setPreview(null);
          setStatus('');
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        disabled={disabled || !selected.length}
        onClick={review}
      >
        پیش‌نمایش اعمال گروهی
      </Button>
      {status ? (
        <p role="status" className="text-sm">
          {status}
        </p>
      ) : null}
      {preview ? (
        <section aria-label="پیش‌نمایش مقادیر مشترک" className="space-y-2">
          {affected.length ? (
            <ul className="grid gap-2 text-sm sm:grid-cols-2">
              {affected.map(({ row, changes }) => (
                <li
                  key={row.id}
                  className="min-w-0 space-y-1 break-words rounded border border-[var(--admin-color-border)] p-3"
                >
                  <strong>{row.label}</strong>
                  {changes.map(({ key, label }) => (
                    <p key={key}>
                      {label} از {displayVariantNumber(key, row.values[key] ?? '')} به{' '}
                      {displayVariantNumber(key, preview.updates[key] ?? '')}
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          ) : (
            <Alert tone="info">ردیف منتخب با این مقادیر تغییری ندارد.</Alert>
          )}
          <Button
            type="button"
            size="sm"
            disabled={disabled || !affected.length}
            onClick={() => {
              if (JSON.stringify(preview.rows) !== JSON.stringify(selected)) {
                setPreview(null);
                setStatus('انتخاب یا مقادیر ردیف‌ها تغییر کرده‌اند. دوباره پیش‌نمایش بگیرید.');
                return;
              }
              onApply(
                preview.rows.map(({ id }) => id),
                preview.updates,
              );
              setPreview(null);
              setStatus(`مقادیر در ${formatAdminInteger(affected.length)} ردیف اعمال شد.`);
            }}
          >
            اعمال به ردیف‌های منتخب
          </Button>
        </section>
      ) : null}
    </details>
  );
}
