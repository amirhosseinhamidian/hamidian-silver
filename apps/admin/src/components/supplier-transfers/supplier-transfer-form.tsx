'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import {
  FinanceAccountPicker,
  type AccountOption,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { parseAdminWholeToman } from '@/lib/presentation/formatters';
import {
  attachTransferFiles,
  transferMutation,
  TransferRequestError,
  type Transfer,
  type TransferSupplier,
} from '@/lib/supplier-transfers/client';
import { periodRange } from '@/lib/supplier-transfers/report';
import {
  transferDocumentCategories,
  TransferAttachmentFields,
  useTransferAttachmentDraft,
} from './supplier-transfer-attachments';

export const natureLabels: Record<Transfer['nature'], string> = {
  PURCHASE: 'خرید مرتبط با فروش',
  ADVANCE: 'پیش‌پرداخت',
  INVENTORY: 'خرید موجودی اختصاصی',
};

function TransferCorrectionAttachments({ disabled }: { disabled: boolean }) {
  const id = useId();
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {transferDocumentCategories.map(([key, label]) => (
        <FormField key={key} id={`${id}-${key}`} label={label}>
          {(control) => (
            <Input
              {...control}
              type="file"
              name={key}
              accept="image/png,image/jpeg,image/webp,application/pdf"
              multiple
              disabled={disabled}
              className="text-xs"
            />
          )}
        </FormField>
      ))}
    </div>
  );
}

function correctionFiles(data: FormData) {
  return transferDocumentCategories.map(([key]) => {
    const files = data
      .getAll(key)
      .filter((file): file is File => file instanceof File && !!file.size);
    if (files.length > 5 || files.some((file) => file.size > 5 * 1024 * 1024)) {
      throw new Error('هر بخش تا پنج فایل و هر فایل تا پنج مگابایت می‌پذیرد.');
    }
    return { key, files };
  });
}

type AccountProps = {
  accounts: AccountOption[];
  canSelect: boolean;
  onAccountAdded?: (account: FinancialAccount) => void;
};

type Props = AccountProps & {
  mode: 'create' | 'correct' | 'return';
  transfer?: Transfer;
  suppliers: readonly TransferSupplier[];
  initialSupplier: string;
  canAttach: boolean;
  onSaved: (id: string, keepOpen: boolean) => void;
};

