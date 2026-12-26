import { describe, expect, it } from 'vitest';
import { summarizeExpenses } from './model';

describe('plating expense report', () => {
  it('preserves zero and missing product counts and sums whole toman exactly', () => {
    const base = { day: '2026-06-02', amountToman: '900000000000001', entries: 1 };
    const missing = { ...base, productCount: null, missingCount: 1 };
    expect(summarizeExpenses([missing])).toEqual({
      amount: BigInt(base.amountToman),
      products: null,
      missing: 1,
      entries: 1,
    });
    expect(summarizeExpenses([missing, { ...base, productCount: '0', missingCount: 0 }])).toEqual({
      amount: BigInt('1800000000000002'),
      products: BigInt(0),
      missing: 1,
      entries: 2,
    });
    expect(summarizeExpenses([]).products).toBeNull();
  });
});
