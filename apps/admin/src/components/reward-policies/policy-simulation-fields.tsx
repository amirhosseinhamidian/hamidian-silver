'use client';

import { useRef, useState, type ReactNode } from 'react';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { useCampaignSelection } from '@/lib/campaigns/campaign-selection';
import { formatCalendarDay, readCalendarValue } from '@/lib/presentation/dual-calendar';
import {
  formatAdminDateTime,
  formatAdminInteger,
  parseAdminWholeToman,
  toAsciiDigits,
} from '@/lib/presentation/formatters';
import { readReferralText, referralInstant } from '@/lib/reward-policies/referral-reward-policy';
import { ReferralScopeField } from '@/components/referral-policies/referral-scope-field';
import { SimulationBasketItems } from './policy-simulation-items';
import {
  SimulationCustomerPicker,
  type SimulationCustomer,
  type SimulationCustomerContext,
} from './policy-simulation-customer';

const usages = {
  customerRewardsToman: 'پاداش قبلی مشتری در دوره',
  periodRewardsToman: 'کل پاداش قبلی دوره',
  customerIncentivesToman: 'مشوق‌های قبلی مشتری در دوره',
  periodIncentivesToman: 'کل مشوق‌های قبلی دوره',
};

export const riskLabels = {
  SELF_REFERRAL: 'معرفی خود (۰ یا ۱)',
  SHARED_DEVICE: 'دستگاه مشترک',
  SHARED_NETWORK: 'شبکهٔ مشترک',
  SHARED_ADDRESS: 'شباهت نشانی (۰ تا ۱۰۰)',
  SHARED_RECIPIENT: 'شباهت گیرنده (۰ تا ۱۰۰)',
  VERIFIED_PAYMENT_REUSE: 'استفادهٔ دوباره از پرداخت تأییدشده',
  REFERRAL_FREQUENCY: 'دفعات معرفی',
  CANCELLED_ORDERS: 'تعداد سفارش‌های لغوشده',
  FAST_PAYMENT: 'فاصلهٔ ثبت تا پرداخت',
};

export function ScenarioInput({
  name,
  label,
  money = false,
  defaultValue,
  optional = false,
  maximum,
  value,
  onValueChange,
}: {
  name: string;
  label: string;
  money?: boolean;
  defaultValue?: string | number;
  optional?: boolean;
  maximum?: number;
  value?: string;
  onValueChange?: (value: string) => void;
}) {
  return (
    <FormField id={name} label={label} required={!optional}>
      {(props) =>
        money ? (
          <MoneyInput
            {...props}
            name={name}
            wholeToman
            defaultValue={defaultValue}
            required={!optional}
          />
        ) : (
          <Input
            {...props}
            name={name}
            dir="ltr"
            defaultValue={defaultValue}
            required={!optional}
            maxLength={maximum}
            value={value}
            onChange={
              onValueChange ? (event) => onValueChange(event.currentTarget.value) : undefined
            }
          />
        )
      }
    </FormField>
  );
}

export function parseScenarioAmount(value: string, label: string, max = 2_147_483_647) {
  const amount = parseAdminWholeToman(value);
  if (amount === null || !Number.isSafeInteger(amount) || amount < 0 || amount > max)
    throw new Error(`${label} را به صورت عدد صحیح غیرمنفی وارد کنید.`);
  return amount;
}

export function parseScenarioCount(value: string, label: string, max = 2_147_483_647) {
  if (!/^\d+$/.test(toAsciiDigits(value)))
    throw new Error(`${label} را به صورت عدد صحیح غیرمنفی وارد کنید.`);
  return parseScenarioAmount(value, label, max);
}

function readAmount(data: FormData, name: string, label: string, cap?: number) {
  return parseScenarioAmount(readReferralText(data, name), label, cap);
}

function readCount(data: FormData, name: string, label: string, cap?: number) {
  return parseScenarioCount(readReferralText(data, name), label, cap);
}

