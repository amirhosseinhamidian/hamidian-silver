'use client';

import type { components } from '@hamidian/contracts';
import { useState } from 'react';

import { CampaignProductSearch } from '@/components/campaigns/campaign-product-search';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import type { AttributeDefinition } from '@/lib/catalog/catalog-attribute-model';

type Assignment = components['schemas']['GiftAttributeAssignmentDto'];
type Result = components['schemas']['GiftAttributeAssignmentResultDto'];

const codes = ['gift-recipient', 'gift-occasion', 'gift-style'] as const;
const statuses: Record<Result['status'], string> = {
  ready: 'آمادهٔ ثبت',
  saved: 'ثبت شد',
  unchanged: 'از قبل ثبت شده',
  existing_value: 'مقدار قبلی حفظ شد',
  not_applicable: 'گزینه یا دامنهٔ دسته معتبر نیست',
  not_found: 'محصول یا تعریف پیدا نشد',
  stale: 'داده تغییر کرده است. دوباره پیش‌نمایش بگیرید.',
};

export function GiftAttributeAssignment({
  definitions,
}: Readonly<{ definitions: readonly AttributeDefinition[] }>) {
  const available = definitions.filter(
    ({ code, isActive, kind, source }) =>
      isActive &&
      source === 'MANUAL' &&
      (kind === 'SELECT' || kind === 'MULTI_SELECT') &&
      codes.some((value) => value === code),
  );
  const [code, setCode] = useState('');
  const [value, setValue] = useState('');
  const [selected, setSelected] = useState<{ slug: string; id: string; name: string }[]>([]);
  const [result, setResult] = useState<Result[]>([]);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);
  const definition = available.find((item) => item.code === code);
  const ready = result.filter(
    ({ status, revision }) => status === 'ready' && revision !== undefined,
  );

  async function assign(preview: boolean) {
    const attribute = codes.find((item) => item === code);
    if (!attribute || !definition || !value || pending) return;
    const products = preview
      ? selected.map(({ id }) => ({ productId: id }))
      : ready.map(({ productId, revision }) => ({ productId, expectedRevision: revision }));
    if (!products.length) return;
    setPending(true);
    setError(false);
    try {
      const body: Assignment = {
        code: attribute,
        definitionVersion: definition.version,
        optionCode: value,
        preview,
        products,
      };
      const response = await fetch('/api/catalog/gift-attribute-assignments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) throw new Error('Assignment failed');
      const items = (await response.json()) as Result[];
      const updated = new Map(items.map((item) => [item.productId, item]));
      setResult(preview ? items : result.map((item) => updated.get(item.productId) ?? item));
    } catch {
      setError(true);
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-4 rounded-lg border p-4" aria-labelledby="gift-assignment-title">
      <h2 id="gift-assignment-title" className="font-bold">
        تخصیص گروهی ویژگی هدیه
      </h2>
      <p className="text-sm">
        گزینهٔ تازه به مقادیر چندانتخابی اضافه می‌شود. مقدار متفاوت در ویژگی تک‌انتخابی حفظ می‌شود.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField id="gift-assignment-code" label="ویژگی">
          {(props) => (
            <Select
              {...props}
              value={code}
              disabled={pending}
              onValueChange={(next) => {
                setCode(next);
                setValue('');
                setResult([]);
              }}
              options={[
                { value: '', label: 'انتخاب ویژگی' },
                ...available.map((item) => ({ value: item.code, label: item.label })),
              ]}
            />
          )}
        </FormField>
        <FormField id="gift-assignment-value" label="گزینه">
          {(props) => (
            <Select
              {...props}
              value={value}
              disabled={pending || !definition}
              onValueChange={(next) => {
                setValue(next);
                setResult([]);
              }}
              options={[
                { value: '', label: 'انتخاب گزینه' },
                ...(definition?.options ?? []).map((item) => ({
                  value: item.code,
                  label: item.label,
                })),
              ]}
            />
          )}
        </FormField>
      </div>
      <CampaignProductSearch
        selected={selected.map(({ slug }) => slug)}
        max={30}
        disabled={pending}
        onSelect={(slug, product) => {
          setSelected((previous) =>
            previous.some((item) => item.id === product.id)
              ? previous
              : [...previous, { slug, id: product.id, name: product.name }],
          );
          setResult([]);
        }}
        onRemove={(slug) => {
          setSelected((previous) => previous.filter((item) => item.slug !== slug));
          setResult([]);
        }}
      />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          disabled={pending || !value || !selected.length}
          onClick={() => void assign(true)}
        >
          پیش‌نمایش تخصیص
        </Button>
        <Button
          type="button"
          disabled={pending || !ready.length}
          onClick={() => void assign(false)}
        >
          ثبت موارد آماده
        </Button>
      </div>
      {error && (
        <Alert tone="danger" role="alert">
          تخصیص انجام نشد. مجوز و نتیجهٔ پیش‌نمایش را بررسی کنید.
        </Alert>
      )}
      {result.length > 0 && (
        <ul aria-live="polite" className="divide-y rounded-md border text-sm">
          {result.map(({ productId, status }) => (
            <li key={productId} className="flex flex-wrap justify-between gap-2 p-2">
              <span>{selected.find(({ id }) => id === productId)?.name ?? productId}</span>
              <span>{statuses[status]}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
