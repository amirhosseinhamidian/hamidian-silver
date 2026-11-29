'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { AdminIcon } from '@/components/layout/admin-icon';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import { formatCalendarDay, readCalendarValue } from '@/lib/presentation/dual-calendar';
import { readReferralText } from '@/lib/reward-policies/referral-reward-policy';
import {
  asObject,
  parsePolicyResult,
  policyDecisions,
  type Mode,
  type PolicyDecision,
  type PolicyBasketResult,
  type PolicyHistoryResult,
} from '@/lib/reward-policies/policy-simulator';
import {
  BasketScenarioFields,
  parseScenarioCount,
  readBasketScenario,
} from './policy-simulation-fields';
import {
  BasketPaymentSummary,
  BasketSimulationResult,
  HistorySimulationResult,
} from './policy-simulation-result';

function readDate(data: FormData, name: string) {
  const value = readCalendarValue(readReferralText(data, name), 'date');
  if (!value) throw new Error('ابتدا و انتهای بازه را وارد کنید.');
  return formatCalendarDay(value.day, 'gregory');
}

type Result =
  { mode: 'basket'; value: PolicyBasketResult } | { mode: 'history'; value: PolicyHistoryResult };

export function PolicySimulator({
  initialVersion,
  versions,
  referralVersions,
  activeReferralVersion,
  defaultOccurredAt,
  canWrite,
}: {
  initialVersion: number | null;
  versions: readonly { value: string; label: string }[];
  referralVersions: readonly { value: string; label: string }[];
  activeReferralVersion?: number | null;
  defaultOccurredAt: string;
  canWrite: boolean;
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>('basket');
  const [versionInput, setVersionInput] = useState(() => String(initialVersion ?? ''));
  const [compareVersion, setCompareVersion] = useState('');
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const request = useRef<{ key: string; id: string } | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    setError('');
    const data = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const save = canWrite && submitter?.getAttribute('value') === 'review';
    let payload: Record<string, unknown>;
    try {
      const version = parseScenarioCount(readReferralText(data, 'version'), 'نسخهٔ سیاست پاداش');
      if (!version) throw new Error('شمارهٔ نسخهٔ سیاست باید مثبت باشد.');
      payload = {
        version,
        ...(mode === 'basket'
          ? {
              ...readBasketScenario(data),
              ...(compareVersion ? { comparisonVersion: Number(compareVersion) } : {}),
            }
          : {
              from: readDate(data, 'from'),
              to: readDate(data, 'to'),
              pendingOnly: data.has('pendingOnly'),
            }),
      };
      if (save) {
        const decision = readReferralText(data, 'decision') as PolicyDecision;
        if (!Object.hasOwn(policyDecisions, decision))
          throw new Error('تصمیم بررسی را انتخاب کنید.');
        const key = JSON.stringify([mode, payload, decision]);
        if (request.current?.key !== key) request.current = { key, id: crypto.randomUUID() };
        payload.review = { requestId: request.current.id, decision };
      }
    } catch (error) {
      setError(error instanceof Error ? error.message : 'ورودی سناریو معتبر نیست.');
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const response = await fetch('/api/reward-policies/policy-simulator/' + mode, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const value: unknown = await response.json();
      if (response.status === 401 || response.status === 403) {
        setError('نشست یا مجوز مالی برای این عملیات کافی نیست.');
        return;
      }
      if (response.status === 409) {
        setError('شناسهٔ بررسی قبلاً برای سناریوی دیگری ثبت شده است.');
        return;
      }
      if (response.status === 400 || response.status === 404) {
        const problem = asObject(value);
        const message = asObject(problem?.error)?.message ?? problem?.message;
        setError(
          typeof message === 'string' && /[\u0600-\u06ff]/.test(message)
            ? message
            : 'نسخهٔ سیاست، بازه، شناسه‌ها و مبالغ نمونه را بررسی کنید.',
        );
        return;
      }
      const parsed = response.ok ? parsePolicyResult(mode, value) : null;
      if (!parsed) throw new Error('Invalid simulation response');
      if ('items' in parsed) setResult({ mode: 'basket', value: parsed });
      else setResult({ mode: 'history', value: parsed });
      if (parsed.reviewId) {
        request.current = null;
        router.refresh();
      }
    } catch {
      setError(
        save
          ? 'نتیجهٔ ثبت مشخص نیست. برای پیگیری، همان سناریو و تصمیم را دوباره ارسال کنید.'
          : 'اجرای شبیه‌سازی انجام نشد. دوباره تلاش کنید.',
      );
    } finally {
      setBusy(false);
    }
  }

  const versionField = (
    <FormField id="simulation-version" label="نسخهٔ سیاست پاداش خرید" required>
      {(control) => (
        <Select
          {...control}
          name="version"
          required
          value={versionInput}
          disabled={busy}
          placeholder="انتخاب نسخه"
          onValueChange={(value) => {
            setVersionInput(value);
            if (value === compareVersion) setCompareVersion('');
          }}
          options={versions}
        />
      )}
    </FormField>
  );
  const compareOptions = versions.filter(({ value }) => value !== versionInput);
  const basketResult = result?.mode === 'basket' ? result.value : null;

  return (
    <div id="policy-simulator" className="min-w-0 space-y-5">
      <div role="group" aria-label="نوع شبیه‌سازی" className="flex flex-wrap gap-2">
        {(
          [
            { value: 'basket', label: 'سبد فرضی', icon: 'orders' },
            { value: 'history', label: 'مرور تاریخی', icon: 'clock' },
          ] as const
        ).map(({ value, label, icon }) => (
          <Button
            key={value}
            aria-pressed={mode === value}
            disabled={busy}
            variant={mode === value ? 'primary' : 'outline'}
            leadingIcon={<AdminIcon name={icon} className="size-5" />}
            onClick={() => {
              if (mode === value) return;
              setMode(value);
              setResult(null);
              setError('');
            }}
          >
            {label}
          </Button>
        ))}
      </div>
      <div
        className={
          mode === 'basket'
            ? 'grid min-w-0 items-start gap-5 xl:grid-cols-[minmax(0,1.65fr)_minmax(17rem,1fr)]'
            : 'space-y-5'
        }
      >
        <Card
          className="min-w-0"
          title={
            <span className="flex items-center gap-2">
              <AdminIcon name="settings" className="size-5 text-[var(--admin-color-info)]" />
              {mode === 'basket' ? 'ورودی سناریو' : 'ورودی مرور تاریخی'}
            </span>
          }
        >
          <form
            onSubmit={submit}
            className="min-w-0 space-y-5"
            aria-busy={busy}
            aria-label="ورودی شبیه‌سازی"
          >
            <fieldset disabled={busy} className="min-w-0 space-y-5">
              {mode === 'basket' ? (
                <BasketScenarioFields
                  defaultOccurredAt={defaultOccurredAt}
                  referralVersions={referralVersions}
                  activeReferralVersion={activeReferralVersion}
                  versionFields={
                    <div className="min-w-0 space-y-2">
                      {versionField}
                      {compareOptions.length > 0 && (
                        <FormField id="simulation-comparison" label="مقایسه با نسخهٔ دیگر">
                          {(control) => (
                            <Select
                              {...control}
                              value={compareVersion}
                              disabled={busy}
                              onValueChange={setCompareVersion}
                              options={[{ value: '', label: 'بدون مقایسه' }, ...compareOptions]}
                            />
                          )}
                        </FormField>
                      )}
                    </div>
                  }
                />
              ) : (
                <>
                  <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {versionField}
                    <DualCalendarPicker name="from" label="از تاریخ" kind="date" required />
                    <DualCalendarPicker name="to" label="تا تاریخ" kind="date" required />
                  </div>
                  <p className="text-sm leading-7 text-[var(--admin-color-muted)]">
                    تا ۱۰۰ سفارش اولِ بازهٔ حداکثر ۹۲روزه با سقف‌های ثبت‌شدهٔ زمان محاسبه بررسی
                    می‌شوند. جمع برآورد مربوط به همین نمونه است.
                  </p>
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="pendingOnly" />
                    برآورد صف سفارش‌های پرداخت‌شده در حالت شبیه‌سازی
                  </label>
                  <p className="text-xs text-[var(--admin-color-muted)]">
                    در بررسی صف، حداکثر ۱۲ سفارش با ماندهٔ فعلی سقف‌ها جداگانه محاسبه می‌شوند.
                  </p>
                </>
              )}
            </fieldset>
            {error && <Alert tone="danger">{error}</Alert>}
            <Button type="submit" className="w-full" loading={busy}>
              {mode === 'basket' ? 'محاسبهٔ سناریو' : 'اجرای مرور تاریخی'}
            </Button>
            {canWrite && (
              <details className="rounded-lg border border-[var(--admin-color-border)] px-3 py-2.5">
                <summary className="cursor-pointer text-sm font-semibold">ثبت تصمیم بررسی</summary>
                <div className="mt-3 space-y-3">
                  <p className="text-xs leading-6 text-[var(--admin-color-muted)]">
                    این اقدام تصمیم و نتیجهٔ محاسبه را در سابقهٔ بررسی ذخیره می‌کند.
                  </p>
                  <div className="flex flex-wrap items-end gap-3">
                    <FormField id="policy-decision" label="تصمیم بررسی">
                      {(control) => (
                        <Select
                          {...control}
                          name="decision"
                          defaultValue="HOLD"
                          disabled={busy}
                          options={Object.entries(policyDecisions).map(([value, label]) => ({
                            value,
                            label,
                          }))}
                        />
                      )}
                    </FormField>
                    <Button type="submit" value="review" disabled={busy} variant="outline">
                      اجرا و ثبت تصمیم
                    </Button>
                  </div>
                </div>
              </details>
            )}
          </form>
        </Card>
        {mode === 'basket' && <BasketPaymentSummary result={basketResult} />}
      </div>
      {result && (
        <div className="min-w-0 space-y-4" aria-label="نتیجهٔ آخرین شبیه‌سازی">
          {result.value.reviewId && (
            <Alert tone="success">
              نتیجه و تصمیم بررسی ثبت شد. <bdi className="break-all">{result.value.reviewId}</bdi>
            </Alert>
          )}
          {result.mode === 'basket' ? (
            <BasketSimulationResult result={result.value} />
          ) : (
            <HistorySimulationResult result={result.value} />
          )}
        </div>
      )}
    </div>
  );
}
