'use client';

import type { components } from '@hamidian/contracts';
import Link from 'next/link';
import { useEffect, useState, type FormEvent } from 'react';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import { toPersianDigits } from '@/lib/presentation/formatters';
import { exactAmount, unit, type Fund } from './fund-movement-display';
import { FundMovementActions, type FundMovementAccess } from './fund-movement-actions';
import { fundAllocationLabels, fundsEndpoint, parseFundDecimal } from './finance-fund-form';
import { FundAnalysis } from './fund-analysis';

type Allocation = components['schemas']['FundAllocationMode'];
const allocationChoices = Object.entries(fundAllocationLabels).map(([value, label]) => ({
  value,
  label,
}));

export function FinanceFundDetail({
  id,
  access,
  canEdit,
  backHref,
}: {
  id: string;
  backHref: string;
  access: FundMovementAccess;
  canEdit: boolean;
}) {
  const [result, setResult] = useState<Fund | null>();
  const [version, setVersion] = useState(0);
  const [notice, setNotice] = useState('');
  const [settings, setSettings] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void requestFinanceResource<Fund>(fundsEndpoint + '/' + id, { signal: controller.signal })
      .then((fund) => !controller.signal.aborted && setResult(fund))
      .catch(() => !controller.signal.aborted && setResult(null));
    return () => controller.abort();
  }, [id, version]);

  function reload(message: string) {
    setNotice(message);
    setVersion((value) => value + 1);
  }

  return (
    <div className="space-y-4">
      <Link
        className="inline-block text-sm font-semibold text-[var(--admin-color-primary)] underline"
        href={backHref}
      >
        بازگشت به صندوق‌ها
      </Link>
      {result === undefined && <p role="status">در حال دریافت صندوق…</p>}
      {result === null && (
        <p role="alert">
          خواندن صندوق ممکن نشد.{' '}
          <Button variant="outline" size="sm" onClick={() => reload('')}>
            تلاش دوباره
          </Button>
        </p>
      )}
      {result && (
        <>
          <header className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <h1 className="break-words text-2xl font-black sm:text-3xl">{result.name}</h1>
              {result.description && <p className="break-words text-sm">{result.description}</p>}
              {result.archivedAt && (
                <p className="mt-2 break-words text-sm">بایگانی شده · {result.archiveReason}</p>
              )}
            </div>
            <FundMovementActions fund={result} access={access} onChanged={reload} />
          </header>
          {notice && (
            <p role="status" className="text-sm">
              {notice}
            </p>
          )}
          <section className="space-y-3 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-bold">هدف و قاعدهٔ تخصیص</h2>
              {canEdit && !result.archivedAt && (
                <Dialog open={settings} onOpenChange={setSettings}>
                  <DialogTrigger asChild>
                    <Button variant="outline">تنظیمات تخصیص</Button>
                  </DialogTrigger>
                  <DialogContent
                    title="تنظیمات تخصیص"
                    description="قاعده برای ماه جاری و ماه‌های بعد اعمال می‌شود."
                  >
                    {settings && (
                      <RuleForm
                        fund={result}
                        onSaved={(fund) => {
                          setResult(fund);
                          setSettings(false);
                          reload('قاعدهٔ تخصیص ذخیره شد.');
                        }}
                      />
                    )}
                  </DialogContent>
                </Dialog>
              )}
            </div>
            <dl className="grid gap-3 text-sm sm:grid-cols-3">
              <div>
                <dt>هدف</dt>
                <dd className="font-semibold">
                  {result.goal
                    ? exactAmount(result.goal.quantity, unit(result.goal.asset))
                    : 'بدون هدف عددی'}
                  {result.goal?.date &&
                    ' · ' +
                      toPersianDigits(formatCalendarDay(Date.parse(result.goal.date), 'persian'))}
                </dd>
              </div>
              {result.goal && (
                <div>
                  <dt>پیشرفت به واحد هدف</dt>
                  <dd className="font-semibold">
                    {result.progressPercent === null
                      ? 'نامشخص'
                      : exactAmount(result.progressPercent, '٪')}
                  </dd>
                </div>
              )}
              <div>
                <dt>قاعدهٔ ماهانه</dt>
                <dd className="font-semibold">
                  {result.archivedAt ? 'متوقف' : fundAllocationLabels[result.allocationMode]}
                  {!result.archivedAt &&
                    result.allocationValue &&
                    ' · ' +
                      exactAmount(
                        result.allocationValue,
                        result.allocationMode === 'PERCENT' ? '٪' : 'تومان',
                      )}
                </dd>
              </div>
              {(result.location || result.accountLabel) && (
                <div>
                  <dt>نگهداری دارایی</dt>
                  <dd className="break-words font-semibold">
                    {[result.accountLabel, result.location].filter(Boolean).join(' · ')}
                  </dd>
                </div>
              )}
            </dl>
          </section>
          <FundAnalysis fundId={id} access={access} version={version} />
        </>
      )}
    </div>
  );
}

