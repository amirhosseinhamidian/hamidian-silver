'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
import { AttachmentFilePicker } from '@/components/finance/attachment-file-picker';
import { financeDocumentSelection } from '@/components/finance/attachment-types';
import {
  FinanceReceiptFiles,
  receiptFiles,
  uploadFinanceReceipts,
} from '@/components/finance/finance-receipt-files';
import {
  FinanceAccountPicker,
  type FinancialAccount,
} from '@/components/finance-accounts/finance-account-picker';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogTrigger } from '@/components/ui/dialog';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { FormField } from '@/components/ui/form-field';
import { Input, Textarea } from '@/components/ui/form-control';
import { MoneyInput } from '@/components/ui/money-input';
import { Select } from '@/components/ui/select';
import { endpoint, type Category, type Expense } from '@/lib/current-expenses/model';
import { periodRange } from '@/lib/finance/report-period';
import { FinanceRequestError, requestFinanceResource } from '@/lib/finance/resource-client';
import { parseAdminWholeToman } from '@/lib/presentation/formatters';
import { ExpenseCategoryForm } from './expense-categories';

export function CurrentExpenseForm({
  expense,
  kind,
  categories,
  initialCategory,
  accounts,
  canSelect,
  canAttach,
  onCategoryAdded,
  onAccountAdded,
  onSave,
}: {
  expense?: Expense;
  kind: Expense['kind'];
  categories: readonly Category[];
  initialCategory: string;
  accounts: readonly FinancialAccount[];
  canSelect: boolean;
  canAttach: boolean;
  onCategoryAdded?: (value: Category) => void;
  onAccountAdded?: (value: FinancialAccount) => void;
  onSave: (id: string) => void;
}) {
  const id = useId();
  const [adding, setAdding] = useState(false);
  const [category, setCategory] = useState(expense?.categoryId ?? initialCategory);
  const [account, setAccount] = useState(expense?.accountId ?? '');
  const [pending, setPending] = useState(false);
  const [retry, setRetry] = useState(false);
  const [saved, setSaved] = useState('');
  const [warning, setWarning] = useState('');
  const [attachments, setAttachments] = useState<File[]>([]);
  const op = useRef<{ id: string; payload: object } | null>(null);
  const inFlight = useRef(false);
  const asset = kind === 'FIXED_ASSET';
  const standardAttachments = !expense && !asset;
  const frozen = pending || retry || !!saved;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    inFlight.current = true;
    setPending(true);
    setWarning('');
    const data = new FormData(event.currentTarget);
    let record = saved;
    try {
      const receipts = !canAttach ? [] : standardAttachments ? attachments : receiptFiles(data);
      if (!record) {
        if (!op.current) {
          const amount = parseAdminWholeToman(String(data.get('amountToman') ?? ''));
          const paidDay = String(data.get('paidDay') ?? '');
          const description = String(data.get('description') ?? '').trim();
          const reason = String(data.get('reason') ?? '').trim();
          if (
            !category ||
            !paidDay ||
            !description ||
            (expense && !reason) ||
            amount === null ||
            !/^[1-9]\d{0,14}$/.test(String(amount))
          ) {
            throw new Error('دسته، تاریخ، مبلغ صحیح، مورد هزینه و در اصلاح دلیل را وارد کنید.');
          }
          const payload = {
            categoryId: category,
            accountId: account || null,
            paidDay,
            description,
            amountToman: String(amount),
            externalSource: account
              ? null
              : String(data.get('externalSource') ?? '').trim() || null,
            expenseDay: String(data.get('expenseDay') ?? '') || null,
            reminderDay: asset ? null : String(data.get('reminderDay') ?? '') || null,
            ...(expense ? { version: expense.version, reason } : { kind }),
          };
          op.current = { id: crypto.randomUUID(), payload };
        }
        const result = await requestFinanceResource<Expense>(
          expense ? `${endpoint}/${expense.id}` : endpoint,
          {
            method: expense ? 'PATCH' : 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...op.current.payload, id: op.current.id }),
          },
        );
        record = result.id;
        setSaved(record);
        setRetry(false);
      }
      await uploadFinanceReceipts(`${endpoint}/${record}`, receipts);
      if (standardAttachments) setAttachments([]);
      onSave(record);
    } catch (error) {
      if (!record && op.current) {
        const rejected =
          error instanceof FinanceRequestError &&
          [400, 401, 403, 404, 409, 413].includes(error.status);
        if (rejected) op.current = null;
        setRetry(!rejected);
      }
      setWarning(
        `${record ? 'پرداخت ثبت شد. بارگذاری مستند قابل تکرار است. ' : ''}${error instanceof Error ? error.message : 'ثبت انجام نشد.'}`,
      );
    } finally {
      setPending(false);
      inFlight.current = false;
    }
  }

  return (
    <form className="space-y-3" onSubmit={submit} aria-busy={pending}>
      <fieldset disabled={frozen} className="min-w-0 space-y-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="space-y-2">
            <FormField id={`${id}-category`} label="دسته هزینه" required>
              {(control) => (
                <Select
                  {...control}
                  value={category || 'choose-category'}
                  onValueChange={(value) => {
                    if (value && value !== 'choose-category') setCategory(value);
                  }}
                  disabled={frozen}
                  options={[
                    { value: 'choose-category', label: 'انتخاب کنید', disabled: true },
                    ...categories
                      .filter((item) => item.isActive || item.id === expense?.categoryId)
                      .map((item) => ({
                        value: item.id,
                        label: item.name + (item.isActive ? '' : ' (غیرفعال)'),
                      })),
                  ]}
                />
              )}
            </FormField>
            {onCategoryAdded && (
              <Dialog open={adding} onOpenChange={setAdding}>
                <DialogTrigger asChild>
                  <Button variant="outline" type="button" size="sm" disabled={frozen}>
                    افزودن دسته
                  </Button>
                </DialogTrigger>
                <DialogContent title="افزودن دسته هزینه">
                  <ExpenseCategoryForm
                    onSaved={(item) => {
                      onCategoryAdded(item);
                      setCategory(item.id);
                      setAdding(false);
                    }}
                  />
                </DialogContent>
              </Dialog>
            )}
          </div>
          <DualCalendarPicker
            kind="date"
            name="paidDay"
            label="تاریخ پرداخت"
            required
            defaultValue={expense?.paidDay ?? periodRange('daily').to}
          />
        </div>
        <FormField id={`${id}-amount`} label="مبلغ (تومان)" required>
          {(control) => (
            <MoneyInput
              {...control}
              name="amountToman"
              wholeToman
              defaultValue={expense?.amountToman ?? ''}
            />
          )}
        </FormField>
        {canSelect && (
          <FinanceAccountPicker
            accounts={accounts}
            purpose="PAYOUT"
            value={account}
            onChange={setAccount}
            onAccountAdded={onAccountAdded}
            disabled={frozen}
          />
        )}
        <FormField
          id={`${id}-description`}
          label={asset ? 'شرح خرید دارایی' : 'مورد هزینه / توضیحات'}
          required
        >
          {(control) => (
            <Textarea
              {...control}
              name="description"
              maxLength={500}
              defaultValue={expense?.description ?? ''}
            />
          )}
        </FormField>
        <details
          className="space-y-3 rounded-lg border border-[var(--admin-color-border)] p-3"
          open={
            expense?.expenseDay || expense?.reminderDay || expense?.externalSource
              ? true
              : undefined
          }
        >
          <summary className="cursor-pointer text-sm font-semibold">
            تاریخ مربوط، منشأ پرداخت{asset ? '' : ' و یادآور'}
          </summary>
          <DualCalendarPicker
            kind="date"
            name="expenseDay"
            label={asset ? 'تاریخ خرید در صورت اختلاف' : 'تاریخ هزینه در صورت اختلاف'}
            defaultValue={expense?.expenseDay ?? ''}
          />
          {!account && (
            <FormField id={`${id}-external`} label="توضیح منشأ پرداخت خارج از فهرست (اختیاری)">
              {(control) => (
                <Input
                  {...control}
                  name="externalSource"
                  maxLength={150}
                  defaultValue={expense?.externalSource ?? ''}
                />
              )}
            </FormField>
          )}
          {!asset && (
            <DualCalendarPicker
              kind="date"
              name="reminderDay"
              label="موعد یادآوری پرداخت بعدی (اختیاری)"
              defaultValue={expense?.reminderDay ?? ''}
            />
          )}
        </details>
        {expense && (
          <FormField id={`${id}-reason`} label="دلیل اصلاح" required>
            {(control) => <Textarea {...control} name="reason" maxLength={500} />}
          </FormField>
        )}
      </fieldset>
      {canAttach &&
        (standardAttachments ? (
          <AttachmentFilePicker
            label="رسید یا فاکتور (اختیاری)"
            {...financeDocumentSelection}
            files={attachments}
            onFilesChange={setAttachments}
            disabled={pending}
          />
        ) : (
          <FinanceReceiptFiles disabled={pending} label="رسید یا فاکتور (اختیاری)" />
        ))}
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
      <div className="flex justify-end gap-2">
        {saved && (
          <Button
            type="button"
            variant="outline"
            disabled={standardAttachments && pending}
            onClick={() => onSave(saved)}
          >
            پایان ثبت
          </Button>
        )}
        <Button type="submit" disabled={pending}>
          {pending
            ? 'در حال ثبت…'
            : saved
              ? 'تکمیل مستند'
              : expense
                ? 'ثبت اصلاح'
                : asset
                  ? 'ثبت خرید دارایی'
                  : 'ثبت هزینه'}
        </Button>
      </div>
    </form>
  );
}
