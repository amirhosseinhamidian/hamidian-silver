'use client';

import type { components } from '@hamidian/contracts';
import { useState } from 'react';
import { CampaignProductSearch } from '@/components/campaigns/campaign-product-search';
import { Alert } from '@/components/ui/alert';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import { formatAdminToman, toPersianDigits } from '@/lib/presentation/formatters';

type Preview = components['schemas']['CampaignProductPricePreviewDto'];
const reasons: Record<
  components['schemas']['CatalogCampaignOfferDto']['conditions'][number],
  string
> = {
  COUPON: 'کد تخفیف',
  CUSTOMER: 'شرایط مشتری',
  MINIMUM: 'حداقل خرید',
  ORDER_AMOUNT: 'مبلغ سفارش',
  BUNDLE: 'ترکیب بسته',
  SHIPPING: 'شرایط ارسال',
};
const cell = 'border-b border-[var(--admin-color-border)] px-3 py-2 text-start';
const money = (amount: number | null) => (amount === null ? '—' : formatAdminToman(amount));
const specialPriceLabels = {
  MISSING: 'قیمت ویژه تعیین نشده',
  EXCLUDED: 'خارج از تخفیف',
  INVALID: 'قیمت ویژه نیازمند بازبینی',
  VALID: 'قیمت ویژه ثبت شده',
};

export function CampaignProductPricePreview({ campaignId }: { campaignId: string }) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const taxonomy = useCampaignTaxonomy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function selectProduct(slug: string) {
    setBusy(true);
    setPreview(null);
    setError(false);
    try {
      const query = new URLSearchParams({ slug });
      const response = await fetch(`/api/promotions/${campaignId}/product-preview?${query}`);
      if (!response.ok) throw new Error('Could not load campaign product prices.');
      setPreview((await response.json()) as Preview);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card
      title="پیش‌نمایش قیمت محصول و واریانت‌ها"
      description="قیمت هر واحد بر اساس قانون ذخیره‌شدهٔ همین کمپین محاسبه می‌شود."
    >
      <div className="space-y-4">
        <CampaignProductSearch
          campaignId={campaignId}
          taxonomy={taxonomy.data}
          disabled={busy}
          onSelect={(slug) => void selectProduct(slug)}
        />
        {busy && (
          <p role="status" className="text-sm">
            در حال محاسبهٔ قیمت‌ها…
          </p>
        )}
        {error && <Alert tone="danger">دریافت پیش‌نمایش قیمت ممکن نشد.</Alert>}
        {preview && <CampaignPricePreviewTable preview={preview} />}
      </div>
    </Card>
  );
}

const percent = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 2 });

export function CampaignPricePreviewTable({
  preview,
  draft = false,
}: {
  preview: Preview;
  draft?: boolean;
}) {
  const showBase = preview.prices.some(
    ({ campaignBasePriceToman }) => campaignBasePriceToman !== undefined,
  );
  const showSpecialPrice = preview.prices.some(
    ({ specialPriceStatus }) => specialPriceStatus !== undefined,
  );

  return (
    <TableScrollRegion label="جدول پیش‌نمایش قیمت کمپین">
      <table className="w-full min-w-[36rem] text-sm">
        <caption className="mb-2 text-start font-semibold">{preview.name}</caption>
        <thead>
          <tr>
            {[
              'قیمت یا واریانت',
              'قیمت عادی',
              ...(showBase ? ['قیمت پایه'] : []),
              ...(showSpecialPrice ? [draft ? 'قیمت ویژهٔ پیشنهادی' : 'قیمت ویژهٔ ثبت‌شده'] : []),
              'تخفیف',
              'قیمت نهایی',
              ...(showBase ? ['درصد از قیمت پایه'] : []),
            ].map((label) => (
              <th scope="col" className={cell} key={label}>
                {label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.prices.map(
            ({
              variantId,
              label,
              active,
              regularToman,
              offer,
              campaignBasePriceToman,
              specialPriceStatus,
              specialPriceToman,
            }) => (
              <tr key={variantId ?? 'default'}>
                <th scope="row" className={cell}>
                  {label}
                  {active ? '' : ' (غیرفعال)'}
                </th>
                <td className={cell}>{money(regularToman)}</td>
                {showBase && <td className={cell}>{money(campaignBasePriceToman ?? null)}</td>}
                {showSpecialPrice && <td className={cell}>{money(specialPriceToman ?? null)}</td>}
                <td className={cell}>
                  {offer?.price
                    ? `${money(offer.price.discountToman)} (${toPersianDigits(String(offer.price.discountPercent).replace('.', '٫'))}٪)`
                    : offer?.conditions
                        .map((condition) =>
                          condition === 'MINIMUM' && offer.minimumToman
                            ? `${reasons.MINIMUM} ${money(offer.minimumToman)}`
                            : reasons[condition],
                        )
                        .join('، ') ||
                      (specialPriceStatus === 'VALID' &&
                      specialPriceToman != null &&
                      regularToman != null &&
                      specialPriceToman < regularToman
                        ? 'قیمت ویژه در این پیش‌نمایش اعمال نشد'
                        : specialPriceStatus && specialPriceLabels[specialPriceStatus]) ||
                      '—'}
                </td>
                <td className={cell}>
                  {offer && !offer.price
                    ? 'مشروط'
                    : money(offer?.price?.finalToman ?? (offer ? null : regularToman))}
                </td>
                {showBase && (
                  <td className={cell}>
                    {offer?.price && campaignBasePriceToman
                      ? percent.format(
                          (campaignBasePriceToman - offer.price.finalToman) /
                            campaignBasePriceToman,
                        )
                      : '—'}
                  </td>
                )}
              </tr>
            ),
          )}
        </tbody>
      </table>
    </TableScrollRegion>
  );
}
