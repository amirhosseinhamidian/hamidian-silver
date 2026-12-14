'use client';

import type { components } from '@hamidian/contracts';
import { useId, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { MoneyInput } from '@/components/ui/money-input';
import type { CampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import { formatAdminToman, parseAdminWholeToman } from '@/lib/presentation/formatters';
import { CampaignProductSearch } from './campaign-product-search';

type Price = components['schemas']['PromotionSpecialPriceDto'];
type Preview = components['schemas']['CampaignProductPricePreviewDto'];

export function CampaignSpecialPrices({
  campaignId,
  taxonomy,
  prices,
  onChange,
  disabled,
}: {
  campaignId: string;
  taxonomy?: CampaignTaxonomy;
  prices: Price[];
  onChange: (prices: Price[]) => void;
  disabled: boolean;
}) {
  const fieldId = useId();
  const [preview, setPreview] = useState<(Preview & { productId: string }) | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(false);

  async function selectProduct(slug: string) {
    setLoading(true);
    setError(false);
    setPreview(null);
    try {
      const query = new URLSearchParams({ slug });
      const response = await fetch(`/api/promotions/${campaignId}/product-preview?${query}`);
      if (!response.ok) throw new Error('Could not load special price targets.');
      const product = (await response.json()) as Preview;
      if (!product.productId) throw new Error('The product identifier is missing.');
      setPreview({ ...product, productId: product.productId });
    } catch {
      setError(true);
    } finally {
      setLoading(false);
    }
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
  }

  const activeVariants =
    preview?.prices.filter(({ variantId, active }) => variantId && active).length ?? 0;
  return (
    <section className="space-y-3 sm:col-span-2" aria-labelledby={`${fieldId}-title`}>
      <h3 id={`${fieldId}-title`} className="font-semibold">
        قیمت ویژهٔ محصول و واریانت‌ها
      </h3>
      <CampaignProductSearch
        campaignId={campaignId}
        taxonomy={taxonomy}
        disabled={disabled || loading}
        onSelect={(slug) => void selectProduct(slug)}
      />
      {loading && (
        <p role="status" className="text-sm">
          در حال دریافت قیمت‌ها…
        </p>
      )}
      {error && <Alert tone="danger">دریافت قیمت‌های محصول ممکن نشد.</Alert>}
      {preview && (
        <div className="space-y-3">
          <p className="text-sm font-semibold">{preview.name}</p>
          {preview.prices
            .filter(({ active, variantId }) => active && (!variantId || activeVariants > 1))
            .map((row) => {
              const entry = prices.find(
                (price) =>
                  price.productId === preview.productId &&
                  (price.variantId ?? null) === row.variantId,
              );
              const id = `${fieldId}-${row.variantId ?? 'default'}`;
              return (
                <div key={id} className="flex flex-wrap items-start gap-3">
                  <label htmlFor={id} className="min-w-36 space-y-1 text-sm">
                    <span className="block">{row.label}</span>
                    {row.regularToman !== null && (
                      <span className="block text-xs text-[var(--admin-color-muted)]">
                        عادی {formatAdminToman(row.regularToman)}
                      </span>
                    )}
                  </label>
                  <MoneyInput
                    id={id}
                    wholeToman
                    value={entry?.priceToman ?? ''}
                    disabled={
                      disabled || entry?.priceToman === null || (!entry && prices.length >= 500)
                    }
                    onChange={(event) =>
                      setPrice(
                        preview.productId,
                        row.variantId,
                        parseAdminWholeToman(event.currentTarget.value) ?? undefined,
                      )
                    }
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={disabled || (!entry && prices.length >= 500)}
                    onClick={() =>
                      setPrice(
                        preview.productId,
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
        </div>
      )}
    </section>
  );
}
