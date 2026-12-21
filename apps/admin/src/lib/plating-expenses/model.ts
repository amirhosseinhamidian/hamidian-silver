import type { components } from '@hamidian/contracts';

export type Expense = components['schemas']['PlatingExpenseDto'];
export type ExpenseDetail = components['schemas']['PlatingExpenseDetailDto'];
export type ExpenseList = components['schemas']['PlatingExpenseListDto'];
export type ExpenseDay = components['schemas']['PlatingExpenseReportRowDto'];
export type ExpenseDocument = components['schemas']['FinanceDocumentDto'];

export const endpoint = '/api/finance/plating-expenses';
export const purposeLabels: Record<Expense['purpose'], string> = {
  SUPPLY: 'بهای تأمین',
  OPERATING: 'هزینه عملیاتی',
};

export function summarizeExpenses(rows: readonly ExpenseDay[]) {
  return rows.reduce<{ amount: bigint; products: bigint | null; missing: number; entries: number }>(
    (total, row) => ({
      amount: total.amount + BigInt(row.amountToman),
      products:
        row.productCount === null
          ? total.products
          : (total.products ?? BigInt(0)) + BigInt(row.productCount),
      missing: total.missing + row.missingCount,
      entries: total.entries + row.entries,
    }),
    { amount: BigInt(0), products: null, missing: 0, entries: 0 },
  );
}
