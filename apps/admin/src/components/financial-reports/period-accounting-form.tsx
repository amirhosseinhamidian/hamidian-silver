'use client';

import type { components } from '@hamidian/contracts';
import { useId, useRef, useState, type FormEvent } from 'react';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input, Textarea } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { periodRange } from '@/lib/finance/report-period';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { orderChannelLabels } from '@/lib/orders/orders-model';
import { toAsciiDigits } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
type Period = Schemas['AccountingPeriodStateDto'];
type EntryKind = Schemas['AccountingPeriodEntryDto']['kind'];
type Method = Schemas['AccountingPeriodAllocationDto']['method'];
type Option = { id: string; name: string };
export type PeriodAction = 'review' | 'close' | 'reopen' | 'allocate' | 'entries';

export const adjustmentLabels: Record<EntryKind, string> = {
  PURCHASE_COST: 'بهای خرید مستند یا تعدیل آن',
  ADVANCE_USED: 'مصرف پیش‌پرداخت قبلی',
  OTHER_PERIOD: 'خرید مربوط به دورهٔ دیگر',
  REMAINING_STOCK: 'بهای کالای باقی‌مانده',
  PURCHASE_RETURN: 'برگشت مستند خرید',
  COST_ESTIMATE: 'برآورد تأییدشدهٔ بها',
  DEPRECIATION: 'استهلاک تأییدشده',
  INCOME_TAX: 'مالیات واقعی یا تعدیل مصوب',
  TAX_ESTIMATE: 'برآورد مالیات',
};

