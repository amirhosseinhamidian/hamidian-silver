'use client';

import type { components } from '@hamidian/contracts';
import { useId, useRef, useState, type FormEvent } from 'react';
import { ReferralScopeField } from '@/components/referral-policies/referral-scope-field';
import { Alert } from '@/components/ui/alert';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { formatAdminInteger } from '@/lib/presentation/formatters';
import {
  purchaseRanks,
  readReferralNumber,
  readReferralPercent,
  readReferralText,
  referralInstant,
  referralPolicyResponse,
  rewardMethods,
} from '@/lib/reward-policies/referral-reward-policy';

type Definition = components['schemas']['RewardPolicyDefinitionDto'];
type Detail = components['schemas']['RewardPolicyDetailDto'];
type Eligibility = Definition['grantEligibility'];
type Grant = Definition['grantRules'][number];
type Redemption = Definition['redemptionBands'][number];

const budgets = {
  rewardPerOrderToman: 'سقف پاداش هر سفارش',
  rewardPerCustomerPeriodToman: 'سقف ماهانهٔ پاداش هر مشتری',
  rewardPerPeriodToman: 'بودجهٔ ماهانهٔ پاداش',
  incentivesPerOrderToman: 'سقف مجموع مشوق‌های هر سفارش',
  incentivesPerCustomerPeriodToman: 'سقف ماهانهٔ مجموع مشوق‌های هر مشتری',
  incentivesPerPeriodToman: 'بودجهٔ ماهانهٔ مجموع مشوق‌ها',
} satisfies Record<keyof Definition['budget'], string>;

const rangeFields = {
  minimumToman: 'کف مبلغ کالاهای واجد شرایط',
  maximumExclusiveToman: 'مرز بالای مبلغ کالاهای واجد شرایط',
};

function amountOrUnlimited(data: FormData, name: string, label: string) {
  return readReferralText(data, name) ? readReferralNumber(data, name, label) : null;
}

function readRange(data: FormData, code: string, field: string) {
  const minimumToman = readReferralNumber(data, `${field}-minimum`, rangeFields.minimumToman);
  const maximumExclusiveToman = amountOrUnlimited(
    data,
    `${field}-maximum`,
    rangeFields.maximumExclusiveToman,
  );
  if (maximumExclusiveToman !== null && maximumExclusiveToman <= minimumToman)
    throw new Error('مرز بالای بازه باید از کف همان بازه بیشتر باشد.');
  return { code, enabled: data.has(`${field}-enabled`), minimumToman, maximumExclusiveToman };
}

function readEligibility(data: FormData, prefix: string): Eligibility {
  const ids = (suffix: string) =>
    readReferralText(data, `${prefix}-${suffix}`).split(',').filter(Boolean);
  return {
    allowCoupon: data.has(`${prefix}-coupon`),
    allowedCategoryIds: ids('allowed'),
    excludedCategoryIds: ids('excluded'),
    excludedProductIds: ids('products'),
  };
}

function Amount({
  name,
  label,
  value,
  hint,
  required = !hint,
}: Readonly<{
  name: string;
  label: string;
  value?: number | null;
  hint?: string;
  required?: boolean;
}>) {
  const id = useId();
  return (
    <FormField id={id} label={`${label} (تومان)`} hint={hint} required={required}>
      {(props) => (
        <MoneyInput
          {...props}
          name={name}
          wholeToman
          defaultValue={value ?? ''}
          required={required}
        />
      )}
    </FormField>
  );
}

function RangeFields({
  rule,
  field,
}: Readonly<{
  field: string;
  rule: Pick<Grant, 'code' | 'enabled' | 'minimumToman' | 'maximumExclusiveToman'>;
}>) {
  return (
    <>
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" name={`${field}-enabled`} defaultChecked={rule.enabled} />
        فعال باشد
      </label>
      <Amount
        name={`${field}-minimum`}
        label={rangeFields.minimumToman}
        value={rule.minimumToman}
      />
      <Amount
        name={`${field}-maximum`}
        label={rangeFields.maximumExclusiveToman}
        value={rule.maximumExclusiveToman}
        hint="این مبلغ داخل بازه نیست. خالی یعنی بازه پایان ندارد."
      />
    </>
  );
}

