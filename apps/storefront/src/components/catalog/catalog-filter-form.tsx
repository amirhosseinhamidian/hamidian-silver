'use client';

import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { FiChevronDown } from 'react-icons/fi';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import {
  catalogFacetQuery,
  catalogFacetRanges,
  catalogSearchParamsFromEntries,
  readCatalogFacetFilters,
  withAppliedCatalogDimensions,
  type CatalogFacetFilters,
  type CatalogFacetScope,
  type CatalogListing,
  type PublicCatalogFacets,
} from '@/lib/catalog/catalog-filter-state';
import { cn } from '@/lib/ui/cn';
import { CatalogPriceFilter } from './catalog-price-filter';

type Option = PublicCatalogFacets['brands'][number];
type Range = PublicCatalogFacets['priceToman'];

type CatalogFilterFormProps = Readonly<{
  path: string;
  filters: CatalogFacetFilters;
  facets: PublicCatalogFacets;
  scope?: CatalogFacetScope;
  idPrefix: string;
  className?: string;
  onApply: (filters: CatalogFacetFilters) => void;
}>;

const number = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 3 });
const visibleOptionCount = 4;
const section = 'grid min-w-0 gap-4 border-b border-[var(--sf-color-border)] pt-4 pb-5';

function FilterSection({
  id,
  title,
  children,
}: {
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div role="group" aria-labelledby={id} className={section}>
      <h3 id={id} className="text-sm font-medium">
        {title}
      </h3>
      {children}
    </div>
  );
}

function FilterChoices({
  name,
  title,
  options,
  selected,
  single,
  expanded,
  onToggle,
  idPrefix,
  fallbackLabel = (value) => value,
}: Readonly<{
  name: string;
  title: string;
  options: readonly Option[];
  selected: readonly string[];
  single?: boolean;
  expanded: boolean;
  onToggle: () => void;
  idPrefix: string;
  fallbackLabel?: (value: string) => string;
}>) {
  const choices = [...options];
  for (const value of selected) {
    if (!choices.some((choice) => choice.value === value))
      choices.push({ value, label: fallbackLabel(value), count: 0 });
  }
  if (!choices.length) return null;

  const visible = choices.filter(
    ({ value }, index) => index < visibleOptionCount || selected.includes(value),
  );
  const remaining = choices.filter((choice) => !visible.includes(choice));
  const moreId = `${idPrefix}-${name}-more`;
  const render = ({ value, label, count }: Option) => (
    <label key={value} className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
      <input
        type={single ? 'radio' : 'checkbox'}
        name={name}
        value={value}
        defaultChecked={selected.includes(value)}
        className="size-4 shrink-0 accent-[var(--sf-color-ink)]"
      />
      <span className="min-w-0 flex-1 break-words">{label}</span>
      <span className="text-xs tabular-nums text-[var(--sf-color-muted)]" aria-hidden="true">
        {number.format(count)}
      </span>
      <span className="sr-only">، {number.format(count)} محصول</span>
    </label>
  );
  return (
    <FilterSection id={`${idPrefix}-${name}-heading`} title={title}>
      <div className="grid gap-1">
        {single ? (
          <label className="flex min-h-8 cursor-pointer items-center gap-2.5 text-sm">
            <input
              type="radio"
              name={name}
              value=""
              defaultChecked={!selected.length}
              className="size-4 accent-[var(--sf-color-ink)]"
            />
            همه
          </label>
        ) : null}
        {visible.map(render)}
        {remaining.length ? (
          <>
            <div id={moreId} hidden={!expanded} className={expanded ? 'grid gap-1' : 'hidden'}>
              {remaining.map(render)}
            </div>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={moreId}
              onClick={onToggle}
              className="flex min-h-9 items-center gap-2 text-xs font-medium text-[var(--sf-color-muted)]"
            >
              <FiChevronDown
                aria-hidden="true"
                className={expanded ? 'rotate-180' : undefined}
                size={16}
              />
              {expanded ? 'نمایش کمتر' : `نمایش ${number.format(remaining.length)} مورد بیشتر`}
            </button>
          </>
        ) : null}
      </div>
    </FilterSection>
  );
}

