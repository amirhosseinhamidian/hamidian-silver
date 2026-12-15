'use client';

import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState, type FormEvent } from 'react';

import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import { campaignAudienceLabels, type CampaignDetail } from '@/lib/campaigns/campaign-model';
import {
  formatAdminInteger,
  formatAdminToman,
  parseAdminMoneyInput,
  toAsciiDigits,
} from '@/lib/presentation/formatters';

import { CampaignProductSearch } from './campaign-product-search';

type Sample = components['schemas']['CampaignSimulationDto'];
type SampleInput = components['schemas']['CampaignSimulationInputDto'];
type ComparisonPage = components['schemas']['CampaignListDto'];
type Variant = { label: string; value: string };
type ReviewCampaign = Pick<
  CampaignDetail,
  | 'id'
  | 'revision'
  | 'activityVersion'
  | 'managementPurpose'
  | 'productSlugs'
  | 'audience'
  | 'budget'
  | 'plannedChannelCostToman'
>;
const maxBasketLines = 10;
const maxToman = 2_147_483_647;

const couponFeedback = {
  NONE: null,
  APPLIED: 'کد تخفیف در نتیجه اعمال شد.',
  BETTER_OFFER: 'پیشنهاد دیگری مبلغ کمتری داشت و کد تخفیف اعمال نشد.',
  UNAVAILABLE: 'کد تخفیف برای این سبد قابل استفاده نیست.',
};

