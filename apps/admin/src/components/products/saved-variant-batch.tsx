'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useState } from 'react';

import {
  VariantBatchControls,
  VariantNumericInputs,
} from '@/components/products/variant-batch-controls';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import type { AdminProduct, AdminProductVariant } from '@/lib/catalog/catalog-model';
import {
  parseVariantNumbers,
  variantNumericFields,
  variantPriceError,
  type VariantNumericText,
  type VariantNumericErrors,
} from '@/lib/catalog/variant-batch';

type ReadyVariant = AdminProductVariant & { updatedAt: string };
type Draft = { expectedUpdatedAt: string; input: VariantNumericText };
type RowError = { fields?: VariantNumericErrors; message?: string };

function currentValues(variant: AdminProductVariant): VariantNumericText {
  return Object.fromEntries(
    variantNumericFields.map(({ key }) => [key, String(variant[key] ?? '')]),
  );
}

export function SavedVariantBatch({ product }: Readonly<{ product: AdminProduct }>) {
  const router = useRouter();
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [errors, setErrors] = useState<Record<string, RowError>>({});
  const [feedback, setFeedback] = useState('');
  const [failed, setFailed] = useState(false);
  const [pending, setPending] = useState(false);
  const variants = product.variants.filter((variant): variant is ReadyVariant =>
    Boolean(variant.updatedAt),
  );
  const selected = variants.filter(({ id }) => selectedIds.includes(id));
  const label = (variant: AdminProductVariant) =>
    variant.size ? `${variant.size.label} · ${variant.sku}` : variant.sku;

  function setInput(variant: ReadyVariant, input: VariantNumericText) {
    setDrafts((current) => ({
      ...current,
      [variant.id]: {
        expectedUpdatedAt: current[variant.id]?.expectedUpdatedAt ?? variant.updatedAt,
        input,
      },
    }));
    setErrors((current) => ({ ...current, [variant.id]: {} }));
  }

  async function save() {
    if (pending) return;
    setFeedback('');
    setFailed(false);
    const nextErrors: Record<string, RowError> = {};
    const rows = selected.flatMap((variant) => {
      const draft = drafts[variant.id];
      if (!draft) return [];
      const { values, errors: fields } = parseVariantNumbers(draft.input);
      if (Object.keys(fields).length) {
        nextErrors[variant.id] = { fields };
        return [];
      }
      const changes = Object.fromEntries(
        Object.entries(values).filter(
          ([key, value]) => variant[key as keyof typeof values] !== value,
        ),
      );
      if (!Object.keys(changes).length) return [];
      if (draft.expectedUpdatedAt !== variant.updatedAt) {
        nextErrors[variant.id] = {
          message: 'این تنوع تغییر کرده است. تغییرهای گروهی را کنار بگذارید و دوباره وارد کنید.',
        };
        return [];
      }
      if (changes.salePriceToman !== undefined || changes.compareAtPriceToman !== undefined) {
        const priceError = variantPriceError(
          {
            salePriceToman: String(changes.salePriceToman ?? variant.salePriceToman ?? ''),
            compareAtPriceToman: String(
              changes.compareAtPriceToman ?? variant.compareAtPriceToman ?? '',
            ),
          },
          {
            salePriceToman: String(product.salePriceToman ?? ''),
            compareAtPriceToman: String(product.compareAtPriceToman ?? ''),
          },
        );
        if (priceError) {
          nextErrors[variant.id] = { message: priceError };
          return [];
        }
      }
      return [{ variantId: variant.id, expectedUpdatedAt: draft.expectedUpdatedAt, ...changes }];
    });
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length) {
      setFailed(true);
      setFeedback('خطاهای ردیف‌های منتخب را بررسی کنید. تغییرهای واردشده در فرم حفظ شدند.');
      return;
    }
    if (!rows.length) {
      setFeedback('تغییری برای ذخیره در ردیف‌های منتخب وجود ندارد.');
      return;
    }
    if (rows.length > 100) {
      setFailed(true);
      setFeedback('در هر ذخیرهٔ گروهی حداکثر ۱۰۰ ردیف تغییرکرده را انتخاب کنید.');
      return;
    }

    setPending(true);
    try {
      const body = { rows } satisfies components['schemas']['BulkUpdateProductVariantsDto'];
      const response = await fetch(`/api/catalog/products/${product.id}/variants`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const payload = await response.json().catch(() => null);
      if (!response.ok) {
        const message = payload?.error?.message ?? payload?.message;
        const row = selected.find(
          ({ sku }) => typeof message === 'string' && message.includes(`«${sku}»`),
        );
        if (row && typeof message === 'string') setErrors({ [row.id]: { message } });
        setFailed(true);
        setFeedback(typeof message === 'string' ? message : 'ذخیرهٔ گروهی انجام نشد.');
        return;
      }
      setDrafts((current) =>
        Object.fromEntries(
          Object.entries(current).filter(([id]) => !rows.some(({ variantId }) => variantId === id)),
        ),
      );
      setSelectedIds([]);
      setFeedback('تغییرهای گروهی ذخیره شدند.');
      router.refresh();
    } catch {
      setFailed(true);
      setFeedback('پاسخ ذخیره دریافت نشد. وضعیت تنوع‌ها را پیش از تلاش دوباره بررسی کنید.');
    } finally {
      setPending(false);
    }
  }

  if (!variants.length) return null;
  return (
    <div className="space-y-4">
      <VariantBatchControls
        rows={variants.map((variant) => ({
          id: variant.id,
          label: label(variant),
          values: {
            ...currentValues(variant),
            ...Object.fromEntries(
              Object.entries(drafts[variant.id]?.input ?? {}).filter(([, value]) => value.trim()),
            ),
          },
        }))}
        selectedIds={selectedIds}
        onSelectionChange={setSelectedIds}
        onApply={(ids, values) =>
          setDrafts((current) => {
            const next = { ...current };
            for (const variant of variants.filter(({ id }) => ids.includes(id))) {
              const previous = current[variant.id];
              next[variant.id] = {
                expectedUpdatedAt: previous?.expectedUpdatedAt ?? variant.updatedAt,
                input: { ...previous?.input, ...values },
              };
            }
            return next;
          })
        }
        disabled={pending}
      />
      {selected.length ? (
        <section aria-label="بازبینی ردیف‌های منتخب" className="space-y-3">
          {selected.map((variant) => (
            <fieldset
              key={variant.id}
              className="min-w-0 space-y-3 rounded border border-[var(--admin-color-border)] p-3"
            >
              <legend className="max-w-full break-words px-1 text-sm font-bold">
                {label(variant)}
              </legend>
              <p className="break-words text-xs text-[var(--admin-color-muted)]">
                مقدار فعلی ·{' '}
                {variantNumericFields
                  .map(
                    ({ key, label: fieldLabel }) =>
                      `${fieldLabel} ${String(variant[key] ?? 'ثبت‌نشده')}`,
                  )
                  .join('، ')}
              </p>
              <VariantNumericInputs
                id={`batch-${variant.id}`}
                values={drafts[variant.id]?.input ?? {}}
                errors={errors[variant.id]?.fields}
                disabled={pending}
                onChange={(input) => setInput(variant, input)}
              />
              {errors[variant.id]?.message ? (
                <Alert tone="danger">{errors[variant.id].message}</Alert>
              ) : null}
            </fieldset>
          ))}
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" loading={pending} onClick={() => void save()}>
              ذخیرهٔ گروهی تنوع‌ها
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              disabled={pending}
              onClick={() => {
                setDrafts({});
                setSelectedIds([]);
                setErrors({});
                setFeedback('');
              }}
            >
              کنارگذاشتن تغییرهای گروهی
            </Button>
          </div>
        </section>
      ) : null}
      {feedback ? <Alert tone={failed ? 'danger' : 'info'}>{feedback}</Alert> : null}
    </div>
  );
}
