'use client';

import { useRef, useState, type FormEvent } from 'react';
import type { components } from '@hamidian/contracts';
import {
  requestFinanceAccount,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { Input } from '@/components/ui/form-control';
import { FormField } from '@/components/ui/form-field';
import { Select } from '@/components/ui/select';
import {
  exactPaymentAmount,
  paymentTehranTimestamp,
  requestPaymentAccounting,
} from '@/lib/payments/payment-accounting-client';
import { formatAdminDateTime, formatAdminToman } from '@/lib/presentation/formatters';

type Schemas = components['schemas'];
const providers = [
  { value: 'irandargah', label: 'ایران‌درگاه' },
  { value: 'mellat', label: 'بانک ملت' },
  { value: 'zarinpal', label: 'زرین‌پال' },
  { value: 'zibal', label: 'زیبال' },
];
const exactMoney = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 0 });

export function GatewaySettlementForm() {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const posting = useRef(false);
  const [error, setError] = useState('');
  const [record, setRecord] = useState<Schemas['PaymentGatewaySettlementDto'] | null>(null);
  const [banks, setBanks] = useState<FinancialAccount[]>([]);
  const [accountId, setAccountId] = useState('');
  const [provider, setProvider] = useState('');
  const [receivedAt, setReceivedAt] = useState('');
  const [receipts, setReceipts] = useState<Schemas['UnsettledPaymentReceiptsDto'] | null>(null);
  const [selection, setSelection] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const query = useRef(0);

  const gross =
    receipts?.items.reduce(
      (total, row) =>
        total + (selection.includes(row.attemptId) ? BigInt(row.amountToman) : BigInt(0)),
      BigInt(0),
    ) ?? BigInt(0);

  async function begin() {
    setOpen(true);
    setError('');
    try {
      setBanks(
        (await requestFinanceAccount<FinancialAccount[]>()).filter(({ kind }) => kind === 'BANK'),
      );
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'فهرست حساب‌های بانکی دریافت نشد.');
    }
  }

  async function choose(next: string) {
    const currentQuery = ++query.current;
    setProvider(next);
    setSelection([]);
    setReceipts(null);
    setError('');
    setLoading(true);
    try {
      const result = await requestPaymentAccounting<Schemas['UnsettledPaymentReceiptsDto']>(
        `/api/gateway-settlements/receipts?provider=${encodeURIComponent(next)}`,
      );
      if (query.current === currentQuery) setReceipts(result);
    } catch (issue) {
      if (query.current === currentQuery)
        setError(issue instanceof Error ? issue.message : 'دریافت‌ها بارگیری نشدند.');
    } finally {
      if (query.current === currentQuery) setLoading(false);
    }
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (posting.current) return;
    const form = new FormData(event.currentTarget);
    const field = (name: string) => String(form.get(name) ?? '').trim();
    const netToman = exactPaymentAmount(field('net'));
    const feeToman = exactPaymentAmount(field('fee'));
    const settledAt = paymentTehranTimestamp(receivedAt);
    if (!netToman || !feeToman || !settledAt || !accountId || !selection.length) {
      setError('دریافت‌ها، حساب بانک، مبلغ خالص، کارمزد و زمان تسویه را مشخص کنید.');
      return;
    }
    if (BigInt(netToman) + BigInt(feeToman) !== gross) {
      setError('خالص واریزی و کارمزد باید با جمع دریافت‌های انتخابی برابر باشند.');
      return;
    }

    posting.current = true;
    setBusy(true);
    setError('');
    try {
      const data: Schemas['RecordPaymentGatewaySettlementDto'] = {
        provider,
        reference: field('reference'),
        bankAccountId: accountId,
        bankReference: field('bankReference'),
        grossToman: gross.toString(),
        netToman,
        feeToman,
        settledAt,
        evidenceRef: field('evidence'),
        attemptIds: selection,
      };
      setRecord(await requestPaymentAccounting('/api/gateway-settlements', data));
      setOpen(false);
      setAccountId('');
      setProvider('');
      setSelection([]);
      setReceipts(null);
      setReceivedAt('');
    } catch (issue) {
      setError(issue instanceof Error ? issue.message : 'تسویه ثبت نشد.');
    } finally {
      posting.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 py-4">
      <Button variant="outline" onClick={() => void begin()}>
        ثبت تسویهٔ درگاه
      </Button>
      {record && (
        <p role="status" className="text-sm">
          تسویهٔ <bdi>{record.reference}</bdi> با واریزی خالص{' '}
          {exactMoney.format(BigInt(record.netToman))} تومان ثبت شد.
        </p>
      )}
      <Dialog
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
      >
        <DialogContent
          size="lg"
          title="ثبت تسویهٔ درگاه"
          description="دریافت‌ها و کارمزد را با صورت‌حساب درگاه و واریزی بانک تطبیق دهید."
          footer={
            <>
              <DialogClose asChild>
                <Button variant="outline" disabled={busy}>
                  انصراف
                </Button>
              </DialogClose>
              <Button
                type="submit"
                form="gateway-settlement"
                disabled={!selection.length || !accountId || !receivedAt}
                loading={busy}
              >
                ثبت تسویه
              </Button>
            </>
          }
        >
          <form
            id="gateway-settlement"
            onSubmit={(event) => void submit(event)}
            className="space-y-4"
          >
            {error && (
              <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
                {error}
              </p>
            )}
            <fieldset disabled={busy} className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="settlement-provider" label="درگاه" required>
                  {({ id }) => (
                    <Select
                      id={id}
                      value={provider}
                      options={providers}
                      onValueChange={(value) => void choose(value)}
                      disabled={busy}
                      required
                    />
                  )}
                </FormField>
                <FormField id="settlement-bank" label="بانک مقصد" required>
                  {({ id }) => (
                    <Select
                      id={id}
                      value={accountId}
                      options={banks.map(({ id: value, label }) => ({ value, label }))}
                      onValueChange={setAccountId}
                      disabled={busy || !banks.length}
                      required
                    />
                  )}
                </FormField>
              </div>
              {loading && <p role="status">در حال بارگیری دریافت‌ها…</p>}
              {receipts && (
                <fieldset className="space-y-2 rounded-lg border border-[var(--admin-color-border)] p-3">
                  <legend className="px-1 text-sm font-bold">دریافت‌های تسویه‌نشده</legend>
                  {!receipts.items.length && (
                    <p className="text-sm">دریافت ثبت‌شدهٔ قابل تسویه وجود ندارد.</p>
                  )}
                  {receipts.hasMore && (
                    <p className="text-xs">۲۵۰ دریافت قدیمی‌تر نمایش داده شده‌اند.</p>
                  )}
                  <ul className="max-h-44 divide-y divide-[var(--admin-color-border)] overflow-y-auto">
                    {receipts.items.map((row) => (
                      <li key={row.attemptId}>
                        <label className="flex items-start gap-2 py-2 text-sm">
                          <input
                            type="checkbox"
                            className="mt-1"
                            checked={selection.includes(row.attemptId)}
                            onChange={({ currentTarget }) => {
                              const checked = currentTarget.checked;
                              setSelection((selected) =>
                                checked
                                  ? [...selected, row.attemptId]
                                  : selected.filter((id) => id !== row.attemptId),
                              );
                            }}
                          />
                          <span className="min-w-0 break-words">
                            سفارش <bdi>{row.orderNumber}</bdi> · {formatAdminToman(row.amountToman)}{' '}
                            · {formatAdminDateTime(row.effectiveAt)}
                            <span className="block text-xs text-[var(--admin-color-muted)]">
                              مرجع <bdi>{row.reference}</bdi> · کارمزد{' '}
                              {row.feeToman === null ? 'نامعلوم' : formatAdminToman(row.feeToman)}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                  {selection.length > 0 && (
                    <p className="text-sm font-bold">جمع ناخالص {exactMoney.format(gross)} تومان</p>
                  )}
                </fieldset>
              )}
              <div className="grid gap-3 sm:grid-cols-2">
                <FormField id="settlement-reference" label="مرجع تسویهٔ درگاه" required>
                  {({ id }) => (
                    <Input id={id} name="reference" dir="ltr" maxLength={160} required />
                  )}
                </FormField>
                <FormField id="settlement-bank-reference" label="مرجع واریز بانک" required>
                  {({ id }) => (
                    <Input
                      id={id}
                      name="bankReference"
                      dir="ltr"
                      minLength={4}
                      maxLength={120}
                      required
                    />
                  )}
                </FormField>
                <FormField id="settlement-net" label="خالص واریزی (تومان)" required>
                  {({ id }) => <Input id={id} name="net" dir="ltr" inputMode="numeric" required />}
                </FormField>
                <FormField id="settlement-fee" label="کارمزد کل تسویه (تومان)" required>
                  {({ id }) => <Input id={id} name="fee" dir="ltr" inputMode="numeric" required />}
                </FormField>
                <FormField id="settlement-evidence" label="مرجع مستند" required>
                  {({ id }) => <Input id={id} name="evidence" maxLength={160} required />}
                </FormField>
                <DualCalendarPicker
                  label="زمان واریز به وقت تهران"
                  value={receivedAt}
                  onChange={setReceivedAt}
                  required
                />
              </div>
            </fieldset>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
