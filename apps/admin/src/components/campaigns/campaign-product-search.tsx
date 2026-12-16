'use client';

import Image from 'next/image';
import { useId, useState, type ReactNode } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import {
  useCampaignSelection,
  type CampaignProductOption,
  type CampaignProductOptions,
  type CampaignTaxonomy,
} from '@/lib/campaigns/campaign-selection';
import { formatAdminInteger, formatAdminToman } from '@/lib/presentation/formatters';

const selectClass =
  'min-h-10 w-full min-w-0 rounded-md border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-2 text-sm';

function ProductOption({
  product,
  children,
}: {
  product: CampaignProductOption;
  children?: ReactNode;
}) {
  return (
    <li className="flex flex-wrap items-center gap-2 rounded-lg border border-[var(--admin-color-border)] p-2">
      <span className="relative grid size-12 shrink-0 place-items-center overflow-hidden rounded bg-[var(--admin-color-surface-subtle)] text-[0.6rem]">
        {product.imageUrl ? (
          <Image
            src={product.imageUrl}
            alt={product.imageAlt ?? ''}
            fill
            unoptimized
            sizes="48px"
            className="object-cover"
          />
        ) : (
          <span aria-hidden="true">بدون تصویر</span>
        )}
      </span>
      <div className="min-w-0 flex-1 space-y-1 text-xs [overflow-wrap:anywhere]">
        <strong className="text-sm">{product.name}</strong>
        <p>
          {product.defaultPriceToman == null
            ? 'قیمت پیش‌فرض ثبت نشده'
            : formatAdminToman(product.defaultPriceToman)}
        </p>
        {product.festivalPriceToman != null && (
          <p>پیش‌نمایش قیمت جشنواره {formatAdminToman(product.festivalPriceToman)}</p>
        )}
        <p className="text-[var(--admin-color-muted)]">
          {product.availableQuantity > 0
            ? `موجودی ${formatAdminInteger(product.availableQuantity)}`
            : 'ناموجود'}
          {product.quotaRemaining != null
            ? ` · ماندهٔ سهمیه ${formatAdminInteger(product.quotaRemaining)}`
            : ''}
          {product.categories.length ? ` · ${product.categories.join('، ')}` : ''}
        </p>
        {Boolean(product.variantCount) && (
          <details>
            <summary className="cursor-pointer">
              {formatAdminInteger(product.variantCount ?? 0)} واریانت فعال
            </summary>
            <ul className="mt-1 space-y-1">
              {product.variantPreview?.map(({ sku, name }) => (
                <li key={sku}>
                  {name && `${name} · `}
                  <bdi>{sku}</bdi>
                </li>
              ))}
            </ul>
            {(product.variantCount ?? 0) > (product.variantPreview?.length ?? 0) && (
              <p>نمایش سه واریانت اول</p>
            )}
          </details>
        )}
      </div>
      {children}
    </li>
  );
}

type Props = Readonly<{
  endpoint?: string;
  selected?: readonly string[];
  onSelect?: (slug: string, product: CampaignProductOption) => void;
  onSelectPage?: (products: CampaignProductOption[]) => void;
  onRemove?: (slug: string) => void;
  disabled?: boolean;
  max?: number;
  taxonomy?: CampaignTaxonomy;
  campaignId?: string;
  withinCampaign?: boolean;
  fixedCategory?: string;
  fixedBrand?: string;
  categoryMode?: 'direct' | 'tree';
  initiallyOpen?: boolean;
}>;

