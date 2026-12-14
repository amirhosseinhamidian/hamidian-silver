'use client';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { FormField } from '@/components/ui/form-field';
import { Input } from '@/components/ui/form-control';
import { Select } from '@/components/ui/select';
import {
  ATTRIBUTE_SOURCE_LABELS,
  ATTRIBUTE_UNIT_LABELS,
  attributeValueText,
  normalizeAttributeAlias,
  resolveLegacyAttribute,
  type AttributeDefinition,
  type ProductTypedAttribute,
} from '@/lib/catalog/catalog-attribute-model';
import { cn } from '@/lib/ui/cn';

export type TypedFieldInput = Readonly<{ text: string; legacyValue?: string }>;

type Props = Readonly<{
  definitions: readonly AttributeDefinition[];
  stored: ReadonlyMap<string, ProductTypedAttribute>;
  inputs: Readonly<Record<string, TypedFieldInput>>;
  legacy: readonly { key: string; value: string }[];
  reviewSourceValues?: boolean;
  errors: Readonly<Record<string, string>>;
  disabled: boolean;
  className?: string;
  onChange: (code: string, input: TypedFieldInput) => void;
}>;

export function ProductAttributeFields({
  definitions,
  stored,
  inputs,
  legacy,
  reviewSourceValues = false,
  errors,
  disabled,
  className,
  onChange,
}: Props) {
  const legacyByCode = new Map<string, Set<string>>();
  for (const { key, value } of legacy) {
    const definition = resolveLegacyAttribute(key, definitions);
    if (!definition || !value.trim()) continue;
    const candidates = legacyByCode.get(definition.code) ?? new Set<string>();
    candidates.add(value.trim());
    legacyByCode.set(definition.code, candidates);
  }

  const primary: AttributeDefinition[] = [];
  const extra: AttributeDefinition[] = [];
  for (const definition of definitions) {
    const { code, isRequired, showInProductForm } = definition;
    (isRequired ||
    showInProductForm !== false ||
    stored.get(code)?.value != null ||
    (reviewSourceValues && legacyByCode.has(code))
      ? primary
      : extra
    ).push(definition);
  }
  if (!definitions.length) return null;

  const render = (definition: AttributeDefinition) => {
    const { code, kind, label, options, unit } = definition;
    const id = `product-typed-${code}`;
    const saved = stored.get(code);
    const input = inputs[code];
    const oldVersion = saved?.value != null && saved.definitionVersion !== definition.version;
    const text = input?.text ?? (oldVersion ? '' : attributeValueText(saved?.value ?? null));
    const setText = (value: string) => onChange(code, { text: value });
    const candidates = [...(legacyByCode.get(code) ?? [])];
    const mapping =
      candidates.length === 1
        ? definition.legacyMappings.find(
            ({ legacyValue }) =>
              normalizeAttributeAlias(legacyValue) === normalizeAttributeAlias(candidates[0]),
          )
        : undefined;

    if (definition.source !== 'MANUAL') {
      return (
        <p key={code} className="text-sm text-[var(--admin-color-muted)]">
          {label} از بخش «{ATTRIBUTE_SOURCE_LABELS[definition.source]}» خوانده می‌شود.
        </p>
      );
    }

    const selected = text.split('، ').filter(Boolean);
    return (
      <div key={code} className="space-y-2">
        {kind === 'MULTI_SELECT' ? (
          <fieldset
            id={id}
            disabled={disabled}
            aria-describedby={errors[code] ? `${id}-error` : undefined}
          >
            <legend className="mb-2 text-xs font-semibold">
              {label}
              {definition.isRequired ? ' *' : ''}
            </legend>
            <div className="flex flex-wrap gap-x-4 gap-y-2">
              {options.map((option) => (
                <Checkbox
                  key={option.code}
                  id={`${id}-${option.code}`}
                  label={option.label}
                  checked={selected.includes(option.code)}
                  onChange={(event) => {
                    setText(
                      event.currentTarget.checked
                        ? [...selected, option.code].join('، ')
                        : selected.filter((item) => item !== option.code).join('، '),
                    );
                  }}
                />
              ))}
            </div>
            {errors[code] ? (
              <p
                id={`${id}-error`}
                role="alert"
                className="text-xs text-[var(--admin-color-danger)]"
              >
                {errors[code]}
              </p>
            ) : null}
          </fieldset>
        ) : (
          <FormField
            id={id}
            label={label}
            required={definition.isRequired}
            hint={
              kind === 'RANGE'
                ? `نمونهٔ بازه ۱۰..۲۰، واحد ${ATTRIBUTE_UNIT_LABELS[unit]}`
                : kind === 'NUMBER'
                  ? ATTRIBUTE_UNIT_LABELS[unit]
                  : undefined
            }
            error={errors[code]}
          >
            {(props) =>
              kind === 'SELECT' || kind === 'BOOLEAN' ? (
                <Select
                  {...props}
                  value={text}
                  onValueChange={setText}
                  disabled={disabled}
                  options={[
                    { value: '', label: 'بدون مقدار' },
                    ...(kind === 'BOOLEAN'
                      ? [
                          { value: 'بله', label: 'بله' },
                          { value: 'خیر', label: 'خیر' },
                        ]
                      : options.map(({ code: value, label: optionLabel }) => ({
                          value,
                          label: optionLabel,
                        }))),
                  ]}
                />
              ) : (
                <Input
                  {...props}
                  value={text}
                  disabled={disabled}
                  inputMode={kind === 'NUMBER' ? 'decimal' : 'text'}
                  onChange={(event) => setText(event.currentTarget.value)}
                />
              )
            }
          </FormField>
        )}
        {oldVersion && !input ? (
          <Alert tone="warning">
            مقدار قبلی «{attributeValueText(saved.value)}» با نسخهٔ قدیمی ثبت شده است. در صورت
            تغییر، مقدار را طبق تعریف فعلی وارد کنید.
            <Button
              type="button"
              size="sm"
              variant="ghost"
              disabled={disabled}
              onClick={() => setText('')}
            >
              پاک کردن مقدار فعلی
            </Button>
          </Alert>
        ) : null}
        {candidates.length > 0 ? (
          <div className="space-y-1">
            <p className="text-xs text-[var(--admin-color-muted)]">
              متن ثبت‌شدهٔ قبلی یا منبع {candidates.join('، ')}
            </p>
            {reviewSourceValues && !mapping && !saved?.value && !text ? (
              <p className="text-xs text-[var(--admin-color-muted)]">
                مقدار منبع به بازبینی نیاز دارد. مقدار معتبر را در همین فیلد وارد کنید.
              </p>
            ) : null}
            {mapping && !saved?.value && !input ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={disabled}
                onClick={() =>
                  onChange(code, {
                    text: attributeValueText(mapping.value),
                    legacyValue: candidates[0],
                  })
                }
              >
                اعمال نگاشت تأییدشدهٔ {label}
              </Button>
            ) : null}
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className={cn('space-y-4', className)}>
      {primary.length > 0 ? (
        <div className="grid gap-4 md:grid-cols-2">{primary.map(render)}</div>
      ) : null}
      {extra.length > 0 ? (
        <details open={extra.some(({ code }) => Boolean(errors[code])) || undefined}>
          <summary className="cursor-pointer text-sm font-semibold">
            ویژگی‌های ساختاریافتهٔ تکمیلی
          </summary>
          <div className="mt-3 grid gap-4 md:grid-cols-2">{extra.map(render)}</div>
        </details>
      ) : null}
    </div>
  );
}