function RuleForm({ fund, onSaved }: { fund: Fund; onSaved: (fund: Fund) => void }) {
  const [mode, setMode] = useState<Allocation>(fund.allocationMode);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const reason = String(fields.get('reason') ?? '').trim();
    const allocationValue =
      mode === 'MANUAL'
        ? null
        : parseFundDecimal(String(fields.get('allocationValue') ?? '').trim());
    if (!reason || (mode !== 'MANUAL' && !allocationValue)) {
      setError('دلیل تغییر و مقدار معتبر را وارد کنید.');
      return;
    }
    setError('');
    setSaving(true);
    try {
      const saved = await requestFinanceResource<Fund>(
        fundsEndpoint + '/' + fund.id + '/allocation-rule',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            allocationMode: mode,
            ...(allocationValue && { allocationValue }),
            reason,
          }),
        },
      );
      onSaved(saved);
    } catch (failure) {
      setError(
        failure instanceof FinanceRequestError && failure.status === 400
          ? 'مبلغ ثابت باید تومان صحیح باشد و درصد تا دو رقم اعشار و حداکثر ۱۰۰٪ است.'
          : 'ثبت تنظیمات ممکن نشد. وضعیت صندوق را بررسی کنید.',
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit}>
      <FormField id="fund-rule-mode" label="روش تخصیص">
        {(control) => (
          <Select
            {...control}
            value={mode}
            options={allocationChoices}
            disabled={saving}
            onValueChange={(value) => setMode(value as Allocation)}
          />
        )}
      </FormField>
      {mode !== 'MANUAL' && (
        <FormField
          id="fund-rule-value"
          label={mode === 'FIXED' ? 'مبلغ ثابت (تومان)' : 'درصد از سود پس از مالیات'}
          required
        >
          {(control) =>
            mode === 'FIXED' ? (
              <MoneyInput
                {...control}
                key={mode}
                name="allocationValue"
                defaultValue={mode === fund.allocationMode ? (fund.allocationValue ?? '') : ''}
                wholeToman
                required
                disabled={saving}
              />
            ) : (
              <Input
                {...control}
                key={mode}
                name="allocationValue"
                defaultValue={mode === fund.allocationMode ? (fund.allocationValue ?? '') : ''}
                inputMode="decimal"
                required
                disabled={saving}
              />
            )
          }
        </FormField>
      )}
      <FormField id="fund-rule-reason" label="دلیل تغییر" required>
        {(control) => (
          <Textarea {...control} name="reason" required maxLength={500} disabled={saving} />
        )}
      </FormField>
      {error && <p role="alert">{error}</p>}
      <Button type="submit" disabled={saving}>
        {saving ? 'در حال ثبت…' : 'ذخیرهٔ قاعده'}
      </Button>
    </form>
  );
}