export function PeriodAccountingForm({
  action,
  period,
  endpoint,
  canCorrect,
  onSaved,
}: {
  action: PeriodAction;
  period: Period;
  endpoint: string;
  canCorrect: boolean;
  onSaved: () => void;
}) {
  const id = useId();
  const [kind, setKind] = useState<EntryKind>('PURCHASE_COST');
  const [method, chooseMethod] = useState<Method>('DIRECT');
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const busy = useRef(false);
  const operation = useRef<string | null>(null);
  const suppliers = useFinanceResource<Option[]>(
    action === 'entries' || action === 'allocate'
      ? '/api/finance/supplier-transfers/suppliers'
      : null,
  );
  const categories = useFinanceResource<Option[]>(
    action === 'allocate' ? '/api/finance/current-expenses/categories' : null,
  );
  const supplierRequired = !['TAX_ESTIMATE', 'INCOME_TAX', 'DEPRECIATION'].includes(kind);
  const canReduce = canCorrect && ['PURCHASE_COST', 'INCOME_TAX', 'DEPRECIATION'].includes(kind);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy.current) return;
    busy.current = true;
    try {
      setError('');
      if (!operation.current) {
        const data = new FormData(event.currentTarget);
        const text = (name: string) => String(data.get(name) ?? '').trim();
        const common = { id: crypto.randomUUID(), reason: text('reason') };
        const month = { ...common, version: period.version, month: period.month };
        let body: object = month;
        if (action === 'review') {
          body = {
            ...month,
            costReviewed: data.has('costReviewed'),
            taxReviewed: data.has('taxReviewed'),
          };
        } else if (action === 'close') {
          body = { ...month, acknowledgeIncomplete: data.has('acknowledgeIncomplete') };
        } else if (action === 'allocate') {
          const weights =
            method === 'DIRECT'
              ? { [text('channel')]: 1 }
              : method === 'NET_SALES'
                ? {}
                : Object.fromEntries(
                    Object.keys(orderChannelLabels).flatMap((channel) => {
                      const value = text(channel);
                      return value ? [[channel, Number(toAsciiDigits(value))]] : [];
                    }),
                  );
          body = { ...month, source: text('source'), evidence: text('evidence'), method, weights };
        } else if (action === 'entries') {
          const amount = toAsciiDigits(text('amount')).replace(/[٬,]/g, '');
          if (!/^[1-9]\d{0,14}$/.test(amount))
            throw new Error('مبلغ صحیح و مثبت به تومان وارد کنید.');
          const originalPeriodDay = period.closedAt ? period.month : text('originalPeriodDay');
          body = {
            ...common,
            kind,
            effectiveDay: text('effectiveDay'),
            evidence: text('evidence'),
            amountToman: data.has('reduce') ? '-' + amount : amount,
            ...(supplierRequired && { supplierId: text('supplierId') }),
            ...(originalPeriodDay && { originalPeriodDay }),
          };
        }
        operation.current = JSON.stringify(body);
      }
      setPending(true);
      await requestFinanceResource(`${endpoint}/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: operation.current,
      });
      onSaved();
    } catch (issue) {
      const definitive = issue instanceof FinanceRequestError && issue.status < 500;
      setRetry(!!operation.current && !definitive);
      if (definitive) operation.current = null;
      setError(
        issue instanceof FinanceRequestError && issue.status === 409
          ? 'وضعیت دوره یا مستند تغییر کرده است. گزارش و چک‌لیست را دوباره بررسی کنید.'
          : issue instanceof Error
            ? issue.message
            : 'ثبت انجام نشد.',
      );
    } finally {
      busy.current = false;
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      <fieldset disabled={pending || retry} className="min-w-0 space-y-3">
        {action === 'review' && (
          <>
            <Checkbox
              name="costReviewed"
              defaultChecked={period.costReviewed}
              label="پوشش بها و هزینه‌های دوره را بررسی و تأیید کردم."
            />
            <Checkbox
              name="taxReviewed"
              defaultChecked={period.taxReviewed}
              label="مالیات واقعی یا صفرِ مستند را تأیید کردم."
            />
          </>
        )}
        {action === 'close' && (
          <>
            <p>
              پس از بستن دوره، اصلاح اسناد این ماه با بازگشایی یا تعدیل مستند در دورهٔ باز انجام
              می‌شود.
            </p>
            {period.report.checks.some(({ count }) => count > 0) && (
              <Checkbox
                name="acknowledgeIncomplete"
                label="موارد باز چک‌لیست را بررسی کردم و بستن دوره را تأیید می‌کنم."
                required
              />
            )}
          </>
        )}
        {action === 'allocate' && (
          <>
            <FormField id={`${id}-source`} label="منبع هزینه" required>
              {(control) => (
                <Select
                  {...control}
                  name="source"
                  required
                  options={[
                    { value: '', label: 'انتخاب منبع' },
                    ...(suppliers.value ?? []).map((row) => ({
                      value: 'SUPPLIER:' + row.id,
                      label: 'خرید · ' + row.name,
                    })),
                    ...(categories.value ?? []).map((row) => ({
                      value: 'CATEGORY:' + row.id,
                      label: 'هزینهٔ جاری · ' + row.name,
                    })),
                    { value: 'PLATING_SUPPLY', label: 'آبکاری تأمین' },
                    { value: 'PLATING_OPERATING', label: 'آبکاری عملیاتی' },
                    { value: 'DEPRECIATION', label: 'استهلاک' },
                    { value: 'TAX', label: 'مالیات' },
                  ]}
                />
              )}
            </FormField>
            <Select
              aria-label="روش تخصیص"
              value={method}
              onValueChange={(value) => chooseMethod(value as Method)}
              options={[
                { value: 'DIRECT', label: 'کانال مستقیم' },
                { value: 'DRIVER', label: 'محرک مستند' },
                { value: 'NET_SALES', label: 'برآورد به نسبت فروش خالص' },
              ]}
            />
            {method === 'DIRECT' && (
              <Select
                name="channel"
                aria-label="کانال دریافت‌کنندهٔ هزینه"
                required
                options={Object.entries(orderChannelLabels).map(([value, label]) => ({
                  value,
                  label,
                }))}
              />
            )}
            {method === 'DRIVER' && (
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.entries(orderChannelLabels).map(([channel, label]) => (
                  <FormField key={channel} id={`${id}-${channel}`} label={`محرک ${label}`}>
                    {(control) => (
                      <Input {...control} name={channel} inputMode="numeric" maxLength={10} />
                    )}
                  </FormField>
                ))}
              </div>
            )}
          </>
        )}
        {action === 'entries' && (
          <>
            <Select
              aria-label="نوع تعدیل یا مستند"
              value={kind}
              onValueChange={(value) => setKind(value as EntryKind)}
              options={Object.entries(adjustmentLabels).map(([value, label]) => ({ value, label }))}
            />
            {supplierRequired && (
              <FormField id={`${id}-supplier`} label="تأمین‌کننده" required>
                {(control) => (
                  <Select
                    {...control}
                    name="supplierId"
                    required
                    options={[
                      { value: '', label: 'انتخاب تأمین‌کننده' },
                      ...(suppliers.value ?? []).map(({ id, name }) => ({
                        value: id,
                        label: name,
                      })),
                    ]}
                  />
                )}
              </FormField>
            )}
            <DualCalendarPicker
              kind="date"
              name="effectiveDay"
              label="تاریخ مؤثر"
              required
              defaultValue={period.closedAt ? periodRange('daily').to : period.month}
            />
            {canCorrect && !period.closedAt && (
              <DualCalendarPicker
                kind="date"
                name="originalPeriodDay"
                label="دورهٔ بستهٔ اصلی، در صورت تعدیل دیرهنگام"
              />
            )}
            <FormField id={`${id}-amount`} label="مبلغ (تومان)" required>
              {(control) => <MoneyInput {...control} name="amount" wholeToman />}
            </FormField>
            {canReduce && <Checkbox name="reduce" label="اصلاح کاهشی" />}
          </>
        )}
        {(action === 'allocate' || action === 'entries') && (
          <FormField id={`${id}-evidence`} label="مرجع سند یا شاهد" required>
            {(control) => <Input {...control} name="evidence" maxLength={160} />}
          </FormField>
        )}
        <FormField id={`${id}-reason`} label="دلیل ثبت" required>
          {(control) => <Textarea {...control} name="reason" maxLength={500} />}
        </FormField>
      </fieldset>
      {(suppliers.error || categories.error || error) && (
        <p role="alert">{error || suppliers.error || categories.error}</p>
      )}
      {retry && <p role="status">برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.</p>}
      <Button type="submit" disabled={pending}>
        {pending ? 'در حال ثبت…' : 'تأیید و ثبت'}
      </Button>
    </form>
  );
}