function SampleVariant({
  campaignId,
  slug,
  field,
  onChange,
}: {
  campaignId: string;
  slug: string;
  field: string;
  onChange: () => void;
}) {
  const [variants, setVariants] = useState<Variant[]>([]);
  const [value, setValue] = useState('');
  const [error, setError] = useState(false);
  const selected = variants.length === 1 ? variants[0].value : value;
  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/promotions/${campaignId}/product-preview?${new URLSearchParams({ slug })}`, {
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error('Sample variants are unavailable.');
        const preview: components['schemas']['CampaignProductPricePreviewDto'] =
          await response.json();
        if (controller.signal.aborted) return;
        const options = preview.prices.flatMap(({ variantId, active, label }) =>
          variantId && active ? [{ label, value: variantId }] : [],
        );
        setVariants(options);
        if (!options.length) setError(true);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError(true);
      });
    return () => controller.abort();
  }, [campaignId, slug]);

  return (
    <FormField
      id={field}
      label="واریانت"
      required
      error={error ? 'واریانت فعال در دسترس نیست.' : undefined}
    >
      {(control) => (
        <>
          <Select
            {...control}
            options={variants}
            required
            value={selected}
            placeholder={
              error
                ? 'واریانت در دسترس نیست'
                : variants.length
                  ? 'واریانت را انتخاب کنید'
                  : 'در حال دریافت واریانت‌ها…'
            }
            disabled={!variants.length}
            onValueChange={(next) => {
              if (!variants.some(({ value }) => value === next)) return;
              setValue(next);
              onChange();
            }}
          />
          <input type="hidden" name={field} value={selected} />
        </>
      )}
    </FormField>
  );
}

function ComparisonOffers({
  campaignId,
  selected,
  onChange,
}: {
  campaignId: string;
  selected: string[];
  onChange: (ids: string[]) => void;
}) {
  const [page, setPage] = useState<ComparisonPage | null>(null);
  const [items, setItems] = useState<ComparisonPage['items']>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);

  async function load() {
    setBusy(true);
    setError(false);
    try {
      const response = await fetch(
        `/api/campaigns?view=sales&salesKind=offers&activityVersion=2&page=${(page?.page ?? 0) + 1}`,
      );
      if (!response.ok) throw new Error('Comparison offers are unavailable.');
      const result: ComparisonPage = await response.json();
      setItems((current) => [
        ...current,
        ...result.items.filter(
          ({ id, status }) =>
            id !== campaignId && status !== 'ENDED' && !current.some((item) => item.id === id),
        ),
      ]);
      setPage(result);
    } catch {
      setError(true);
    } finally {
      setBusy(false);
    }
  }

  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-semibold">پیشنهادهای فروش برای مقایسه</legend>
      {items.map(({ id, name }) => (
        <Checkbox
          key={id}
          label={name}
          checked={selected.includes(id)}
          disabled={!selected.includes(id) && selected.length >= 9}
          onChange={(event) =>
            onChange(
              event.currentTarget.checked
                ? [...selected, id]
                : selected.filter((item) => item !== id),
            )
          }
        />
      ))}
      {error && <Alert tone="danger">دریافت پیشنهادهای فروش ممکن نشد.</Alert>}
      {page && !page.hasMore && !items.length && (
        <p className="text-sm">پیشنهاد فروش V2 دیگری برای مقایسه در دسترس نیست.</p>
      )}
      {(!page || page.hasMore) && (
        <Button type="button" variant="outline" loading={busy} onClick={() => void load()}>
          {page ? 'پیشنهادهای فروش بیشتر' : 'دریافت پیشنهادهای فروش V2'}
        </Button>
      )}
    </fieldset>
  );
}

export function CampaignBudgetReview({
  campaign,
  rule,
}: {
  campaign: ReviewCampaign;
  rule: components['schemas']['SavePromotionDto'] | null;
}) {
  const { budget } = campaign;
  const v2 = campaign.activityVersion === 2 && campaign.managementPurpose === 'SALES';
  const [selected, setSelected] = useState(() =>
    (rule?.bundleProductSlugs.length
      ? rule.bundleProductSlugs
      : campaign.productSlugs.slice(0, 1)
    ).map((slug, key) => ({ slug, key })),
  );
  const nextItemKey = useRef(maxBasketLines);
  const [comparisonOfferIds, setComparisonOfferIds] = useState<string[]>([]);
  const [sample, setSample] = useState<Sample | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function preview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pending) return;
    const fields = new FormData(event.currentTarget);
    const money = (field: string) => parseAdminMoneyInput(String(fields.get(field) ?? ''));
    const items = selected.map(({ slug, key }) => {
      const quantity = toAsciiDigits(String(fields.get(`quantity-${key}`) ?? ''));
      const variantId = String(fields.get(`variant-${key}`) ?? '');
      return {
        slug,
        quantity: /^\d{1,3}$/.test(quantity) ? Number(quantity) : 0,
        unitSalePriceToman: v2 ? 1 : (money(`price-${key}`) ?? 0),
        ...(variantId ? { variantId } : {}),
      };
    });
    const shippingToman = money('shipping') ?? 0;
    setSample(null);
    if (
      !items.length ||
      shippingToman +
        items.reduce((total, line) => total + line.quantity * line.unitSalePriceToman, 0) >
        maxToman ||
      items.some(
        ({ quantity, unitSalePriceToman, variantId }) =>
          quantity < 1 || quantity > 100 || unitSalePriceToman < 1 || (v2 && !variantId),
      ) ||
      (v2 && new Set(items.map(({ variantId }) => variantId)).size !== items.length)
    ) {
      setError(
        v2
          ? 'برای هر ردیف یک واریانت متمایز و تعداد معتبر انتخاب کنید.'
          : 'تعداد هر محصول، قیمت واحد و جمع سبد نمونه را بررسی کنید.',
      );
      return;
    }
    const couponCode = String(fields.get('sampleCoupon') ?? '').trim();
    const customerId = String(fields.get('sampleCustomer') ?? '').trim();
    const body: SampleInput = {
      expectedRevision: campaign.revision,
      hasPaidOrder: fields.get('hasPaidOrder') === 'on',
      items,
      shippingToman,
      ...(v2
        ? {
            candidateCampaignIds: comparisonOfferIds,
            couponCode: couponCode || undefined,
            customerId: customerId || undefined,
          }
        : {}),
    };
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/simulation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        return;
      }
      setSample((await response.json()) as Sample);
    } catch {
      setError('محاسبهٔ سبد نمونه ممکن نشد.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Card title="بودجه و پیش‌نمایش تخفیف">
      <div className="space-y-4">
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {campaign.managementPurpose !== 'SALES' && (
            <div>
              <dt>هزینهٔ برنامه‌ریزی‌شدهٔ کانال</dt>
              <dd>
                {campaign.plannedChannelCostToman === null
                  ? 'ثبت نشده'
                  : formatAdminToman(campaign.plannedChannelCostToman)}
              </dd>
            </div>
          )}
          <div>
            <dt>سقف تخفیف</dt>
            <dd>
              {budget.budgetLimited === false
                ? 'بدون سقف'
                : formatAdminToman(budget.discountBudgetToman)}
            </dd>
          </div>
          <div>
            <dt>تخفیف تعهدشدهٔ سفارش‌ها</dt>
            <dd>{formatAdminToman(budget.committedDiscountToman)}</dd>
          </div>
          {'committedReferralRewardToman' in budget &&
            typeof budget.committedReferralRewardToman === 'number' && (
              <div>
                <dt>پاداش معرف صادرشده</dt>
                <dd>{formatAdminToman(budget.committedReferralRewardToman)}</dd>
              </div>
            )}
          {budget.budgetLimited !== false && (
            <div>
              <dt>بودجهٔ باقی‌ماندهٔ تخفیف</dt>
              <dd>{formatAdminToman(budget.remainingDiscountToman)}</dd>
            </div>
          )}
          <div>
            <dt>دفعات استفاده</dt>
            <dd>
              {formatAdminInteger(budget.usedOrders)} ثبت‌شده
              {budget.remainingUses === null
                ? ''
                : `، ${formatAdminInteger(budget.remainingUses)} باقی‌مانده`}
            </dd>
          </div>
          <div>
            <dt>مخاطب تخفیف</dt>
            <dd>{campaignAudienceLabels[campaign.audience]}</dd>
          </div>
        </dl>
        {budget.blockers.map((message) => (
          <Alert key={message} tone="danger">
            {campaignMessage(message, 'قواعد کمپین را بررسی کنید.')}
          </Alert>
        ))}
        {budget.warnings.map((message) => (
          <Alert key={message} tone="warning">
            {campaignMessage(message, 'سقف‌های کمپین را بررسی کنید.')}
          </Alert>
        ))}
        {rule && (
          <form
            noValidate={v2}
            onSubmit={(event) => void preview(event)}
            onChange={() => setSample(null)}
          >
            <fieldset
              disabled={pending}
              className="space-y-4 border-t border-[var(--admin-color-border)] pt-4"
            >
              <p className="text-sm">
                {v2 ? (
                  'قیمت کالا از کاتالوگ خوانده می‌شود. برای مقایسه، واریانت‌ها و پیشنهادهای فروش را انتخاب کنید.'
                ) : (
                  <>
                    قیمت و هزینهٔ ارسال نمونه را وارد کنید. برآورد بر اساس قانون ذخیره‌شده و{' '}
                    {rule.couponCode ? 'با فرض ورود کوپن معتبر' : 'تخفیف خودکار'} محاسبه می‌شود.
                  </>
                )}
              </p>
              {Boolean(rule.percentageOverrides?.length) && (
                <p className="text-sm text-[var(--admin-color-muted)]">
                  سبد نمونه نرخ سطح محصول را به کار می‌برد. نرخ هر واریانت در پیش‌نمایش قیمت مرحلهٔ
                  قوانین فروش قابل مشاهده است.
                </p>
              )}
              {selected.map(({ slug, key }) => (
                <fieldset key={key} className="grid items-start gap-2 sm:grid-cols-[1fr_2fr_auto]">
                  <legend className="text-sm font-semibold">
                    <bdi>{slug}</bdi>
                  </legend>
                  <FormField id={`basket-quantity-${key}`} label="تعداد" required>
                    {(props) => (
                      <Input
                        {...props}
                        name={`quantity-${key}`}
                        defaultValue="۱"
                        inputMode="numeric"
                        maxLength={3}
                        required
                      />
                    )}
                  </FormField>
                  {v2 ? (
                    <SampleVariant
                      campaignId={campaign.id}
                      slug={slug}
                      field={`variant-${key}`}
                      onChange={() => setSample(null)}
                    />
                  ) : (
                    <FormField id={`basket-price-${key}`} label="قیمت واحد نمونه (تومان)" required>
                      {(props) => <MoneyInput {...props} name={`price-${key}`} required />}
                    </FormField>
                  )}
                  <Button
                    type="button"
                    variant="ghost"
                    className="sm:mt-6"
                    aria-label={`حذف ${slug}`}
                    onClick={() => {
                      setSelected((current) => current.filter((item) => item.key !== key));
                      setSample(null);
                    }}
                  >
                    حذف
                  </Button>
                </fieldset>
              ))}
              <CampaignProductSearch
                selected={v2 ? undefined : selected.map(({ slug }) => slug)}
                disabled={pending || selected.length >= maxBasketLines}
                onSelect={(slug) => {
                  const key = nextItemKey.current++;
                  setSelected((current) => [...current, { slug, key }]);
                  setSample(null);
                }}
              />
              <FormField id="basket-shipping" label="هزینهٔ ارسال نمونه (تومان)">
                {(props) => <MoneyInput {...props} name="shipping" defaultValue={0} />}
              </FormField>
              {v2 && (
                <>
                  <ComparisonOffers
                    campaignId={campaign.id}
                    selected={comparisonOfferIds}
                    onChange={(ids) => {
                      setComparisonOfferIds(ids);
                      setSample(null);
                    }}
                  />
                  <FormField id="sample-coupon" label="کد تخفیف نمونه">
                    {(props) => (
                      <Input
                        {...props}
                        name="sampleCoupon"
                        dir="ltr"
                        defaultValue={rule.couponCode ?? ''}
                        maxLength={32}
                      />
                    )}
                  </FormField>
                  <FormField
                    id="sample-customer"
                    label="شناسهٔ مشتری آزمایشی"
                    hint="برای سنجش سقف استفادهٔ هر مشتری، شناسهٔ یک مشتری را وارد کنید."
                  >
                    {(props) => <Input {...props} name="sampleCustomer" dir="ltr" />}
                  </FormField>
                </>
              )}
              {(v2 || campaign.audience !== 'ALL_CUSTOMERS') && (
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    name="hasPaidOrder"
                    defaultChecked={campaign.audience === 'RETURNING'}
                  />
                  مشتری نمونه قبلاً سفارش پرداخت‌شده دارد
                </label>
              )}
              <Button type="submit" loading={pending} disabled={selected.length === 0}>
                محاسبهٔ سبد نمونه
              </Button>
            </fieldset>
          </form>
        )}
        {error && <Alert tone="danger">{error}</Alert>}
        {sample && (
          <div className="space-y-3 text-sm" aria-live="polite">
            {sample.offerPlan && couponFeedback[sample.offerPlan.couponStatus] && (
              <Alert tone="info">{couponFeedback[sample.offerPlan.couponStatus]}</Alert>
            )}
            {sample.offerPlan?.quotaLimited && (
              <Alert tone="warning">
                واحدهای مازاد سهمیه با قیمت عادی در جمع سبد محاسبه شده‌اند.
              </Alert>
            )}
            {Boolean(sample.offerPlan?.offers.length) && (
              <ul className="space-y-2">
                {sample.offerPlan?.offers.map((offer) => (
                  <li
                    key={offer.campaignId}
                    className="rounded border border-[var(--admin-color-border)] p-2"
                  >
                    <p className="font-semibold">{offer.name}</p>
                    {offer.items.length > 0 && (
                      <ul className="space-y-1">
                        {offer.items.map((item) => (
                          <li key={item.lineId}>
                            {sample.variantLabels?.[item.variantId]} ·{' '}
                            {formatAdminInteger(item.quantity)} واحد · تخفیف{' '}
                            {formatAdminToman(item.discountToman)}
                          </li>
                        ))}
                      </ul>
                    )}
                    {offer.shippingDiscountToman > 0 && (
                      <p>تخفیف ارسال {formatAdminToman(offer.shippingDiscountToman)}</p>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {Boolean(sample.offerPlan?.ordinaryItems.some(({ quotaLimited }) => quotaLimited)) && (
              <ul className="space-y-1" aria-label="واحدهای مازاد سهمیه">
                {sample.offerPlan?.ordinaryItems
                  .filter(({ quotaLimited }) => quotaLimited)
                  .map((item) => (
                    <li key={item.lineId}>
                      {sample.variantLabels?.[item.variantId]} · {formatAdminInteger(item.quantity)}{' '}
                      واحد به قیمت عادیِ {formatAdminToman(item.unitRegularToman)}
                    </li>
                  ))}
              </ul>
            )}
            {sample.reason && (
              <Alert tone="info">{campaignMessage(sample.reason, 'تخفیف اعمال نشد.')}</Alert>
            )}
            <dl className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              <div>
                <dt>جمع کالا</dt>
                <dd>{formatAdminToman(sample.merchandiseToman)}</dd>
              </div>
              <div>
                <dt>جمع کالای واجد شرایط</dt>
                <dd>{formatAdminToman(sample.eligibleSubtotalToman)}</dd>
              </div>
              <div>
                <dt>ارسال پیش از تخفیف</dt>
                <dd>{formatAdminToman(sample.shippingToman)}</dd>
              </div>
              <div>
                <dt>تخفیف کالا</dt>
                <dd>{formatAdminToman(sample.merchandiseDiscountToman)}</dd>
              </div>
              <div>
                <dt>تخفیف ارسال</dt>
                <dd>{formatAdminToman(sample.shippingDiscountToman)}</dd>
              </div>
              <div>
                <dt>پرداختی نمونه</dt>
                <dd className="font-bold">{formatAdminToman(sample.payableToman)}</dd>
              </div>
            </dl>
          </div>
        )}
      </div>
    </Card>
  );
}