export function readBasketScenario(data: FormData) {
  if (data.has('customerContextUnavailable'))
    throw new Error('ابتدا دریافت داده‌های مشتری را کامل کنید یا مشتری فرضی را انتخاب کنید.');
  const date = readCalendarValue(readReferralText(data, 'occurredAt'), 'date-time');
  if (!date) throw new Error('تاریخ و ساعت نمونه را وارد کنید.');
  const occurredAt = referralInstant(`${formatCalendarDay(date.day, 'gregory')}T${date.time}`);
  const rows = data.getAll('basketRow').map(String);
  if (!rows.length) throw new Error('دست‌کم یک محصول به سبد اضافه کنید.');
  const lines = new Set<string>();
  const campaignId = readReferralText(data, 'campaignId');
  const referralVersion = readReferralText(data, 'referralVersion');
  const riskVersion = readReferralText(data, 'riskVersion');
  return {
    occurredAt,
    items: rows.map((row, index) => {
      const productSlug = readReferralText(data, `product-${row}`);
      if (!productSlug)
        throw new Error(`کالای ردیف ${formatAdminInteger(index + 1)} را انتخاب کنید.`);
      const variantSku = readReferralText(data, `sku-${row}`);
      const lineKey = JSON.stringify([productSlug, variantSku]);
      if (lines.has(lineKey))
        throw new Error('ردیف‌های تکراری کالا و مدل را در یک ردیف ادغام کنید.');
      lines.add(lineKey);
      const quantity = readCount(data, `quantity-${row}`, 'تعداد کالا', 100);
      if (!quantity) throw new Error('تعداد هر کالا باید حداقل یک باشد.');
      return { productSlug, ...(variantSku ? { variantSku } : {}), quantity };
    }),
    outcome: readReferralText(data, 'outcome'),
    previousCompletedPurchases: readCount(data, 'previous', 'تعداد خریدهای قبلی', 9999),
    shippingToman: readAmount(data, 'shipping', 'هزینهٔ ارسال'),
    availableCreditToman: readAmount(data, 'credit', 'ماندهٔ قابل مصرف'),
    ...(campaignId ? { campaignId } : {}),
    couponApplied: data.has('couponApplied'),
    hadPriorPaidOrder: data.has('hadPriorPaidOrder'),
    promotionPreviouslyRedeemed: data.has('promotionPreviouslyRedeemed'),
    usage: Object.fromEntries(
      Object.entries(usages).map(([key, label]) => [
        key,
        readAmount(data, key, label, Number.MAX_SAFE_INTEGER),
      ]),
    ),
    ...(referralVersion
      ? {
          referral: {
            version: parseScenarioCount(referralVersion, 'نسخهٔ سیاست معرفی'),
            ...(riskVersion
              ? { riskVersion: parseScenarioCount(riskVersion, 'نسخهٔ سیاست ریسک') }
              : {}),
            referrerHasPurchased: data.has('referrerPurchased'),
            delivered: data.has('delivered'),
            returnPending: data.has('returnPending'),
            referrerIncentivesToman: readAmount(
              data,
              'referrerIncentives',
              'مشوق‌های قبلی معرف',
              Number.MAX_SAFE_INTEGER,
            ),
            claimAgeDays: readCount(data, 'claimAge', 'گذشت روز از معرفی', 3650),
            programCommittedToman: readAmount(
              data,
              'referralCommitted',
              'تعهد قبلی معرفی',
              Number.MAX_SAFE_INTEGER,
            ),
            usage: data
              .getAll('usageRow')
              .map(String)
              .map((row) => ({
                ruleCode: readReferralText(data, `rule-${row}`),
                recipientUses: readCount(data, `uses-${row}`, 'دفعات مصرف', 10000),
                committedToman: readAmount(
                  data,
                  `committed-${row}`,
                  'تعهد قانون',
                  Number.MAX_SAFE_INTEGER,
                ),
              })),
            metrics: Object.entries(riskLabels).flatMap(([code, label]) => {
              const value = readReferralText(data, `risk-${code}`);
              return value ? [{ code, value: parseScenarioCount(value, label) }] : [];
            }),
          },
        }
      : {}),
  };
}

const referralStatusLabels = {
  NONE: 'بدون معرفی',
  REGISTERED: 'ثبت‌شده',
  PAID: 'پرداخت ثبت‌شده',
  EXPIRED: 'منقضی‌شده',
} satisfies Record<SimulationCustomerContext['referralStatus'], string>;

const grid = 'grid gap-3 sm:grid-cols-2 2xl:grid-cols-3';