function FilterRange({
  label,
  minName,
  maxName,
  min,
  max,
  range,
  idPrefix,
}: Readonly<{
  label: string;
  minName: string;
  maxName: string;
  min?: number;
  max?: number;
  range: Range;
  idPrefix: string;
}>) {
  if (!range && min === undefined && max === undefined) return null;
  return (
    <FilterSection id={`${idPrefix}-${minName}-heading`} title={label}>
      <div className="grid grid-cols-2 gap-2">
        {[
          { name: minName, title: 'حداقل', value: min, hint: range?.min },
          { name: maxName, title: 'حداکثر', value: max, hint: range?.max },
        ].map(({ name, title, value, hint }) => (
          <label
            key={name}
            htmlFor={`${idPrefix}-${name}`}
            className="grid min-w-0 gap-1 text-xs text-[var(--sf-color-muted)]"
          >
            {title}
            <Input
              id={`${idPrefix}-${name}`}
              name={name}
              aria-label={`${title} ${label}`}
              inputMode="decimal"
              dir="ltr"
              maxLength={20}
              defaultValue={value === undefined ? '' : number.format(value)}
              placeholder={hint === undefined ? undefined : number.format(hint)}
              className="px-2 text-right"
            />
          </label>
        ))}
      </div>
    </FilterSection>
  );
}

