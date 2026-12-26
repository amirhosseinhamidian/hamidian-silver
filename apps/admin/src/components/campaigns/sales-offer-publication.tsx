'use client';

import type { components } from '@hamidian/contracts';
import { useRouter } from 'next/navigation';
import { useId, useRef, useState } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { campaignError, campaignMessage } from '@/lib/campaigns/campaign-api-errors';
import { campaignAudienceLabels, type CampaignDetail } from '@/lib/campaigns/campaign-model';
import { salesCampaignManagementPath } from '@/lib/campaigns/campaign-routes';
import { festivalStepHref } from '@/lib/campaigns/festival-wizard';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import {
  hasSalesOfferSelection,
  salesOfferStepHref,
  type SalesOfferStep,
} from '@/lib/campaigns/sales-offer-wizard';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
  toPersianDigits,
} from '@/lib/presentation/formatters';

type Gate = components['schemas']['CampaignPublicationGateDto'];
type Rule = components['schemas']['SavePromotionDto'];
type Action = 'PUBLISH_NOW' | 'SCHEDULE';
const actionLabel: Record<Action, string> = {
  PUBLISH_NOW: 'انتشار فوری',
  SCHEDULE: 'زمان‌بندی انتشار',
};
const ruleLabels: Record<Rule['kind'], string> = {
  PERCENT: 'درصدی',
  FIXED: 'مبلغ ثابت',
  THRESHOLD: 'مبلغ ثابت پس از حداقل خرید',
  BUNDLE: 'بستهٔ ترکیبی',
  FREE_SHIPPING: 'ارسال رایگان',
  FIXED_PRICE: 'قیمت ویژه',
};

const corrections: Record<string, SalesOfferStep | 'page'> = {
  'Choose products eligible for both the sales offer and its festival.': 'products',
  'The campaign end time has passed.': 'basics',
  'The campaign start time has not arrived.': 'basics',
  'Choose a future start time to schedule this sales offer.': 'basics',
  'The sales offer needs time within the linked festival window.': 'basics',
  'Configure an explicit scope for the version 2 sales offer.': 'products',
  'Choose available products for this sales offer.': 'products',
  'No discount budget remains for this campaign.': 'budget',
  'The remaining budget can reduce the discount below its per-order cap.': 'budget',
  'Configure a promotion for this sales offer.': 'promotion',
  'Choose active bundle products in the campaign scope.': 'promotion',
  'Save the promotion again to apply the updated sales scope.': 'promotion',
  'The promotion has reached its redemption limit.': 'promotion',
  'Confirm a valid campaign base price for every affected price target.': 'promotion',
  'Set a valid special price or explicitly exclude every affected price target.': 'promotion',
  'The landing path is already assigned.': 'page',
  'The sales page has no sellable products.': 'products',
  'Choose an available campaign image.': 'page',
};