export function BasketScenarioFields({
  defaultOccurredAt,
  versionFields,
  referralVersions,
  activeReferralVersion,
}: {
  defaultOccurredAt: string;
  versionFields: ReactNode;
  referralVersions: readonly { value: string; label: string }[];
  activeReferralVersion?: number | null;
}) {
  const [customer, setCustomer] = useState<SimulationCustomer | null>(null);
  const [rules, setRules] = useState<number[]>([]);
  const nextRule = useRef(0);
  const customerContext = useCampaignSelection<SimulationCustomerContext>(
    customer ? '/api/reward-policies/customers/simulation-context' : null,
    0,
    customer ? JSON.stringify({ userId: customer.id }) : undefined,
  );
  const snapshot = customerContext.data;
  const snapshotKey = snapshot ? `${customer?.id}:${snapshot.asOf}` : 'sample';
  const initialReferralVersion =
    snapshot?.referralStatus === 'REGISTERED'
      ? (snapshot.referralVersion ?? activeReferralVersion ?? '')
      : '';
  return (
    <div className="min-w-0 space-y-5">
      <div className={grid}>
        <SimulationCustomerPicker customer={customer} onChange={setCustomer} />
        <DualCalendarPicker
          name="occurredAt"
          label="زمان سناریو (تهران)"
          defaultValue={defaultOccurredAt}
          required
        />
        {versionFields}
      </div>
      <SimulationBasketItems />
      {customer && (
        <div className="text-xs leading-6 text-[var(--admin-color-muted)]">
          {snapshot ? (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p>
                ارقام از وضعیت جاری مشتری در {formatAdminDateTime(snapshot.asOf)} آمده‌اند. برای
                تاریخ یا شرایط فرضی می‌توانید آن‌ها را ویرایش کنید.
              </p>
              <Button size="sm" variant="outline" onClick={customerContext.retry}>
                به‌روزرسانی وضعیت مشتری
              </Button>
            </div>
          ) : (
            <input type="hidden" name="customerContextUnavailable" value="1" />
          )}
          {customerContext.loading && <p role="status">در حال دریافت وضعیت مشتری…</p>}
          {customerContext.failed && (
            <Alert tone="danger">
              دریافت وضعیت مشتری انجام نشد.{' '}
              <Button size="sm" variant="outline" onClick={customerContext.retry}>
                تلاش دوباره
              </Button>
            </Alert>
          )}
        </div>
      )}
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" key={snapshotKey}>
        <div className="min-w-0 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3">
          <ScenarioInput
            name="credit"
            label="ماندهٔ قابل مصرف (تومان)"
            money
            defaultValue={Math.min(snapshot?.availableCreditToman ?? 0, 2_147_483_647)}
          />
        </div>
        <div className="min-w-0 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3">
          <ScenarioInput
            name="previous"
            label="خریدهای تکمیل‌شدهٔ قبلی"
            defaultValue={Math.min(snapshot?.previousCompletedPurchases ?? 0, 9999)}
            maximum={4}
          />
        </div>
        <div className="min-w-0 space-y-2 rounded-lg bg-[var(--admin-color-surface-subtle)] p-3">
          <p className="text-xs font-semibold text-[var(--admin-color-muted)]">وضعیت معرفی</p>
          <Badge tone={snapshot?.referralStatus === 'REGISTERED' ? 'success' : 'neutral'}>
            {customer
              ? snapshot
                ? referralStatusLabels[snapshot.referralStatus]
                : 'در دسترس نیست'
              : 'سناریوی فرضی'}
          </Badge>
        </div>
      </div>
      <details className="rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface-subtle)]">
        <summary className="cursor-pointer rounded-t-lg bg-[var(--admin-color-info-soft)] px-4 py-3 font-bold">
          تنظیمات پیشرفته
        </summary>
        <div className="space-y-3 p-3 sm:p-4">
          <div className={grid}>
            <ScenarioInput name="shipping" label="هزینهٔ ارسال (تومان)" money defaultValue="۰" />
            <ReferralScopeField name="campaignId" label="کمپین نمونه" kind="campaign" max={1} />
            <FormField id="outcome" label="نتیجهٔ فرضی سفارش">
              {(props) => (
                <Select
                  {...props}
                  name="outcome"
                  defaultValue="PAID"
                  options={[
                    { value: 'PAID', label: 'پرداخت قطعی' },
                    { value: 'UNPAID', label: 'در انتظار پرداخت' },
                    { value: 'CANCELLED', label: 'لغوشده' },
                    { value: 'FULLY_RETURNED', label: 'مرجوعی کامل' },
                  ]}
                />
              )}
            </FormField>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input name="couponApplied" type="checkbox" /> سناریوی استفاده از کوپن کمپین
          </label>
          <details className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3">
            <summary className="cursor-pointer font-semibold">مصرف قبلی سقف‌های مالی</summary>
            <div className={grid}>
              <label className="flex items-center gap-2 text-sm">
                <input
                  key={snapshotKey}
                  name="hadPriorPaidOrder"
                  type="checkbox"
                  defaultChecked={snapshot?.hadPriorPaidOrder}
                />{' '}
                سابقهٔ پرداخت دارد، حتی اگر خرید کامل مرجوع شده است
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input name="promotionPreviouslyRedeemed" type="checkbox" /> خریدار قبلاً از این
                پیشنهاد استفاده کرده است
              </label>
              {Object.entries(usages).map(([key, label]) => (
                <ScenarioInput
                  key={snapshotKey + key}
                  name={key}
                  label={label + ' (تومان)'}
                  money
                  defaultValue={snapshot?.usage?.[key as keyof typeof usages] ?? 0}
                />
              ))}
            </div>
          </details>
          <details className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3">
            <summary className="cursor-pointer font-semibold">معرفی و سیگنال‌های ریسک</summary>
            <p className="text-sm text-[var(--admin-color-muted)]">
              با وارد کردن نسخهٔ سیاست معرفی، اعتبار هر دو طرف محاسبه می‌شود. نسخهٔ خالی ریسک، آخرین
              سیاست ریسک را به کار می‌گیرد.
            </p>
            <div className={grid}>
              <FormField id="referralVersion" label="نسخهٔ سیاست معرفی">
                {(control) => (
                  <Select
                    key={snapshotKey}
                    {...control}
                    name="referralVersion"
                    defaultValue={String(initialReferralVersion)}
                    options={[
                      { value: '', label: 'معرفی در سناریو لحاظ نشود' },
                      ...referralVersions,
                      ...(snapshot?.referralVersion &&
                      !referralVersions.some(
                        ({ value }) => value === String(snapshot.referralVersion),
                      )
                        ? [
                            {
                              value: String(snapshot.referralVersion),
                              label: `نسخهٔ ثبت‌شده ${formatAdminInteger(snapshot.referralVersion)}`,
                            },
                          ]
                        : []),
                    ]}
                  />
                )}
              </FormField>
              <ScenarioInput name="riskVersion" label="نسخهٔ سیاست ریسک" optional />
              <ScenarioInput
                key={snapshotKey}
                name="claimAge"
                label="روز گذشته از ثبت معرفی"
                defaultValue={Math.min(snapshot?.referralAgeDays ?? 0, 3650)}
              />
              <ScenarioInput
                name="referralCommitted"
                label="تعهد قبلی برنامهٔ معرفی (تومان)"
                money
                defaultValue="۰"
              />
              <ScenarioInput
                name="referrerIncentives"
                label="مشوق‌های قبلی معرف در دوره (تومان)"
                money
                defaultValue="۰"
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  key={snapshotKey}
                  name="referrerPurchased"
                  type="checkbox"
                  defaultChecked={snapshot?.referrerHasPurchased}
                />{' '}
                معرف قبلاً خرید موفق داشته است
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input name="delivered" type="checkbox" /> سفارش به خریدار تحویل شده است
              </label>
              <label className="flex items-center gap-2 text-sm">
                <input name="returnPending" type="checkbox" /> درخواست مرجوعی باز دارد
              </label>
            </div>
            {rules.map((id) => (
              <div key={id} className={grid}>
                <input type="hidden" name="usageRow" value={id} />
                <ScenarioInput name={`rule-${id}`} label="کد قانون معرفی" maximum={40} />
                <ScenarioInput name={`uses-${id}`} label="دفعات قبلی" defaultValue="۰" />
                <ScenarioInput
                  name={`committed-${id}`}
                  label="تعهد قبلی قانون (تومان)"
                  money
                  defaultValue="۰"
                />
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setRules(rules.filter((rule) => rule !== id))}
                >
                  حذف قانون نمونه
                </Button>
              </div>
            ))}
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={rules.length >= 30}
              onClick={() => {
                const id = nextRule.current++;
                setRules([...rules, id]);
              }}
            >
              افزودن مصرف قبلی یک قانون
            </Button>
            <div className={grid}>
              {Object.entries(riskLabels).map(([code, label]) => (
                <ScenarioInput key={code} name={`risk-${code}`} label={label} optional />
              ))}
            </div>
          </details>
        </div>
      </details>
    </div>
  );
}
