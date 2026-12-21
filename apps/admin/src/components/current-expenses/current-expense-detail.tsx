'use client';

import { useState, type FormEvent } from 'react';
import {
  FinanceReceiptFiles,
  receiptFiles,
  uploadFinanceReceipts,
} from '@/components/finance/finance-receipt-files';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import {
  endpoint,
  type Category,
  type Expense,
  type ExpenseDetail,
  type FinanceDocument,
} from '@/lib/current-expenses/model';
import { toman } from '@/lib/finance/report-money';
import { persianDay } from '@/lib/finance/report-period';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';

export function CurrentExpenseDetails({
  id,
  version,
  categories,
  canCorrect,
  readReceipts,
  writeReceipts,
  onEdit,
}: {
  id: string;
  version: number;
  categories: readonly Category[];
  canCorrect: boolean;
  readReceipts: boolean;
  writeReceipts: boolean;
  onEdit: (row: Expense) => void;
}) {
  const state = useFinanceResource<ExpenseDetail>(`${endpoint}/${id}`, version);
  if (state.error) return <p role="alert">{state.error}</p>;
  const row = state.value;
  if (!row) return <p role="status">در حال دریافت جزئیات…</p>;
  return (
    <div className="space-y-4 text-sm">
      <dl className="grid gap-3 sm:grid-cols-2">
        {[
          ['مورد هزینه', row.description],
          ['دسته', row.categoryName],
          ['مبلغ', toman(row.amountToman)],
          ['تاریخ پرداخت', persianDay(row.paidDay)],
          ['تاریخ مربوط', row.expenseDay ? persianDay(row.expenseDay) : 'ثبت نشده'],
          [
            'حساب',
            row.accountLabel ??
              (row.externalSource ? `خارج از فهرست · ${row.externalSource}` : 'تعیین نشده'),
          ],
          ['ثبت دفتر', row.posted ? 'ثبت شده' : 'سند ندارد'],
          ['سررسید یادآوری', row.reminderDay ? persianDay(row.reminderDay) : 'ثبت نشده'],
        ].map(([label, value]) => (
          <div key={label} className="rounded-lg bg-[var(--admin-color-surface-muted)] p-3">
            <dt>{label}</dt>
            <dd className="mt-1 break-words font-semibold">{value}</dd>
          </div>
        ))}
      </dl>
      {canCorrect && (
        <Button variant="outline" onClick={() => onEdit(row)}>
          اصلاح ثبت
        </Button>
      )}
      {(readReceipts || writeReceipts) && (
        <Documents id={id} read={readReceipts} write={writeReceipts} />
      )}
      <section className="space-y-2">
        <h3 className="font-bold">سابقهٔ تغییرات</h3>
        {row.revisions.map(({ version, reason, createdAt, values }) => (
          <details
            key={version}
            className="rounded-lg border border-[var(--admin-color-border)] p-3"
          >
            <summary className="cursor-pointer">
              نسخه {formatAdminInteger(version)} · {formatAdminDateTime(createdAt)} ·{' '}
              {reason ?? 'ثبت اولیه'}
            </summary>
            <p className="mt-2">
              {toman(values.amountToman)} · {persianDay(values.paidDay)} ·{' '}
              {categories.find((item) => item.id === values.categoryId)?.name ?? values.categoryId}
            </p>
            <p className="break-words">{values.description}</p>
            {values.expenseDay && <p>تاریخ مربوط {persianDay(values.expenseDay)}</p>}
            {values.reminderDay && <p>یادآور {persianDay(values.reminderDay)}</p>}
            {values.externalSource && (
              <p className="break-words">منشأ پرداخت {values.externalSource}</p>
            )}
          </details>
        ))}
      </section>
    </div>
  );
}

function Documents({ id, read, write }: { id: string; read: boolean; write: boolean }) {
  const resource = `${endpoint}/${id}`;
  const [revision, setRevision] = useState(0);
  const [pending, setPending] = useState(false);
  const [feedback, setFeedback] = useState<{ error: boolean; message: string }>();
  const documents = useFinanceResource<FinanceDocument[]>(
    read ? `${resource}/documents` : null,
    revision,
  );

  async function attach(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    setPending(true);
    setFeedback(undefined);
    try {
      const files = receiptFiles(data);
      if (!files.length) throw new Error('دست‌کم یک فایل انتخاب کنید.');
      await uploadFinanceReceipts(resource, files);
      form.reset();
      setRevision((value) => value + 1);
      setFeedback({ error: false, message: 'مستند ثبت شد.' });
    } catch (issue) {
      setFeedback({
        error: true,
        message: issue instanceof Error ? issue.message : 'ثبت مستند انجام نشد.',
      });
    } finally {
      setPending(false);
    }
  }

  return (
    <section className="space-y-2">
      <h3 className="font-bold">رسید و فاکتور</h3>
      {documents.loading && <p role="status">در حال دریافت مستندات…</p>}
      {documents.error && <p role="alert">{documents.error}</p>}
      {documents.value?.length === 0 && <p>مستندی ثبت نشده است.</p>}
      {documents.value?.map((document, index) => (
        <a
          className="block text-[var(--admin-color-primary)] underline"
          key={document.id}
          href={`${resource}/documents/${document.id}`}
        >
          دریافت مستند {formatAdminInteger(index + 1)}
        </a>
      ))}
      {write && (
        <form onSubmit={attach} className="space-y-2">
          <FinanceReceiptFiles label="رسید یا فاکتور (اختیاری)" disabled={pending} />
          <Button type="submit" variant="outline" disabled={pending}>
            {pending ? 'در حال بارگذاری…' : 'افزودن مستند'}
          </Button>
          {feedback && <p role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
        </form>
      )}
    </section>
  );
}