export function SupplierTransferForm({
  accounts,
  canSelect,
  onAccountAdded,
  mode,
  transfer,
  suppliers,
  initialSupplier,
  canAttach,
  onSaved,
}: Props) {
  const prefix = useId();
  const [supplierId, setSupplier] = useState(transfer?.supplierId ?? initialSupplier);
  const [supplierSearch, setSupplierSearch] = useState('');
  const [accountId, setAccount] = useState(mode === 'correct' ? (transfer?.accountId ?? '') : '');
  const [nature, setNature] = useState<Transfer['nature']>(transfer?.nature ?? 'PURCHASE');
  const [formKey, resetForm] = useState(0);
  const [keep, setKeep] = useState(false);
  const [warning, setWarning] = useState('');
  const [pending, setPending] = useState(false);
  const [saved, setSaved] = useState('');
  const [retry, setRetry] = useState(false);
  const frozen = pending || !!saved || retry;
  const [notice, setNotice] = useState('');
  const attachmentDraft = useTransferAttachmentDraft();
  const inFlight = useRef(false);
  const operation = useRef<{ id: string; payload: object } | null>(null);
  const returning = mode === 'return';
  const creating = mode === 'create';
  const blank = !transfer || returning;
  const date = periodRange('daily').to;
  const options = suppliers.filter(
    (supplier) =>
      supplier.id === supplierId ||
      (supplier.isActive &&
        supplier.name
          .toLocaleLowerCase('fa')
          .includes(supplierSearch.trim().toLocaleLowerCase('fa'))),
  );
  if (
    transfer &&
    !options.some((supplier) => supplier.id === transfer.supplierId) &&
    supplierId === transfer.supplierId
  ) {
    options.push({ id: transfer.supplierId, name: transfer.supplierName, isActive: false });
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setWarning('');
    setNotice('');
    const data = new FormData(event.currentTarget);
    let transferId = saved;
    try {
      const files = mode === 'correct' && canAttach ? correctionFiles(data) : [];
      if (!transferId) {
        if (!operation.current) {
          const amount = readAmount(data, 'amount');
          const purchase = readAmount(data, 'purchase');
          const paidDay = String(data.get('paidDay') ?? '');
          const reason = String(data.get('reason') ?? '').trim();
          if (
            !paidDay ||
            !amount ||
            (mode !== 'create' && !reason) ||
            (!returning && !supplierId)
          ) {
            throw new Error('تأمین‌کننده، تاریخ، مبلغ و دلیل لازم را وارد کنید.');
          }
          const payload = returning
            ? { returnedDay: paidDay, amountToman: amount, accountId: accountId || null, reason }
            : {
                supplierId,
                accountId: accountId || null,
                paidDay,
                amountToman: amount,
                nature,
                purchaseDay: String(data.get('purchaseDay') || '') || null,
                purchaseToman: purchase,
                note: String(data.get('note') ?? '').trim() || null,
                ...(mode === 'correct' ? { version: transfer?.version, reason } : {}),
              };
          operation.current = { id: crypto.randomUUID(), payload };
        }
        const id = transfer?.id;
        const result = await transferMutation<Transfer>(
          returning ? `/${id}/returns` : creating ? '' : `/${id}`,
          mode === 'correct' ? 'PATCH' : 'POST',
          { ...operation.current.payload, id: operation.current.id },
        );
        transferId = result.id;
        setSaved(transferId);
        setRetry(false);
      }
      if (creating && canAttach) await attachmentDraft.upload(transferId);
      for (const { key, files: batch } of files) await attachTransferFiles(transferId, key, batch);

      onSaved(transferId, creating && keep);
      if (creating && keep) {
        operation.current = null;
        setSaved('');
        setSupplierSearch('');
        setNature('PURCHASE');
        resetForm((value) => value + 1);
        setNotice('واریزی ثبت شد. فرم برای ثبت واریزی بعدی آماده است.');
      }
    } catch (error) {
      if (!transferId && operation.current) {
        const rejected =
          error instanceof TransferRequestError &&
          [400, 401, 403, 404, 409, 413].includes(error.status);
        if (rejected) operation.current = null;
        setRetry(!rejected);
      }
      setWarning(
        `${transferId ? 'واریزی ثبت شد. برای تکمیل مستندات دوباره تلاش کنید. ' : ''}${error instanceof Error ? error.message : 'ثبت انجام نشد.'}`,
      );
    } finally {
      setPending(false);
      inFlight.current = false;
    }
  }

  return (
    <form key={formKey} onSubmit={submit} className="space-y-4" aria-busy={pending}>
      {notice && (
        <p role="status" className="text-sm text-[var(--admin-color-success)]">
          {notice}
        </p>
      )}
      <fieldset disabled={frozen} className="min-w-0 space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          {!returning && (
            <div className="space-y-2">
              <FormField id={`${prefix}-search`} label="جست‌وجوی تأمین‌کننده">
                {(control) => (
                  <Input
                    {...control}
                    type="search"
                    value={supplierSearch}
                    onChange={(event) => setSupplierSearch(event.target.value)}
                  />
                )}
              </FormField>
              <FormField id={`${prefix}-supplier`} label="تأمین‌کننده" required>
                {(control) => (
                  <Select
                    {...control}
                    value={supplierId}
                    onValueChange={setSupplier}
                    disabled={frozen}
                    options={options.map((supplier) => ({
                      value: supplier.id,
                      label: supplier.name,
                    }))}
                  />
                )}
              </FormField>
            </div>
          )}
          <DualCalendarPicker
            kind="date"
            name="paidDay"
            required
            label={returning ? 'تاریخ دریافت وجه' : 'تاریخ واریز'}
            defaultValue={blank ? date : transfer.paidDay}
          />
        </div>
        <FormField
          id={`${prefix}-amount`}
          label={returning ? 'مبلغ برگشت (تومان)' : 'مبلغ واریز (تومان)'}
          required
        >
          {(control) => (
            <MoneyInput
              {...control}
              name="amount"
              wholeToman
              defaultValue={blank ? '' : transfer.amountToman}
            />
          )}
        </FormField>
        {canSelect && (
          <FinanceAccountPicker
            accounts={accounts}
            purpose={returning ? 'REFUND' : 'PAYOUT'}
            value={accountId}
            onChange={setAccount}
            disabled={frozen}
            onAccountAdded={onAccountAdded}
          />
        )}
        {!creating && (
          <FormField
            id={`${prefix}-reason`}
            label={returning ? 'دلیل برگشت وجه' : 'دلیل اصلاح'}
            required
          >
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </FormField>
        )}
        {!returning && (
          <>
            <FormField id={`${prefix}-note`} label="توضیح (اختیاری)">
              {(control) => (
                <Textarea
                  {...control}
                  name="note"
                  defaultValue={transfer?.note ?? ''}
                  maxLength={500}
                />
              )}
            </FormField>
            <details
              className="rounded-lg border border-[var(--admin-color-border)] p-3"
              open={
                transfer?.purchaseToman ||
                transfer?.purchaseDay ||
                (transfer && transfer.nature !== 'PURCHASE')
                  ? true
                  : undefined
              }
            >
              <summary className="cursor-pointer text-sm font-semibold">
                اختلاف مبلغ یا تاریخ خرید و ماهیت واریز
              </summary>
              <div className="mt-3 space-y-3">
                <Select
                  aria-label="ماهیت واریز"
                  value={nature}
                  disabled={frozen}
                  onValueChange={(value) => setNature(value as Transfer['nature'])}
                  options={Object.entries(natureLabels).map(([value, label]) => ({ value, label }))}
                />
                <FormField id={`${prefix}-purchase`} label="مبلغ خرید (تومان)">
                  {(control) => (
                    <MoneyInput
                      {...control}
                      name="purchase"
                      wholeToman
                      defaultValue={transfer?.purchaseToman ?? ''}
                    />
                  )}
                </FormField>
                <DualCalendarPicker
                  kind="date"
                  name="purchaseDay"
                  label="تاریخ خرید"
                  defaultValue={transfer?.purchaseDay ?? ''}
                />
              </div>
            </details>
          </>
        )}
      </fieldset>
      {canAttach && creating && (
        <TransferAttachmentFields draft={attachmentDraft} pending={pending} />
      )}
      {canAttach && mode === 'correct' && <TransferCorrectionAttachments disabled={pending} />}
      {creating && (
        <Checkbox
          label="فرم برای واریزی بعدی باز بماند"
          checked={keep}
          onChange={(event) => setKeep(event.target.checked)}
          disabled={pending}
        />
      )}
      {retry && (
        <p role="status" className="text-sm">
          برای بررسی نتیجه، همان درخواست را دوباره ارسال کنید.
        </p>
      )}
      {warning && (
        <p role="alert" className="text-sm text-[var(--admin-color-danger)]">
          {warning}
        </p>
      )}
      <div className="flex flex-wrap justify-end gap-2">
        {!!saved && (
          <Button
            type="button"
            variant="outline"
            disabled={creating && pending}
            onClick={() => onSaved(saved, false)}
          >
            پایان ثبت
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending
            ? 'در حال ثبت…'
            : saved
              ? 'تکمیل مستندات'
              : returning
                ? 'ثبت برگشت وجه'
                : creating
                  ? 'ثبت واریزی'
                  : 'ثبت اصلاح'}
        </Button>
      </div>
    </form>
  );
}

function readAmount(data: FormData, field: string) {
  const raw = String(data.get(field) ?? '').trim();
  if (!raw) return null;
  const amount = parseAdminWholeToman(raw);
  if (amount === null || !/^[1-9]\d{0,14}$/.test(String(amount))) {
    throw new Error('مبلغ باید عدد صحیح مثبت به تومان باشد.');
  }
  return String(amount);
}
