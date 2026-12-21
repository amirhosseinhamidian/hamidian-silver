import type { components } from '@hamidian/contracts';
import type { DateRange } from '@/lib/finance/report-period';
import { calendarDayMilliseconds } from '@/lib/presentation/dual-calendar';

export type Category = components['schemas']['ExpenseCategoryDto'];
export type Expense = components['schemas']['CurrentExpenseDto'];
export type ExpenseDetail = components['schemas']['CurrentExpenseDetailDto'];
export type ExpenseList = components['schemas']['CurrentExpenseListDto'];
export type ReportRow = components['schemas']['CurrentExpenseReportRowDto'];
export type ExpenseReminders = components['schemas']['ExpenseRemindersDto'];
export type FinanceDocument = components['schemas']['FinanceDocumentDto'];

export const endpoint = '/api/finance/current-expenses';

export function summarizeCurrentExpenses(rows: readonly ReportRow[], range: DateRange) {
  const days = new Map<string, bigint>();
  const categories = new Map<string, { name: string; value: bigint }>();
  let amount = BigInt(0);
  let count = 0;
  for (const row of rows) {
    const value = BigInt(row.amountToman);
    amount += value;
    count += row.count;
    days.set(row.day, (days.get(row.day) ?? BigInt(0)) + value);
    categories.set(row.categoryId, {
      name: row.categoryName,
      value: (categories.get(row.categoryId)?.value ?? BigInt(0)) + value,
    });
  }
  const span = BigInt(
    (Date.parse(range.to) - Date.parse(range.from)) / calendarDayMilliseconds + 1,
  );
  const sorted = [...categories.entries()].sort(([, left], [, right]) =>
    left.value === right.value
      ? left.name.localeCompare(right.name, 'fa')
      : left.value > right.value
        ? -1
        : 1,
  );
  return { amount, count, average: (amount + span / BigInt(2)) / span, days, categories: sorted };
}
