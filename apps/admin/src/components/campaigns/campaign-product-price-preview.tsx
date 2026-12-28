'use client';

import type { components } from '@hamidian/contracts';
import { useId, useState } from 'react';
import { CampaignProductSearch } from '@/components/campaigns/campaign-product-search';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { campaignError } from '@/lib/campaigns/campaign-api-errors';
import { campaignIntMax } from '@/lib/campaigns/campaign-form';
import { useCampaignTaxonomy } from '@/lib/campaigns/campaign-selection';
import {
  formatAdminToman,
  parseAdminWholeToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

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

export function CampaignProductPricePreview({
  campaignId,
  canWriteBasePrice = false,
}: {
  campaignId: string;
  canWriteBasePrice?: boolean;
}) {
  const [preview, setPreview] = useState<Preview | null>(null);
  const [selectedSlug, setSelectedSlug] = useState('');
  const taxonomy = useCampaignTaxonomy();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function selectProduct(slug: string) {
    setSelectedSlug(slug);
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
        {preview && (
          <CampaignPricePreviewTable
            preview={preview}
            onBasePriceSaved={
              canWriteBasePrice ? () => void selectProduct(selectedSlug) : undefined
            }
          />
        )}
      </div>
    </Card>
  );
}

const percent = new Intl.NumberFormat('fa-IR', { style: 'percent', maximumFractionDigits: 2 });

function CampaignBasePriceEditor({
  productId,
  variantId,
  label,
  base,
  minimum,
  onSaved,
}: {
  productId: string;
  variantId: string | null;
  label: string;
  base: number | null;
  minimum: number;
  onSaved: () => void;
}) {
  const id = useId();
  const [amount, setAmount] = useState(String(minimum));
  const [reason, setReason] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');

  async function save() {
    const baseToman = parseAdminWholeToman(amount);
    if (pending) return;
    if (baseToman == null || baseToman < minimum || baseToman > campaignIntMax || !reason.trim()) {
      setError('قیمت پایه باید دست‌کم برابر قیمت عادی باشد و ثبت دلیل الزامی است.');
      return;
    }
    setPending(true);
    setError('');
    try {
      const response = await fetch(`/api/pricing/products/${productId}/campaign-base-price`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(variantId ? { variantId } : {}),
          baseToman,
          expectedBaseToman: base,
          reason: reason.trim(),
        }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      onSaved();
    } catch {
      setError('ثبت قیمت پایه ممکن نشد. دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  }

  return (
    <details className="mt-1 min-w-40 space-y-2">
      <summary className="cursor-pointer font-semibold">ثبت قیمت پایه</summary>
      <FormField id={`${id}-amount`} label={`قیمت پایهٔ ${label}`}>
        {(control) => (
          <MoneyInput
            {...control}
            wholeToman
            value={amount}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            onChange={(event) => setAmount(event.currentTarget.value)}
          />
        )}
      </FormField>
      <FormField id={`${id}-reason`} label="دلیل ثبت قیمت پایه">
        {(control) => (
          <Input
            {...control}
            value={reason}
            maxLength={500}
            onKeyDown={(event) => {
              if (event.key === 'Enter') event.preventDefault();
            }}
            onChange={(event) => setReason(event.currentTarget.value)}
          />
        )}
      </FormField>
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="button" size="sm" disabled={pending} onClick={() => void save()}>
        {pending ? 'در حال ثبت…' : 'تأیید قیمت پایه'}
      </Button>
    </details>
  );
}

export function CampaignPricePreviewTable({
  preview,
  draft = false,
  onBasePriceSaved,
}: {
  preview: Preview;
  draft?: boolean;
  onBasePriceSaved?: () => void;
}) {
  const showBase = preview.prices.some(
    ({ campaignBasePriceToman }) => campaignBasePriceToman !== undefined,
  );
  const showSpecialPrice = preview.prices.some(
    ({ specialPriceStatus }) => specialPriceStatus !== undefined,
  );
  const activeVariants = preview.prices.filter(({ variantId, active }) => variantId && active);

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
              campaignBasePriceValid,
              specialPriceStatus,
              specialPriceToman,
            }) => {
              const soleVariant =
                !variantId && activeVariants.length === 1 ? activeVariants[0] : undefined;
              const minimum = Math.max(regularToman ?? 0, soleVariant?.regularToman ?? 0);
              const invalidBase =
                active &&
                minimum > 0 &&
                (campaignBasePriceValid === false || soleVariant?.campaignBasePriceValid === false);
              return (
                <tr key={variantId ?? 'default'}>
                  <th scope="row" className={cell}>
                    {label}
                    {active ? '' : ' (غیرفعال)'}
                  </th>
                  <td className={cell}>{money(regularToman)}</td>
                  {showBase && (
                    <td className={cell}>
                      {money(campaignBasePriceToman ?? null)}
                      {invalidBase && (
                        <p className="text-xs">
                          {campaignBasePriceToman == null
                            ? 'قیمت پایه ثبت نشده'
                            : 'قیمت پایه از قیمت عادی کمتر است'}
                        </p>
                      )}
                      {invalidBase &&
                        !specialPriceStatus &&
                        preview.productId &&
                        onBasePriceSaved &&
                        (!variantId || activeVariants.length > 1) && (
                          <CampaignBasePriceEditor
                            productId={preview.productId}
                            variantId={variantId}
                            label={label}
                            base={campaignBasePriceToman ?? null}
                            minimum={minimum}
                            onSaved={onBasePriceSaved}
                          />
                        )}
                    </td>
                  )}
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
                        (invalidBase ? 'قیمت پایهٔ معتبر برای محاسبه موجود نیست' : undefined) ||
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
              );
            },
          )}
        </tbody>
      </table>
    </TableScrollRegion>
  );
}