function GrantFields({ rule }: Readonly<{ rule: Grant }>) {
  const [method, setMethod] = useState<Grant['method']>(rule.method);
  const field = `grant:${rule.code}`;
  return (
    <>
      <FormField id={`${field}-rank`} label="مرتبهٔ خرید">
        {(props) => (
          <Select
            {...props}
            name={`${field}-rank`}
            defaultValue={rule.purchaseRank}
            options={purchaseRanks}
          />
        )}
      </FormField>
      <FormField id={`${field}-method`} label="روش محاسبهٔ پاداش">
        {(props) => (
          <Select
            {...props}
            value={method}
            onValueChange={(value) => setMethod(value as Grant['method'])}
            options={rewardMethods}
          />
        )}
      </FormField>
      <input type="hidden" name={`${field}-method`} value={method} />
      {method === 'PERCENT' ? (
        <FormField id={`${field}-value`} label="نرخ پاداش (درصد)">
          {(props) => (
            <Input
              {...props}
              name={`${field}-value`}
              inputMode="decimal"
              defaultValue={rule.method === 'PERCENT' ? rule.value / 100 : ''}
              required
            />
          )}
        </FormField>
      ) : (
        <Amount
          name={`${field}-value`}
          label="مبلغ ثابت پاداش"
          value={rule.method === 'FIXED' ? rule.value : null}
        />
      )}
      <Amount name={`${field}-cap`} label="سقف این قانون پاداش" value={rule.capToman} />
      <details className="text-sm sm:col-span-2">
        <summary className="cursor-pointer">اولویت قانون</summary>
        <div className="mt-2 max-w-xs">
          <FormField id={`${field}-priority`} label="اولویت قانون (صفر تا ۱۰۰)">
            {(props) => (
              <Input
                {...props}
                name={`${field}-priority`}
                inputMode="numeric"
                defaultValue={rule.priority}
                required
              />
            )}
          </FormField>
        </div>
      </details>
    </>
  );
}

function EligibilityFields({
  prefix,
  label,
  initial,
}: Readonly<{ prefix: string; label: string; initial?: Eligibility }>) {
  return (
    <details className="space-y-3 rounded border border-[var(--admin-color-border)] p-3">
      <summary className="cursor-pointer text-sm font-semibold">{label}</summary>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name={`${prefix}-coupon`} defaultChecked={initial?.allowCoupon} />
        سفارش دارای کد تخفیف مشمول باشد
      </label>
      <div className="grid gap-3 lg:grid-cols-3">
        <ReferralScopeField
          name={`${prefix}-allowed`}
          label="دسته‌های مجاز"
          kind="category"
          values={initial?.allowedCategoryIds}
        />
        <ReferralScopeField
          name={`${prefix}-excluded`}
          label="دسته‌های مستثنا"
          kind="category"
          values={initial?.excludedCategoryIds}
        />
        <ReferralScopeField
          name={`${prefix}-products`}
          label="کالاهای مستثنا"
          kind="product"
          values={initial?.excludedProductIds}
          max={100}
        />
      </div>
      <p className="text-xs">
        اگر دستهٔ مجاز انتخاب نشود، همهٔ دسته‌ها به‌جز موارد مستثنا مشمول‌اند.
      </p>
    </details>
  );
}

