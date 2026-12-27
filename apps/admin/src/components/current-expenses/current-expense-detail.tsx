'use client';

import { FinanceDocuments } from '@/components/finance/finance-documents';
import { useFinanceResource } from '@/components/finance/use-finance-resource';
import { Button } from '@/components/ui/button';
import {
  endpoint,
  type Category,
  type Expense,
  type ExpenseDetail,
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
        <FinanceDocuments
          path={`${endpoint}/${id}/documents`}
          read={readReceipts}
          write={writeReceipts}
          title="رسید و فاکتور"
          label="رسید یا فاکتور"
        />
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