export function CampaignProductSearch({
  endpoint = '/api/campaigns/product-options',
  selected = [],
  onSelect,
  onSelectPage,
  onRemove,
  disabled = false,
  max = 50,
  taxonomy,
  campaignId,
  withinCampaign,
  fixedCategory,
  fixedBrand,
  categoryMode = 'tree',
  initiallyOpen = false,
}: Props) {
  const id = useId();
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(1);
  const [searchOpen, setSearchOpen] = useState(
    Boolean(initiallyOpen || fixedCategory || fixedBrand),
  );
  const [category, setCategory] = useState('');
  const [brand, setBrand] = useState('');
  const [stock, setStock] = useState('');
  const [pickedIds, setPickedIds] = useState<Readonly<Record<string, string>>>({});
  const term = query.trim();
  const parameters = new URLSearchParams({ page: String(page), categoryMode });
  for (const [key, value] of Object.entries({
    q: term,
    category: fixedCategory ?? category,
    brand: fixedBrand ?? brand,
    stock,
    campaignId,
    scope: withinCampaign ? 'campaign' : '',
  })) {
    if (value) parameters.set(key, value);
  }
  const results = useCampaignSelection<CampaignProductOptions>(
    searchOpen && term.length !== 1 ? `${endpoint}?${parameters}` : null,
    250,
  );
  const details = useCampaignSelection<CampaignProductOptions>(
    onRemove && selected.length ? endpoint : null,
    0,
    JSON.stringify({ selected, campaignId }),
  );
  const selectedProducts = new Map(details.data?.items.map((product) => [product.slug, product]));
  const selectedIds = new Set(
    selected.map((slug) => selectedProducts.get(slug)?.id ?? pickedIds[slug]),
  );
  const isPicked = (product: CampaignProductOption) =>
    selectedIds.has(product.id) || selected.includes(product.slug);
  const unselectedOnPage = results.data?.items.filter((product) => !isPicked(product)) ?? [];

  return (
    <div className="min-w-0 space-y-3">
      {onRemove && (
        <div className="space-y-2">
          <p className="text-xs font-semibold">
            محصولات انتخاب‌شده ({formatAdminInteger(selected.length)} از {formatAdminInteger(max)})
          </p>
          {details.failed && (
            <Alert tone="danger">
              دریافت جزئیات انتخاب‌ها ممکن نشد.{' '}
              <Button onClick={details.retry} size="sm" variant="outline">
                تلاش دوباره
              </Button>
            </Alert>
          )}
          {selected.length > 0 && (
            <ul
              aria-label="محصولات انتخاب‌شده"
              tabIndex={onSelectPage && selected.length > 4 ? 0 : undefined}
              className={`grid gap-2 sm:grid-cols-2 ${onSelectPage ? 'max-h-64 overflow-y-auto rounded-md outline-none focus-visible:shadow-[var(--admin-focus-ring)]' : ''}`}
            >
              {selected.map((slug) => {
                const product = selectedProducts.get(slug);
                const remove = (
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={disabled}
                    aria-label={`حذف ${product?.name ?? slug}`}
                    onClick={() => onRemove(slug)}
                  >
                    حذف
                  </Button>
                );
                return product ? (
                  <ProductOption key={slug} product={product}>
                    {remove}
                  </ProductOption>
                ) : (
                  <li
                    key={slug}
                    className="flex items-center justify-between gap-2 rounded-lg border p-2 text-xs"
                  >
                    <bdi className="[overflow-wrap:anywhere]">{slug}</bdi>
                    {remove}
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
      {!searchOpen ? (
        <Button variant="outline" disabled={disabled} onClick={() => setSearchOpen(true)}>
          جست‌وجوی محصولات
        </Button>
      ) : (
        <>
          <FormField id={id} label="جست‌وجوی محصول" hint="نام، شناسه، SKU یا اسلاگ را وارد کنید.">
            {(control) => (
              <Input
                {...control}
                type="search"
                value={query}
                maxLength={96}
                disabled={disabled}
                onChange={(event) => {
                  setQuery(event.currentTarget.value);
                  setPage(1);
                }}
                onKeyDown={(event) => {
                  if (event.key === 'Enter' && !event.nativeEvent.isComposing)
                    event.preventDefault();
                }}
              />
            )}
          </FormField>
          <div className="grid gap-2 sm:grid-cols-3">
            {!fixedCategory && taxonomy && (
              <label className="grid gap-1 text-xs">
                دسته
                <Select
                  className={selectClass}
                  value={category}
                  disabled={disabled}
                  onValueChange={(value) => {
                    setCategory(value);
                    setPage(1);
                  }}
                  aria-label="دسته"
                  options={[
                    { value: '', label: 'همهٔ دسته‌ها' },
                    ...taxonomy.categories.map((item) => ({ value: item.slug, label: item.name })),
                  ]}
                />
              </label>
            )}
            {!fixedBrand && taxonomy && (
              <label className="grid gap-1 text-xs">
                برند
                <Select
                  className={selectClass}
                  value={brand}
                  disabled={disabled}
                  onValueChange={(value) => {
                    setBrand(value);
                    setPage(1);
                  }}
                  aria-label="برند"
                  options={[
                    { value: '', label: 'همهٔ برندها' },
                    ...taxonomy.brands.map((item) => ({ value: item.slug, label: item.name })),
                  ]}
                />
              </label>
            )}
            <label className="grid gap-1 text-xs">
              موجودی
              <Select
                className={selectClass}
                value={stock}
                disabled={disabled}
                onValueChange={(value) => {
                  setStock(value);
                  setPage(1);
                }}
                aria-label="موجودی"
                options={[
                  { value: '', label: 'همهٔ وضعیت‌ها' },
                  { value: 'in-stock', label: 'موجود' },
                  { value: 'out-of-stock', label: 'ناموجود' },
                ]}
              />
            </label>
          </div>
          {term.length === 1 && (
            <p className="text-sm" role="status">
              برای جست‌وجو دست‌کم دو نویسه وارد کنید.
            </p>
          )}
          {results.loading && (
            <p className="text-sm" role="status">
              در حال دریافت محصولات…
            </p>
          )}
          {results.failed && (
            <Alert tone="danger">
              دریافت محصولات ممکن نشد.{' '}
              <Button variant="outline" size="sm" onClick={results.retry}>
                تلاش دوباره
              </Button>
            </Alert>
          )}
          {results.data && (
            <>
              {onSelectPage && results.data.items.length > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    disabled ||
                    !unselectedOnPage.length ||
                    selected.length + unselectedOnPage.length > max
                  }
                  onClick={() => {
                    setPickedIds((current) => ({
                      ...current,
                      ...Object.fromEntries(unselectedOnPage.map(({ slug, id }) => [slug, id])),
                    }));
                    onSelectPage(unselectedOnPage);
                  }}
                >
                  انتخاب محصولات این صفحه
                </Button>
              )}
              {results.data.items.length === 0 ? (
                <p role="status" className="text-sm">
                  محصولی با این شرایط پیدا نشد.
                </p>
              ) : (
                <ul aria-label="نتایج جست‌وجوی محصول" className="grid gap-2 sm:grid-cols-2">
                  {results.data.items.map((product) => (
                    <ProductOption key={product.id} product={product}>
                      {onSelect && (
                        <Button
                          size="sm"
                          variant="outline"
                          aria-label={`انتخاب ${product.name}`}
                          disabled={disabled || isPicked(product) || selected.length >= max}
                          onClick={() => {
                            setPickedIds((current) => ({ ...current, [product.slug]: product.id }));
                            onSelect(product.slug, product);
                          }}
                        >
                          {isPicked(product) ? 'انتخاب‌شده' : 'انتخاب'}
                        </Button>
                      )}
                    </ProductOption>
                  ))}
                </ul>
              )}
              {(page > 1 || results.data.hasMore) && (
                <nav aria-label="صفحه‌بندی محصولات" className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disabled || page === 1}
                    onClick={() => setPage(page - 1)}
                  >
                    صفحهٔ قبل
                  </Button>
                  <span className="text-xs">صفحهٔ {formatAdminInteger(page)}</span>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={disabled || !results.data.hasMore || page >= 1000}
                    onClick={() => setPage(page + 1)}
                  >
                    صفحهٔ بعد
                  </Button>
                </nav>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