export function PurchasePolicyEditor({ initial }: Readonly<{ initial?: Detail }>) {
  const [grants, setGrants] = useState<Grant[]>(() => initial?.definition.grantRules ?? []);
  const [bands, setBands] = useState<Redemption[]>(() => initial?.definition.redemptionBands ?? []);
  const [saved, setSaved] = useState<Detail | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const request = useRef<{ draft: string; id: string } | null>(null);
  const submitting = useRef(false);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting.current) return;
    const form = new FormData(event.currentTarget);
    setError('');
    setSaved(null);
    submitting.current = true;
    setBusy(true);
    try {
      const grantRules = grants.map(({ code }): Grant => {
        const field = `grant:${code}`;
        const method = readReferralText(form, `${field}-method`) as Grant['method'];
        const value =
          method === 'PERCENT'
            ? readReferralPercent(form, `${field}-value`)
            : readReferralNumber(form, `${field}-value`, 'مبلغ پاداش');
        const capToman = readReferralNumber(form, `${field}-cap`, 'سقف پاداش');
        if (value === 0 || capToman === 0)
          throw new Error('نرخ یا مبلغ پاداش و سقف آن باید بیشتر از صفر باشد.');
        return {
          ...readRange(form, code, field),
          priority: readReferralNumber(form, `${field}-priority`, 'اولویت', 100),
          purchaseRank: readReferralText(form, `${field}-rank`) as Grant['purchaseRank'],
          method,
          value,
          capToman,
        };
      });
      const redemptionBands = bands.map(({ code, priority }): Redemption => {
        const field = `redeem:${code}`;
        return {
          ...readRange(form, code, field),
          priority,
          rateBps: readReferralText(form, `${field}-rate`)
            ? readReferralPercent(form, `${field}-rate`)
            : null,
          capToman: amountOrUnlimited(form, `${field}-cap`, 'سقف مصرف'),
          minimumAvailableToman: readReferralNumber(form, `${field}-balance`, 'حداقل ماندهٔ فعال'),
        };
      });
      const budget = Object.fromEntries(
        Object.entries(budgets).map(([key, label]) => [key, readReferralNumber(form, key, label)]),
      ) as Definition['budget'];
      const definition = {
        enabled: form.has('enabled'),
        expiryDays: initial?.definition.expiryDays ?? 270,
        activationDelayDays: initial?.definition.activationDelayDays ?? 7,
        grantEligibility: readEligibility(form, 'grant'),
        redemptionEligibility: readEligibility(form, 'redeem'),
        grantRules,
        redemptionBands,
        budget,
      } satisfies Definition;
      const requestedEffectiveAt = referralInstant(readReferralText(form, 'effective'));
      const draft = JSON.stringify({ definition, requestedEffectiveAt });
      if (request.current?.draft !== draft) request.current = { draft, id: crypto.randomUUID() };
      const response = await fetch('/api/reward-policies/draft', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ definition, requestedEffectiveAt, requestId: request.current.id }),
      });
      setSaved(await referralPolicyResponse<Detail>(response));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'ذخیرهٔ پیش‌نویس انجام نشد.');
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  }

  return (
    <Card id="purchase-policy-draft" title="پیش‌نویس سیاست پاداش و مصرف اعتبار">
      <form onSubmit={(event) => void save(event)} className="space-y-4">
        {initial && <p className="text-sm">نسخهٔ مبنا {formatAdminInteger(initial.version)}</p>}
        <fieldset disabled={busy} className="space-y-4">
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" name="enabled" defaultChecked={initial?.definition.enabled} />
            سیاست پس از انتشار فعال باشد
          </label>
          <DualCalendarPicker name="effective" label="زمان اثرگذاری در تهران (اختیاری)" />
          <section aria-label="شرایط کسب پاداش" className="space-y-3">
            <h3 className="text-base font-bold">شرایط کسب پاداش</h3>
            <p className="text-sm">
              مبنا مبلغ پرداختی کالاهای واجد شرایط پس از کسر تخفیف، هدیهٔ معرفی و اعتبار مصرف‌شده،
              بدون هزینهٔ ارسال است.
            </p>
            <EligibilityFields
              prefix="grant"
              label="محدودهٔ پاداش و ترکیب با کد تخفیف"
              initial={initial?.definition.grantEligibility}
            />
            {grants.map((rule, index) => (
              <fieldset
                key={rule.code}
                className="grid gap-3 rounded border border-[var(--admin-color-border)] p-3 sm:grid-cols-2"
              >
                <legend className="text-sm font-semibold">
                  قانون پاداش {formatAdminInteger(index + 1)}
                </legend>
                <RangeFields rule={rule} field={`grant:${rule.code}`} />
                <GrantFields rule={rule} />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setGrants((rows) => rows.filter(({ code }) => code !== rule.code))}
                >
                  حذف قانون
                </Button>
              </fieldset>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={grants.length >= 30}
              onClick={() =>
                setGrants((rows) => [
                  ...rows,
                  {
                    code: `g-${crypto.randomUUID()}`,
                    enabled: true,
                    priority: 0,
                    minimumToman: 0,
                    capToman: 0,
                    purchaseRank: 'ANY',
                    method: 'PERCENT',
                    value: 0,
                  },
                ])
              }
            >
              افزودن قانون کسب پاداش
            </Button>
          </section>
          <section aria-label="پلکان مصرف اعتبار" className="space-y-3">
            <h3 className="text-base font-bold">پلکان مصرف اعتبار</h3>
            <p className="text-sm">
              کف بازه شامل و مرز بالایی خارج از بازه است. اگر مبلغ در هیچ پلکان فعالی نباشد، سقف
              مصرف صفر است.
            </p>
            <EligibilityFields
              prefix="redeem"
              label="محدودهٔ مصرف و ترکیب با کد تخفیف"
              initial={initial?.definition.redemptionEligibility}
            />
            {bands.map((rule, index) => (
              <fieldset
                key={rule.code}
                className="grid gap-3 rounded border border-[var(--admin-color-border)] p-3 sm:grid-cols-2"
              >
                <legend className="text-sm font-semibold">
                  پلکان مصرف {formatAdminInteger(index + 1)}
                </legend>
                <RangeFields rule={rule} field={`redeem:${rule.code}`} />
                <Amount
                  name={`redeem:${rule.code}-balance`}
                  label="حداقل ماندهٔ فعال کیف پول"
                  value={rule.minimumAvailableToman ?? 0}
                />
                <FormField
                  id={`redeem:${rule.code}-rate`}
                  label="سقف درصدی مصرف"
                  hint="خالی یعنی بدون سقف درصدی. صفر یعنی مصرف صفر."
                >
                  {(props) => (
                    <Input
                      {...props}
                      name={`redeem:${rule.code}-rate`}
                      inputMode="decimal"
                      defaultValue={rule.rateBps == null ? '' : rule.rateBps / 100}
                    />
                  )}
                </FormField>
                <Amount
                  name={`redeem:${rule.code}-cap`}
                  label="سقف مبلغ مصرف"
                  value={rule.capToman}
                  hint="خالی یعنی بدون سقف مبلغی. صفر یعنی مصرف صفر."
                />
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setBands((rows) => rows.filter(({ code }) => code !== rule.code))}
                >
                  حذف پلکان
                </Button>
              </fieldset>
            ))}
            <Button
              type="button"
              variant="outline"
              disabled={bands.length >= 20}
              onClick={() =>
                setBands((rows) => [
                  ...rows,
                  {
                    code: `r-${crypto.randomUUID()}`,
                    enabled: true,
                    priority: 0,
                    minimumToman: 0,
                    minimumAvailableToman: 0,
                    capToman: null,
                    rateBps: null,
                  },
                ])
              }
            >
              افزودن پلکان مصرف
            </Button>
          </section>
          <fieldset className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <legend className="mb-2 text-base font-bold">سقف پاداش و بودجهٔ مشوق‌ها</legend>
            {Object.entries(budgets).map(([name, label]) => (
              <Amount
                key={name}
                name={name}
                label={label}
                value={initial?.definition.budget[name as keyof Definition['budget']] ?? 0}
              />
            ))}
          </fieldset>
          <Button type="submit" loading={busy}>
            ذخیرهٔ پیش‌نویس
          </Button>
        </fieldset>
        {error && <Alert tone="danger">{error}</Alert>}
        {saved && (
          <Alert
            tone="success"
            action={
              <ButtonLink
                href={`/reward-policies/history?version=${saved.version}#version-detail`}
                variant="outline"
                size="sm"
              >
                بازبینی و انتشار
              </ButtonLink>
            }
          >
            پیش‌نویس نسخهٔ {formatAdminInteger(saved.version)} ذخیره شد.
          </Alert>
        )}
      </form>
    </Card>
  );
}
