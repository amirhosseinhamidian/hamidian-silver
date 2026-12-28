'use client';

import type { components } from '@hamidian/contracts';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import { campaignIntMax, percentageBps } from '@/lib/campaigns/campaign-form';
import {
  addCampaignSelection,
  useCampaignSelection,
  type CampaignTaxonomy,
} from '@/lib/campaigns/campaign-selection';
import { formatAdminToman, parseAdminWholeToman } from '@/lib/presentation/formatters';
import { CampaignPricePreviewTable } from './campaign-product-price-preview';
import { CampaignProductSearch } from './campaign-product-search';

type Price = components['schemas']['PromotionSpecialPriceDto'];
type Result = components['schemas']['CampaignBatchPriceResultDto'];
type Adjustment = components['schemas']['PromotionPriceAdjustmentDto'];
type Rule = components['schemas']['SavePromotionDto'];
const productLimit = 12;
const priceLimit = 500;
const money = (value: number | null | undefined) => (value == null ? '—' : formatAdminToman(value));

export function CampaignDraftPrices({
  campaignId,
  kind,
  taxonomy,
  prices,
  readDraft,
  onChange,
  disabled,
  canWriteBasePrice = false,
}: {
  campaignId: string;
  kind: Rule['kind'];
  taxonomy?: CampaignTaxonomy;
  prices: Price[];
  readDraft: (reportError: boolean, prices?: Price[]) => Rule | undefined;
  onChange: (prices: Price[]) => void;
  disabled: boolean;
  canWriteBasePrice?: boolean;
}) {
  const fieldId = useId();
  const [selected, setSelected] = useState<string[]>([]);
  const [adjustmentKind, setAdjustmentKind] = useState<Adjustment['kind']>('PERCENT');
  const [amount, setAmount] = useState('');
  const [result, setResult] = useState<{ data: Result; source: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [applied, setApplied] = useState(false);
  const endpoint = `/api/promotions/${campaignId}/price-preview`;
  const metadata = useCampaignSelection<Result>(
    selected.length ? endpoint : null,
    120,
    JSON.stringify({ productSlugs: selected }),
  );
  const fixed = kind === 'FIXED_PRICE';

  function chooseProducts(products: string[]) {
    setSelected(products);
    setResult(null);
    setError(null);
    setApplied(false);
  }

  async function preview(adjustment?: Adjustment) {
    if (busy || !selected.length) return;
    const draft = readDraft(true);
    if (!draft) return;
    setResult(null);
    setError(null);
    setApplied(false);
    setBusy(true);
    try {
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          productSlugs: selected,
          draft,
          ...(adjustment ? { adjustment } : {}),
        }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      setResult({ data: (await response.json()) as Result, source: JSON.stringify(draft) });
    } catch {
      setError('محاسبهٔ پیش‌نمایش ممکن نشد. دوباره تلاش کنید.');
    } finally {
      setBusy(false);
    }
  }

  function previewGroup() {
    const value =
      adjustmentKind === 'PERCENT' ? percentageBps(amount) : parseAdminWholeToman(amount);
    if (!value || value < 1 || value > (adjustmentKind === 'PERCENT' ? 5_000 : campaignIntMax)) {
      setError(
        adjustmentKind === 'PERCENT'
          ? 'درصد گروهی را بین ۰٫۰۱ تا ۵۰ وارد کنید.'
          : 'مبلغ گروهی را به تومان و به‌صورت عدد صحیح مثبت وارد کنید.',
      );
      return;
    }
    void preview({ kind: adjustmentKind, value });
  }

  function applyGroup() {
    const proposed = result?.data.specialPrices;
    if (!proposed || !result) return;
    if (JSON.stringify(readDraft(false)) !== result.source) {
      setResult(null);
      setError('قانون تغییر کرده است. پیش‌نمایش گروهی را دوباره بگیرید.');
      return;
    }
    onChange(proposed);
    setResult({ ...result, data: { items: result.data.items } });
    setApplied(true);
  }

  function setPrice(
    productId: string,
    variantId: string | null,
    priceToman: number | null | undefined,
  ) {
    const remaining = prices.filter(
      (item) => item.productId !== productId || (item.variantId ?? null) !== variantId,
    );
    onChange(
      priceToman === undefined ? remaining : [...remaining, { productId, variantId, priceToman }],
    );
    setResult(null);
    setApplied(false);
  }

  return (
    <section className="min-w-0 space-y-4 sm:col-span-2" aria-labelledby={`${fieldId}-title`}>
      <h3 id={`${fieldId}-title`} className="font-semibold">
        {fixed ? 'قیمت ویژهٔ محصول و واریانت‌ها' : 'پیش‌نمایش گروهی قانون'}
      </h3>
      <CampaignProductSearch
        campaignId={campaignId}
        taxonomy={taxonomy}
        selected={selected}
        max={productLimit}
        disabled={disabled || busy}
        onSelect={(slug) => chooseProducts(addCampaignSelection(selected, slug, productLimit))}
        onSelectPage={(page) => chooseProducts([...selected, ...page.map(({ slug }) => slug)])}
        onRemove={(slug) => chooseProducts(selected.filter((item) => item !== slug))}
      />
      {metadata.loading && (
        <p role="status" className="text-sm">
          در حال دریافت قیمت‌های کاتالوگ…
        </p>
      )}
      {metadata.failed && (
        <Alert
          tone="danger"
          action={
            <Button size="sm" variant="outline" onClick={metadata.retry}>
              تلاش دوباره
            </Button>
          }
        >
          دریافت قیمت‌های کاتالوگ ممکن نشد.
        </Alert>
      )}
      {fixed &&
        metadata.data?.items.map((item) => {
          if (!item.productId) return null;
          const productId = item.productId;
          const activeVariants = item.prices.filter(
            ({ variantId, active }) => variantId && active,
          ).length;
          return (
            <fieldset key={productId} className="min-w-0 space-y-3 rounded-lg border p-3">
              <legend className="break-words px-1 text-sm font-semibold">{item.name}</legend>
              {item.prices
                .filter(({ active, variantId }) => active && (!variantId || activeVariants > 1))
                .map((row) => {
                  const entry = prices.find(
                    (price) =>
                      price.productId === productId && (price.variantId ?? null) === row.variantId,
                  );
                  const id = `${fieldId}-${productId}-${row.variantId ?? 'default'}`;
                  const invalid =
                    entry?.priceToman != null &&
                    (entry.priceToman < 1 || entry.priceToman > (row.regularToman ?? 0));
                  const locked = disabled || busy || (!entry && prices.length >= priceLimit);
                  return (
                    <div
                      key={id}
                      className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_auto]"
                    >
                      <FormField
                        id={id}
                        label={`${item.name} · ${row.label}`}
                        hint={`پایه ${money(row.campaignBasePriceToman)} · عادی ${money(row.regularToman)}`}
                        error={
                          invalid ? 'قیمت باید مثبت و حداکثر برابر قیمت عادی باشد.' : undefined
                        }
                      >
                        {(control) => (
                          <MoneyInput
                            {...control}
                            wholeToman
                            value={entry?.priceToman ?? ''}
                            disabled={locked || entry?.priceToman === null}
                            onChange={(event) =>
                              setPrice(
                                productId,
                                row.variantId,
                                parseAdminWholeToman(event.currentTarget.value) ?? undefined,
                              )
                            }
                          />
                        )}
                      </FormField>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={locked}
                        onClick={() =>
                          setPrice(
                            productId,
                            row.variantId,
                            entry?.priceToman === null ? undefined : null,
                          )
                        }
                      >
                        {entry?.priceToman === null ? 'لغو خروج' : 'خروج از تخفیف'}
                      </Button>
                    </div>
                  );
                })}
            </fieldset>
          );
        })}
      {selected.length > 0 && (
        <div className="space-y-3 rounded-lg border p-3">
          {fixed && (
            <div className="grid gap-3 sm:grid-cols-2">
              <FormField id={`${fieldId}-adjustment`} label="روش محاسبهٔ گروهی">
                {(control) => (
                  <Select
                    {...control}
                    disabled={disabled || busy}
                    value={adjustmentKind}
                    options={[
                      { value: 'PERCENT', label: 'درصد از قیمت پایه' },
                      { value: 'FIXED', label: 'کسر مبلغ از قیمت پایه' },
                    ]}
                    onValueChange={(value) => {
                      if (value !== 'PERCENT' && value !== 'FIXED') return;
                      setAdjustmentKind(value);
                      setAmount('');
                      setResult(null);
                    }}
                  />
                )}
              </FormField>
              <FormField
                id={`${fieldId}-value`}
                label={adjustmentKind === 'PERCENT' ? 'درصد گروهی' : 'مبلغ گروهی (تومان)'}
              >
                {(control) =>
                  adjustmentKind === 'PERCENT' ? (
                    <Input
                      {...control}
                      inputMode="decimal"
                      disabled={disabled || busy}
                      value={amount}
                      onChange={(event) => {
                        setAmount(event.currentTarget.value);
                        setResult(null);
                      }}
                    />
                  ) : (
                    <MoneyInput
                      {...control}
                      wholeToman
                      disabled={disabled || busy}
                      value={amount}
                      onChange={(event) => {
                        setAmount(event.currentTarget.value);
                        setResult(null);
                      }}
                    />
                  )
                }
              </FormField>
              <p className="text-xs text-[var(--admin-color-muted)] sm:col-span-2">
                محاسبه برای همهٔ ردیف‌های فعال محصولات انتخاب‌شده انجام می‌شود. ردیف‌های خارج‌شده از
                تخفیف حفظ می‌شوند.
              </p>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <Button
              variant="outline"
              loading={busy}
              disabled={disabled}
              onClick={() => void preview()}
            >
              پیش‌نمایش قانون فعلی فرم
            </Button>
            {fixed && (
              <Button variant="outline" disabled={disabled || busy} onClick={previewGroup}>
                محاسبهٔ قیمت گروهی
              </Button>
            )}
            {result?.data.specialPrices && (
              <Button disabled={disabled || busy} onClick={applyGroup}>
                اعمال قیمت‌ها در فرم
              </Button>
            )}
          </div>
        </div>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      {applied && (
        <p role="status" className="text-sm">
          قیمت‌ها به فرم اضافه شدند. برای ثبت، قانون را ذخیره کنید.
        </p>
      )}
      {result && (
        <section className="min-w-0 space-y-3" aria-label="نتیجهٔ پیش‌نمایش قیمت">
          <p className="text-sm text-[var(--admin-color-muted)]">
            هر ردیف قیمت یک واحد را نشان می‌دهد. قیمت‌های مشروط پس از بررسی شرایط سبد و مشتری مشخص
            می‌شوند.
          </p>
          {result.data.items.map((item) => (
            <CampaignPricePreviewTable
              key={item.slug}
              preview={item}
              draft
              onBasePriceSaved={
                canWriteBasePrice && item.inScope
                  ? () => {
                      metadata.retry();
                      void preview();
                    }
                  : undefined
              }
            />
          ))}
        </section>
      )}
    </section>
  );
}
