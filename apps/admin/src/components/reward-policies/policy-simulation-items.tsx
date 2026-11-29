'use client';

import type { components } from '@hamidian/contracts';
import { useRef, useState } from 'react';
import { CampaignProductSearch } from '@/components/campaigns/campaign-product-search';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import {
  useCampaignSelection,
  type CampaignProductOption,
} from '@/lib/campaigns/campaign-selection';
import { formatAdminInteger, formatAdminToman } from '@/lib/presentation/formatters';

const productOptions = '/api/reward-policies/product-options';
const rowClass =
  'grid min-w-0 items-start gap-3 md:grid-cols-[minmax(0,1.35fr)_minmax(0,1.25fr)_4rem_minmax(5.5rem,0.9fr)_auto]';

function BasketItem({
  product,
  row,
  onRemove,
}: {
  product: CampaignProductOption;
  row: number;
  onRemove: () => void;
}) {
  const [sku, setSku] = useState('');
  const variants = useCampaignSelection<components['schemas']['PolicyVariantOptionDto'][]>(
    `${productOptions}/${encodeURIComponent(product.slug)}/variants`,
  );
  const unitPrice =
    variants.data?.find((option) => option.sku === sku)?.salePriceToman ??
    product.defaultPriceToman;
  return (
    <li
      className={`${rowClass} rounded-lg border border-[var(--admin-color-border)] px-3 py-3 md:rounded-none md:border-x-0 md:border-b-0`}
    >
      <input type="hidden" name="basketRow" value={row} />
      <input type="hidden" name={`product-${row}`} value={product.slug} />
      <strong className="min-w-0 self-center text-sm [overflow-wrap:anywhere]">
        {product.name}
      </strong>
      <div className="min-w-0">
        <FormField id={`sku-${row}`} label={`مدل کالا: ${product.name}`} labelClassName="sr-only">
          {(control) => (
            <Select
              {...control}
              name={`sku-${row}`}
              value={sku}
              onValueChange={setSku}
              options={[
                { value: '', label: 'قیمت پیش‌فرض کالا' },
                ...(variants.data ?? []).map(({ sku, name }, index) => ({
                  value: sku,
                  label: name || `مدل ${formatAdminInteger(index + 1)} · ${sku}`,
                })),
              ]}
            />
          )}
        </FormField>
        {variants.loading && (
          <p role="status" className="mt-1 text-xs">
            در حال دریافت مدل‌ها…
          </p>
        )}
        {variants.failed && (
          <Button size="sm" variant="outline" className="mt-1" onClick={variants.retry}>
            دریافت دوبارهٔ مدل‌ها
          </Button>
        )}
      </div>
      <FormField
        id={`quantity-${row}`}
        label={`تعداد: ${product.name}`}
        labelClassName="md:sr-only"
      >
        {(control) => (
          <Input
            {...control}
            name={`quantity-${row}`}
            required
            defaultValue="۱"
            inputMode="numeric"
            maxLength={3}
          />
        )}
      </FormField>
      <p className="self-center text-sm">
        <span className="me-1 text-xs text-[var(--admin-color-muted)] md:sr-only">قیمت جاری</span>
        <bdi>{unitPrice == null ? 'تنظیم نشده' : formatAdminToman(unitPrice)}</bdi>
      </p>
      <Button
        size="sm"
        variant="ghost"
        className="justify-self-start self-center text-[var(--admin-color-danger)]"
        aria-label={`حذف ${product.name}`}
        onClick={onRemove}
      >
        حذف
      </Button>
    </li>
  );
}

export function SimulationBasketItems() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<{ row: number; product: CampaignProductOption }[]>([]);
  const next = useRef(0);
  return (
    <section
      aria-labelledby="simulation-items-title"
      className="space-y-3 border-y border-[var(--admin-color-border)] py-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 id="simulation-items-title" className="flex items-center gap-2 font-bold">
          <AdminIcon name="orders" className="size-5 text-[var(--admin-color-info)]" />
          اقلام سبد
        </h3>
        <Dialog open={open} onOpenChange={setOpen}>
          <DialogTrigger asChild>
            <Button size="sm" disabled={items.length >= 20}>
              افزودن محصول
            </Button>
          </DialogTrigger>
          <DialogContent dir="rtl" size="lg" title="افزودن محصول به سبد فرضی">
            <CampaignProductSearch
              endpoint={productOptions}
              initiallyOpen
              onSelect={(_slug, product) => {
                const row = next.current++;
                setItems((current) => [...current, { row, product }]);
                setOpen(false);
              }}
            />
          </DialogContent>
        </Dialog>
      </div>
      {items.length ? (
        <>
          <div
            aria-hidden="true"
            className={`${rowClass} hidden rounded-lg bg-[var(--admin-color-info-soft)] px-3 py-2.5 text-xs font-bold md:grid`}
          >
            <span>نام محصول</span>
            <span>مدل / واریانت</span>
            <span>تعداد</span>
            <span>قیمت جاری</span>
            <span>اقدام</span>
          </div>
          <ul className="space-y-3 md:space-y-0">
            {items.map(({ row, product }) => (
              <BasketItem
                key={row}
                row={row}
                product={product}
                onRemove={() => setItems((current) => current.filter((item) => item.row !== row))}
              />
            ))}
          </ul>
        </>
      ) : (
        <Alert tone="neutral">برای محاسبه، دست‌کم یک محصول به سبد اضافه کنید.</Alert>
      )}
    </section>
  );
}
