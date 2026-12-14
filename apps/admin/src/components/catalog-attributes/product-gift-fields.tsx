'use client';

import { useState } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import { normalizeAttributeAlias } from '@/lib/catalog/catalog-attribute-model';
import type { ProductGiftField, ProductGiftOptions } from '@/lib/catalog/product-gift-options';
import { formatAdminInteger } from '@/lib/presentation/formatters';

function GiftField({
  field,
  selection,
  disabled,
  onChange,
}: Readonly<{
  field: ProductGiftField;
  selection: readonly string[];
  disabled: boolean;
  onChange: (selection: readonly string[]) => void;
}>) {
  const [query, setQuery] = useState('');
  const { definition, choices } = field;
  const { code, kind, options } = definition;
  const label = code === 'intended-for' ? `${definition.label} (تعریف قدیمی)` : definition.label;
  const available = new Set(choices.map((option) => option.code));
  const selected = selection.filter((value) => available.has(value));
  const unavailable = selection.filter((value) => !available.has(value));
  const deleted = unavailable.some((value) => !options.some((option) => option.code === value));
  const term = normalizeAttributeAlias(query);
  const shown = choices.filter(
    (option) => normalizeAttributeAlias(option.label).includes(term) || option.code.includes(term),
  );
  const searchId = `product-gift-search-${code}`;

  return (
    <fieldset className="min-w-0 space-y-3 rounded-[var(--admin-radius-md)] border border-[var(--admin-color-border)] p-3">
      <legend className="px-1 text-sm font-bold">{label}</legend>
      {choices.length > 0 ? (
        <div className="space-y-2">
          <label htmlFor={searchId} className="text-xs font-medium">
            جست‌وجو در {label}
          </label>
          <Input
            id={searchId}
            type="search"
            value={query}
            disabled={disabled}
            onChange={(event) => setQuery(event.currentTarget.value)}
          />
          {kind === 'SELECT' ? (
            <Select
              aria-label={label}
              value={selected[0] ?? ''}
              options={[
                { label: 'بدون انتخاب', value: '' },
                ...choices
                  .filter((choice) => shown.includes(choice) || selected.includes(choice.code))
                  .map((option) => ({ value: option.code, label: option.label })),
              ]}
              disabled={disabled || deleted}
              onValueChange={(value) => onChange(value ? [value] : [])}
            />
          ) : (
            <>
              {shown.length > 0 ? (
                <Checkbox
                  label={term ? 'انتخاب همهٔ نتایج جست‌وجو' : 'انتخاب همهٔ گزینه‌ها'}
                  checked={shown.every(({ code }) => selection.includes(code))}
                  disabled={disabled || deleted}
                  onChange={(event) => {
                    const shownCodes = new Set(shown.map(({ code }) => code));
                    onChange(
                      event.currentTarget.checked
                        ? [...new Set([...selection, ...shownCodes])]
                        : selection.filter((code) => !shownCodes.has(code)),
                    );
                  }}
                />
              ) : null}
              <div className="grid max-h-44 gap-2 overflow-y-auto p-1 sm:grid-cols-2">
                {shown.map((option) => (
                  <Checkbox
                    key={option.code}
                    id={`product-gift-${code}-${option.code}`}
                    label={option.label}
                    checked={selection.includes(option.code)}
                    disabled={disabled || deleted}
                    onChange={(event) =>
                      onChange(
                        event.currentTarget.checked
                          ? [...selection, option.code]
                          : selection.filter((value) => value !== option.code),
                      )
                    }
                  />
                ))}
              </div>
            </>
          )}
          {shown.length === 0 ? (
            <p role="status" className="text-xs">
              گزینه‌ای پیدا نشد.
            </p>
          ) : null}
          <p aria-live="polite" className="text-xs text-[var(--admin-color-muted)]">
            {formatAdminInteger(selected.length)} گزینهٔ فعال انتخاب شده
          </p>
        </div>
      ) : (
        <p className="text-xs text-[var(--admin-color-muted)]">
          گزینهٔ فعالی برای این دسته در دسترس نیست.
        </p>
      )}
      {unavailable.length > 0 ? (
        <div className="space-y-2 text-xs">
          <p>
            خارج از دسترس:{' '}
            {unavailable
              .map((value) => options.find(({ code }) => code === value)?.label ?? value)
              .join('، ')}
          </p>
          {deleted ? (
            <p>
              برای تغییر این گروه، ابتدا گزینه‌های خارج از دسترس را کنار بگذارید. سابقهٔ ثبت آن‌ها
              حفظ می‌شود.
            </p>
          ) : (
            <p>این انتخاب‌ها با ذخیرهٔ عادی حفظ می‌شوند.</p>
          )}
          {!disabled ? (
            <Button type="button" size="sm" variant="outline" onClick={() => onChange(selected)}>
              کنارگذاشتن گزینه‌های خارج از دسترس
            </Button>
          ) : null}
        </div>
      ) : null}
    </fieldset>
  );
}