export function SalesOfferPublication({
  campaign,
  rule,
  canWrite,
  listQuery,
  festivalId,
}: {
  campaign: CampaignDetail;
  rule?: Rule | null;
  canWrite: boolean;
  listQuery?: Record<string, string>;
  festivalId?: string;
}) {
  const router = useRouter();
  const modeName = useId();
  const requestIds = useRef<Partial<Record<Action, string>>>({});
  const [action, setAction] = useState<Action>('PUBLISH_NOW');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const gate = useCampaignSelection<Gate>(
    `/api/campaigns/${campaign.id}/publication-gate?action=${action}`,
  );
  const stale = Boolean(gate.data && gate.data.revision !== campaign.revision);
  const canSubmit = canWrite && gate.data?.ready && !stale && !pending;

  async function publish() {
    if (!canSubmit) return;
    setPending(true);
    setError('');
    const requestId = (requestIds.current[action] ??= crypto.randomUUID());
    try {
      const response = await fetch(`/api/campaigns/${campaign.id}/transitions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, requestId, expectedRevision: campaign.revision }),
      });
      if (!response.ok) {
        setError(await campaignError(response));
        gate.retry();
        return;
      }
      router.push(
        festivalId
          ? festivalStepHref(festivalId, 'promotion', listQuery)
          : salesCampaignManagementPath(campaign.id, listQuery),
      );
      router.refresh();
    } catch {
      setError('پاسخ انتشار دریافت نشد. برای بررسی همان درخواست دوباره تلاش کنید.');
    } finally {
      setPending(false);
    }
  }

  const ruleFields: [string, string][] = rule
    ? [
        [
          'مقدار تخفیف',
          rule.kind === 'PERCENT'
            ? `${toPersianDigits(String(rule.value / 100).replace('.', '٫'))}٪`
            : rule.kind === 'FIXED_PRICE'
              ? `${formatAdminInteger(rule.v2Policy?.specialPrices?.filter(({ priceToman }) => priceToman !== null).length ?? 0)} ردیف قیمت ویژه`
              : rule.kind === 'FREE_SHIPPING'
                ? 'هزینهٔ ارسال واجد شرایط'
                : formatAdminToman(rule.value),
        ],
        [
          'حداقل مبلغ خرید',
          rule.minSubtotalToman > 0 ? formatAdminToman(rule.minSubtotalToman) : 'بدون حداقل',
        ],
        [
          'سقف مبلغ هر سفارش',
          rule.v2Policy?.limitOrderAmount === false
            ? 'بدون سقف مبلغ'
            : formatAdminToman(rule.maxDiscountToman),
        ],
        [
          'سقف درصد هر سفارش',
          rule.v2Policy?.limitOrderPercent === false
            ? 'سقف ایمنی ۵۰٪'
            : `${toPersianDigits(String(rule.maxDiscountBps / 100).replace('.', '٫'))}٪`,
        ],
        ['مصرف اعتبار کیف پول', rule.v2Policy?.allowWalletCredit === false ? 'غیرفعال' : 'فعال'],
        [
          'محاسبهٔ پاداش خرید باشگاه',
          rule.v2Policy?.allowPurchaseReward === false ? 'غیرفعال' : 'فعال',
        ],
      ]
    : [];

  const fields: [string, string][] = [
    ['زمان آغاز', formatAdminDateTime(campaign.startsAt)],
    ['زمان پایان', formatAdminDateTime(campaign.endsAt)],
    [
      'محدودهٔ محصولات',
      campaign.allProducts
        ? 'همهٔ محصولات'
        : `${formatAdminInteger(campaign.productSlugs.length)} محصول و ${formatAdminInteger(campaign.categorySlugs.length)} دسته`,
    ],
    [
      'نوع دامنه',
      (campaign.salesScopeMode ?? rule?.v2Policy?.scopeMode) === 'FIXED'
        ? 'ثابت'
        : (campaign.salesScopeMode ?? rule?.v2Policy?.scopeMode) === 'DYNAMIC'
          ? 'پویا'
          : 'تعیین نشده',
    ],
    ['مخاطب', campaignAudienceLabels[campaign.audience]],
    ['نوع قانون', rule ? ruleLabels[rule.kind] : 'تعیین نشده'],
    ...ruleFields,
    ['روش اعمال', rule ? (rule.couponCode ? `با کد ${rule.couponCode}` : 'خودکار') : 'تعیین نشده'],
    [
      'سقف بودجهٔ تخفیف',
      rule?.v2Policy?.limitBudget === false
        ? 'بدون سقف بودجه'
        : formatAdminToman(campaign.budget.discountBudgetToman),
    ],
    ['سقف استفادهٔ کل', rule?.maxUses == null ? 'بدون سقف' : formatAdminInteger(rule.maxUses)],
    [
      'سقف استفادهٔ هر مشتری',
      rule?.v2Policy?.maxUsesPerCustomer == null
        ? 'بدون سقف'
        : formatAdminInteger(rule.v2Policy.maxUsesPerCustomer),
    ],
    ['محصولات دارای سهمیه', formatAdminInteger(campaign.salesDetails?.quotaProducts ?? 0)],
  ];

  return (
    <Card title="بازبینی و انتشار پیشنهاد فروش" id="sales-publication">
      <div className="space-y-5">
        <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          {fields.map(([label, value]) => (
            <div key={label} className="min-w-0 [overflow-wrap:anywhere]">
              <dt className="text-[var(--admin-color-muted)]">{label}</dt>
              <dd className="font-semibold">{value}</dd>
            </div>
          ))}
        </dl>
        <fieldset className="flex flex-wrap gap-3" disabled={pending}>
          <legend className="mb-2 text-sm font-bold">روش انتشار</legend>
          {(Object.keys(actionLabel) as Action[]).map((option) => (
            <label
              key={option}
              className="flex items-center gap-2 rounded-md border border-[var(--admin-color-border)] px-3 py-2 text-sm"
            >
              <input
                type="radio"
                name={modeName}
                checked={action === option}
                onChange={() => {
                  setError('');
                  setAction(option);
                }}
              />
              {actionLabel[option]}
            </label>
          ))}
        </fieldset>
        <section className="space-y-2" aria-labelledby={`${modeName}-checks`}>
          <h3 id={`${modeName}-checks`} className="text-sm font-bold">
            چک‌لیست انتشار
          </h3>
          {gate.loading && (
            <p role="status" className="text-sm">
              در حال بررسی شرایط انتشار…
            </p>
          )}
          {gate.failed && (
            <Alert
              tone="danger"
              action={
                <Button variant="outline" size="sm" onClick={gate.retry}>
                  بررسی دوباره
                </Button>
              }
            >
              دریافت چک‌لیست ممکن نشد.
            </Alert>
          )}
          {stale && (
            <Alert
              tone="warning"
              action={
                <Button size="sm" variant="outline" onClick={() => router.refresh()}>
                  تازه‌سازی پیش‌نویس
                </Button>
              }
            >
              نسخهٔ پیشنهاد تغییر کرده است.
            </Alert>
          )}
          {gate.data?.ready && !stale && <Alert tone="success">شرایط این اقدام برقرار است.</Alert>}
          {gate.data?.blockers.map((message) => {
            const step =
              message === 'Configure an explicit scope for the version 2 sales offer.' &&
              hasSalesOfferSelection(campaign)
                ? 'promotion'
                : corrections[message];
            const href =
              step === 'page'
                ? '#sales-page'
                : step
                  ? salesOfferStepHref(campaign.id, step, listQuery, festivalId)
                  : null;
            return (
              <Alert
                key={message}
                tone="danger"
                action={
                  href && (
                    <ButtonLink size="sm" variant="outline" href={href}>
                      بازکردن بخش مربوط
                    </ButtonLink>
                  )
                }
              >
                {campaignMessage(message, 'شرایط انتشار را دوباره بررسی کنید.')}
              </Alert>
            );
          })}
          {gate.data?.warnings.map((message) => (
            <Alert key={message} tone="warning">
              {campaignMessage(message, 'محدودیت‌های پیشنهاد را بررسی کنید.')}
            </Alert>
          ))}
        </section>
        {error && <Alert tone="danger">{error}</Alert>}
        {canWrite && (
          <Button loading={pending} disabled={!canSubmit} onClick={() => void publish()}>
            {actionLabel[action]}
          </Button>
        )}
      </div>
    </Card>
  );
}
