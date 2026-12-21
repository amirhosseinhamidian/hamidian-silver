import { describe, expect, it } from 'vitest';
import { summarizeCurrentExpenses, type ReportRow } from './model';

describe('current expense report', () => {
  it('sums amounts exactly, groups by stable category, and averages across all days in the period', () => {
    const rows: ReportRow[] = [
      { day: '2026-06-01', categoryId: 'a', categoryName: 'دفتر', amountToman: '200001', count: 2 },
      { day: '2026-06-01', categoryId: 'b', categoryName: 'حمل', amountToman: '150000', count: 1 },
      { day: '2026-06-03', categoryId: 'a', categoryName: 'دفتر', amountToman: '70000', count: 1 },
    ];
    const range = { from: '2026-06-01', to: '2026-06-05' };
    expect(summarizeCurrentExpenses(rows, range)).toEqual({
      amount: BigInt(420001),
      count: 4,
      average: BigInt(84000),
      days: new Map([
        ['2026-06-01', BigInt(350001)],
        ['2026-06-03', BigInt(70000)],
      ]),
      categories: [
        ['a', { name: 'دفتر', value: BigInt(270001) }],
        ['b', { name: 'حمل', value: BigInt(150000) }],
      ],
    });
    expect(summarizeCurrentExpenses([], range).average).toBe(BigInt(0));
  });
});