export function ProductGiftFields({
  fields,
  settings,
  selections,
  disabled,
  onChange,
  featuredCodes,
}: Readonly<{
  fields: readonly ProductGiftField[];
  settings: ProductGiftOptions | null;
  selections: Readonly<Record<string, readonly string[]>>;
  disabled: boolean;
  onChange: (code: string, selection: readonly string[]) => void;
  featuredCodes?: readonly string[];
}>) {
  const current = fields.filter(({ definition }) => definition.code !== 'intended-for');
  const legacy = fields.find(({ definition }) => definition.code === 'intended-for');
  const primary = featuredCodes
    ? current
        .filter(
          ({ definition }) => definition.isRequired || featuredCodes.includes(definition.code),
        )
        .sort((left, right) => {
          const position = (code: string) => {
            const index = featuredCodes.indexOf(code);
            return index < 0 ? featuredCodes.length : index;
          };
          return position(left.definition.code) - position(right.definition.code);
        })
    : current;
  const extra = current.filter((field) => !primary.includes(field));
  const incomplete =
    current.length < 3 ||
    current.some(
      ({ definition, choices }) =>
        !(selections[definition.code] ?? []).some((selection) =>
          choices.some(({ code }) => code === selection),
        ),
    );
  const render = (field: ProductGiftField) => (
    <GiftField
      key={field.definition.code}
      field={field}
      selection={selections[field.definition.code] ?? []}
      disabled={disabled || !settings}
      onChange={(selection) => onChange(field.definition.code, selection)}
    />
  );
  return (
    <section className="space-y-3" aria-labelledby="product-gift-title">
      <h3 id="product-gift-title" className="text-sm font-bold">
        اطلاعات هدیه‌یاب
      </h3>
      {!settings ? (
        <Alert tone="warning">
          گزینه‌های هدیه‌یاب دریافت نشدند. می‌توانید بقیهٔ اطلاعات محصول را ذخیره کنید.
        </Alert>
      ) : !settings.enabled ? (
        <Alert tone="info">
          هدیه‌یاب در فروشگاه غیرفعال است. می‌توانید اطلاعات این محصول را برای استفادهٔ بعدی ثبت
          کنید.
        </Alert>
      ) : null}
      {settings && incomplete ? (
        <Alert tone="warning">
          اطلاعات هدیه‌یاب کامل نیست. این هشدار مانع ذخیره یا انتشار محصول نمی‌شود.
        </Alert>
      ) : null}
      {primary.length > 0 ? (
        <div className="grid gap-3 lg:grid-cols-3">{primary.map(render)}</div>
      ) : null}
      {extra.length > 0 ? (
        <details>
          <summary className="cursor-pointer text-sm font-semibold">
            گزینه‌های تکمیلی هدیه‌یاب
          </summary>
          <div className="mt-3 grid gap-3 lg:grid-cols-3">{extra.map(render)}</div>
        </details>
      ) : null}
      {current.length === 0 ? (
        <p className="text-sm text-[var(--admin-color-muted)]">
          برای دسته‌های انتخاب‌شده تعریف فعالی وجود ندارد.
        </p>
      ) : null}
      {legacy ? (
        <details className="space-y-2">
          <summary className="cursor-pointer text-sm font-semibold">
            اطلاعات قدیمی مخاطب محصول
          </summary>
          {render(legacy)}
        </details>
      ) : null}
    </section>
  );
}
