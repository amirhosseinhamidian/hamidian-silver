'use client';

import { useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { SupplierSheet } from '@/components/suppliers/supplier-sheet';
import {
  emptySocialLine,
  platingTypes,
  requestSocialIntake,
  type CatalogVariant,
  type IntakeSupplier,
  type SocialOrderLine,
  type PlatingType,
} from '@/lib/orders/social-order-intake';
import {
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

import { SocialImageField } from './social-image-field';

const noSupplier = 'no-supplier';

export function SocialOrderLineFields({
  line,
  index,
  suppliers,
  canCreateSupplier,
  canRemove,
  onChange,
  onRemove,
  onSupplierCreated,
  onUploadImage,
  errors,
}: Readonly<{
  line: SocialOrderLine;
  index: number;
  suppliers: readonly IntakeSupplier[];
  canCreateSupplier: boolean;
  canRemove: boolean;
  onChange: (patch: Partial<SocialOrderLine>) => void;
  onRemove: () => void;
  onSupplierCreated: (supplier: IntakeSupplier) => void;
  onUploadImage: (file: File, signal: AbortSignal) => Promise<string>;
  errors?: Readonly<Record<string, string>>;
}>) {
  const [query, setQuery] = useState('');
  const [matches, setMatches] = useState<CatalogVariant[] | null>(null);
  const [pending, setPending] = useState(false);
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [error, setError] = useState('');
  const id = line.id;
  const manual = line.source === 'MANUAL';
  const issue = (field: string) => errors?.[`order.items.${index}.${field}`];
  const allowedPlating = manual
    ? platingTypes
    : platingTypes.filter(({ value }) => line.catalog?.platingTypes.includes(value));

  async function search() {
    const q = query.trim();
    if (q.length < 2) {
      setError('برای جست‌وجو حداقل دو نویسه وارد کنید.');
      return;
    }
    setPending(true);
    setError('');
    try {
      setMatches(
        await requestSocialIntake<CatalogVariant[]>(`catalog?${new URLSearchParams({ q })}`),
      );
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'جست‌وجوی کاتالوگ انجام نشد.');
    } finally {
      setPending(false);
    }
  }

  return (
    <fieldset className="space-y-4 rounded-lg border border-[var(--admin-color-border)] p-3 sm:p-4">
      <legend className="px-2 text-sm font-bold">قلم {formatAdminInteger(index + 1)}</legend>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <FormField id={`${id}-source`} label="نوع قلم">
          {(control) => (
            <Select
              {...control}
              value={line.source}
              options={[
                { value: 'CATALOG', label: 'محصول کاتالوگ' },
                { value: 'MANUAL', label: 'ثبت دستی' },
              ]}
              onValueChange={(source) => {
                setError('');
                setImageFile(null);
                onChange({
                  ...emptySocialLine(id),
                  source: source === 'MANUAL' ? 'MANUAL' : 'CATALOG',
                });
              }}
            />
          )}
        </FormField>
        {canRemove && (
          <Button
            variant="ghost"
            aria-label={`حذف قلم ${formatAdminInteger(index + 1)}`}
            onClick={onRemove}
          >
            حذف قلم
          </Button>
        )}
      </div>
      {error && <Alert tone="danger">{error}</Alert>}
      {manual ? (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <FormField id={`${id}-name`} label="نام محصول" error={issue('name')} required>
            {(control) => (
              <Input
                {...control}
                value={line.name}
                required
                maxLength={200}
                onChange={(e) => onChange({ name: e.target.value })}
              />
            )}
          </FormField>
          <FormField
            id={`${id}-weight`}
            label="وزن واحد (گرم)"
            error={issue('unitWeightGrams')}
            required
          >
            {(control) => (
              <Input
                {...control}
                value={line.weight}
                inputMode="decimal"
                required
                onChange={(e) => onChange({ weight: e.target.value })}
              />
            )}
          </FormField>
          <FormField id={`${id}-size`} label="سایز" error={issue('sizeLabel')}>
            {(control) => (
              <Input
                {...control}
                value={line.size}
                maxLength={100}
                onChange={(e) => onChange({ size: e.target.value })}
              />
            )}
          </FormField>
          <SocialImageField
            id={`${id}-image`}
            imageLabel="تصویر محصول"
            file={imageFile}
            uploadedLabel="بارگذاری شد"
            onSelect={async (file, signal) => {
              const imageMediaId = await onUploadImage(file, signal);
              if (signal.aborted) return;
              onChange({ imageMediaId });
              setImageFile(file);
            }}
            onRemove={() => {
              onChange({ imageMediaId: undefined });
              setImageFile(null);
            }}
            fieldError={issue('imageMediaId')}
          />
        </div>
      ) : (
        <>
          <div className="grid items-end gap-3 sm:grid-cols-[1fr_auto]">
            <FormField
              id={`${id}-query`}
              label="نام محصول یا SKU"
              error={!matches?.length ? issue('variantId') : undefined}
            >
              {(control) => (
                <Input
                  {...control}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  maxLength={100}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void search();
                    }
                  }}
                />
              )}
            </FormField>
            <Button variant="outline" loading={pending} onClick={() => void search()}>
              جست‌وجوی کاتالوگ
            </Button>
          </div>
          {matches?.length ? (
            <FormField id={`${id}-variant`} label="تنوع محصول" error={issue('variantId')} required>
              {(control) => (
                <Select
                  {...control}
                  value={line.catalog?.id ?? ''}
                  options={matches.map((variant) => ({
                    value: variant.id,
                    label: [
                      variant.productName,
                      variant.name,
                      variant.sizeLabel,
                      variant.sku,
                      formatAdminToman(variant.unitSalePriceToman),
                    ]
                      .filter(Boolean)
                      .join(' · '),
                  }))}
                  onValueChange={(id) => {
                    const catalog = matches.find((variant) => variant.id === id);
                    if (catalog)
                      onChange({
                        catalog,
                        unitPrice: String(catalog.unitSalePriceToman),
                        supplierId: catalog.supplierId ?? '',
                        platingType: '',
                        weight: '',
                      });
                  }}
                />
              )}
            </FormField>
          ) : (
            matches && (
              <p role="status" className="text-sm">
                تنوع فعالی با این جست‌وجو پیدا نشد.
              </p>
            )
          )}
          {line.catalog && (
            <p className="break-words text-sm text-[var(--admin-color-muted)]">
              {[
                line.catalog.productName,
                line.catalog.name,
                line.catalog.sizeLabel,
                line.catalog.sku,
                line.catalog.weightGrams
                  ? `${toPersianDigits(line.catalog.weightGrams)} گرم`
                  : null,
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          )}
        </>
      )}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {!manual && (
          <FormField
            id={`${id}-weight`}
            label="وزن واقعی واحد (گرم)"
            error={issue('unitWeightGrams')}
            hint="اگر خالی باشد، وزن کاتالوگ برای این قلم ثبت می‌شود."
          >
            {(control) => (
              <Input
                {...control}
                inputMode="decimal"
                value={line.weight}
                placeholder={
                  line.catalog?.weightGrams ? toPersianDigits(line.catalog.weightGrams) : undefined
                }
                onChange={(event) => onChange({ weight: event.target.value })}
              />
            )}
          </FormField>
        )}
        <div className="space-y-2">
          <FormField
            id={`${id}-supplier`}
            label="تأمین‌کننده"
            error={issue('supplierId')}
            required={manual}
          >
            {(control) => (
              <Select
                {...control}
                value={line.supplierId || noSupplier}
                options={[
                  {
                    value: noSupplier,
                    label: manual ? 'انتخاب تأمین‌کننده' : 'پیش‌فرض محصول در صورت وجود',
                  },
                  ...suppliers.map(({ id, name }) => ({ value: id, label: name })),
                ]}
                onValueChange={(supplierId) => {
                  if (supplierId)
                    onChange({ supplierId: supplierId === noSupplier ? '' : supplierId });
                }}
              />
            )}
          </FormField>
          {canCreateSupplier && (
            <SupplierSheet
              triggerLabel="افزودن سریع تأمین‌کننده"
              onCreated={(supplier) => {
                onSupplierCreated({
                  id: supplier.id,
                  name: supplier.name,
                  preparationDays: supplier.preparationDays ?? null,
                });
                onChange({ supplierId: supplier.id });
              }}
            />
          )}
        </div>
        <FormField id={`${id}-quantity`} label="تعداد" error={issue('quantity')} required>
          {(control) => (
            <Input
              {...control}
              value={toPersianDigits(line.quantity)}
              inputMode="numeric"
              required
              onChange={(e) => onChange({ quantity: e.target.value })}
            />
          )}
        </FormField>
        <FormField
          id={`${id}-price`}
          label="مبلغ نهایی واحد (تومان)"
          error={issue('unitSalePriceToman')}
          required
        >
          {(control) => (
            <MoneyInput
              {...control}
              value={line.unitPrice}
              required
              onChange={(e) => onChange({ unitPrice: e.target.value })}
            />
          )}
        </FormField>
        <FormField id={`${id}-plating`} label="آبکاری" error={issue('platingType')}>
          {(control) => (
            <Select
              {...control}
              value={line.platingType}
              options={[{ value: '', label: 'بدون آبکاری' }, ...allowedPlating]}
              onValueChange={(platingType) =>
                onChange({ platingType: platingType as PlatingType | '' })
              }
            />
          )}
        </FormField>
      </div>
    </fieldset>
  );
}