export function CatalogFilterForm({
  path,
  filters,
  facets,
  scope,
  idPrefix,
  className,
  onApply,
}: CatalogFilterFormProps) {
  const [expandedGroup, setExpandedGroup] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dimensionDraft, setDimensionDraft] = useState<{
    listing: CatalogListing;
    filters: CatalogFacetFilters;
  } | null>(null);
  const [categoryDraft, setCategoryDraft] = useState<string[] | null>(null);
  const [previewPending, setPreviewPending] = useState(false);
  const preview = useRef<AbortController | null>(null);
  useEffect(() => () => preview.current?.abort(), []);
  const query = catalogFacetQuery(filters);
  const dimensionFilters = dimensionDraft?.filters ?? filters;
  const activeFacets = dimensionDraft?.listing.facets ?? facets;
  const hasCategory = Boolean(scope?.category || (categoryDraft ?? query.categories)?.length);
  const categories = facets.categories.filter(
    ({ value }) => value !== scope?.category || query.categories?.includes(value),
  );
  const brands = scope?.brand ? [] : facets.brands;
  const choiceProps = (name: string) => ({
    name,
    idPrefix,
    expanded: name === expandedGroup,
    onToggle: () => setExpandedGroup((current) => (current === name ? null : name)),
  });
  const attributeCodes = new Set([
    ...facets.attributes.map(({ code }) => code),
    ...(filters.attributes ?? []).map(({ code }) => code),
  ]);

  async function previewCategories(form: HTMLFormElement) {
    const data = new FormData(form);
    const selected = data.getAll('category').map(String).sort();
    const pending = preview.current;
    pending?.abort();
    setCategoryDraft(selected);
    const controller = new AbortController();
    preview.current = controller;
    setPreviewPending(true);
    const params = new URLSearchParams();
    for (const [name, value] of data) {
      if (typeof value === 'string') params.append(name, value);
    }
    // Keep active general filters in the preview, but exclude the price's own restrictions.
    params.delete('minPriceToman');
    params.delete('maxPriceToman');
    params.set('previewCategories', '1');
    if (scope?.category) params.set('scopeCategory', scope.category);
    if (scope?.brand) params.set('scopeBrand', scope.brand);
    try {
      const response = await fetch('/api/catalog/facets?' + params, { signal: controller.signal });
      if (!response.ok) return;
      const listing = (await response.json()) as CatalogListing;
      if (controller.signal.aborted) return;
      const draftFilters = readCatalogFacetFilters(catalogSearchParamsFromEntries(data)).filters;
      setDimensionDraft({
        listing,
        filters: withAppliedCatalogDimensions(draftFilters, listing.appliedDimensions, scope),
      });
    } catch {
      // The listing request applies the same validation when filters are submitted.
    } finally {
      if (!controller.signal.aborted) setPreviewPending(false);
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const selectedAttributes = new Set(
      Array.from(data.entries()).flatMap(([key, value]) => {
        const code = /^(?:attr|min|max):(.+)$/.exec(key)?.[1];
        return code && typeof value === 'string' && value.trim() ? [code] : [];
      }),
    );
    if (
      selectedAttributes.size > 8 ||
      [...new Set(data.keys())].some((key) => data.getAll(key).length > 16)
    ) {
      setError('حداکثر ۸ ویژگی و ۱۶ گزینه برای هر گروه قابل انتخاب است.');
      return;
    }
    const params = catalogSearchParamsFromEntries(data);
    const result = readCatalogFacetFilters(params);
    if (result.invalidRange) {
      setError('بازه‌ها را با عدد معتبر وارد کنید. حداقل باید از حداکثر بیشتر نباشد.');
      return;
    }
    setError(null);
    const next = withAppliedCatalogDimensions(result.filters, undefined, scope);
    onApply(
      next.lengthsMm?.length ? { ...next, minLengthMm: undefined, maxLengthMm: undefined } : next,
    );
  }

  return (
    <form
      action={path}
      method="get"
      onSubmit={submit}
      onChange={(event) => {
        if (event.target instanceof HTMLInputElement && event.target.name === 'category')
          void previewCategories(event.currentTarget);
      }}
      className={cn('flex min-h-0 flex-col overflow-hidden', className)}
    >
      {filters.sort !== 'newest' ? <input type="hidden" name="sort" value={filters.sort} /> : null}
      {filters.country ? <input type="hidden" name="country" value={filters.country} /> : null}
      <div className="min-h-0 flex-1 touch-pan-y overflow-y-auto overscroll-y-contain pe-2">
        <label htmlFor={`${idPrefix}-search`} className={cn(section, 'pt-0 text-sm font-medium')}>
          جستجو
          <Input
            id={`${idPrefix}-search`}
            name="q"
            type="search"
            defaultValue={filters.q ?? ''}
            maxLength={100}
            placeholder="نام محصول…"
          />
        </label>
        <FilterChoices
          {...choiceProps('category')}
          title="دسته‌بندی"
          options={categories}
          selected={query.categories ?? []}
        />
        <FilterChoices
          {...choiceProps('brand')}
          title="برند"
          options={brands}
          selected={query.brands ?? []}
        />
        <FilterChoices
          {...choiceProps('availability')}
          title="موجودی"
          options={facets.availability}
          selected={query.availability ? [query.availability] : []}
          single
        />
        {hasCategory && (
          <div
            key={dimensionDraft ? (dimensionDraft.filters.categories ?? []).join(',') : 'initial'}
            aria-busy={previewPending}
          >
            <FilterChoices
              {...choiceProps('size')}
              title="سایز"
              options={activeFacets.sizes}
              selected={dimensionFilters.sizeIds ?? []}
            />
            <FilterChoices
              {...choiceProps('length')}
              title="طول (سانتی‌متر)"
              options={(activeFacets.lengths ?? []).map((option) => ({
                ...option,
                label: number.format(Number(option.value) / 10),
              }))}
              selected={(dimensionFilters.lengthsMm ?? []).map(String)}
              fallbackLabel={(value) => number.format(Number(value) / 10)}
            />
            {(dimensionFilters.minLengthMm !== undefined ||
              dimensionFilters.maxLengthMm !== undefined) && (
              <>
                <input
                  type="hidden"
                  name="minLengthMm"
                  value={dimensionFilters.minLengthMm ?? ''}
                />
                <input
                  type="hidden"
                  name="maxLengthMm"
                  value={dimensionFilters.maxLengthMm ?? ''}
                />
              </>
            )}
          </div>
        )}
        <div hidden={!activeFacets.priceToman}>
          <FilterSection id={`${idPrefix}-price-heading`} title="قیمت (تومان)">
            <CatalogPriceFilter
              idPrefix={idPrefix}
              range={activeFacets.priceToman}
              min={query.minPriceToman}
              max={query.maxPriceToman}
            />
          </FilterSection>
        </div>
        {catalogFacetRanges
          .filter(({ facet }) => facet === 'weightGrams')
          .map(({ facet, min, max, label }) => (
            <FilterRange
              key={facet}
              label={label}
              minName={min}
              maxName={max}
              min={query[min]}
              max={query[max]}
              range={facets[facet]}
              idPrefix={idPrefix}
            />
          ))}
        {[...attributeCodes].map((code) => {
          const facet = facets.attributes.find((item) => item.code === code);
          const chosen = filters.attributes?.find((item) => item.code === code);
          const label = facet?.label ?? code;
          return facet?.range || chosen?.min !== undefined || chosen?.max !== undefined ? (
            <FilterRange
              key={code}
              label={label}
              minName={`min:${code}`}
              maxName={`max:${code}`}
              min={chosen?.min}
              max={chosen?.max}
              range={facet?.range ?? null}
              idPrefix={idPrefix}
            />
          ) : (
            <FilterChoices
              key={code}
              {...choiceProps(`attr:${code}`)}
              title={label}
              options={facet?.options ?? []}
              selected={chosen?.values ?? []}
            />
          );
        })}
      </div>
      <div className="shrink-0 border-t border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] pt-4">
        {error ? (
          <p role="alert" className="mb-3 text-sm text-[var(--sf-color-ink)]">
            {error}
          </p>
        ) : null}
        <Button type="submit" className="w-full">
          اعمال فیلترها
        </Button>
      </div>
    </form>
  );
}
