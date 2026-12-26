import { describe, expect, it } from 'vitest';
import { periodRange, summarize, supplierReportCsv, type ReportRow } from './report';

const range = { from: '2026-03-21', to: '2026-05-22' };
const rows: ReportRow[] = [
  {
    day: '2026-03-21',
    supplierId: 'a',
    supplierName: 'الف',
    paidToman: '250000',
    returnedToman: '0',
    paymentCount: 2,
  },
  {
    day: '2026-04-21',
    supplierId: 'a',
    supplierName: 'الف',
    paidToman: '50000',
    returnedToman: '10000',
    paymentCount: 1,
  },
  {
    day: '2026-05-22',
    supplierId: 'b',
    supplierName: 'ب',
    paidToman: '100000',
    returnedToman: '15000',
    paymentCount: 1,
  },
  {
    day: '2026-05-22',
    supplierId: 'c',
    supplierName: 'پ',
    paidToman: '0',
    returnedToman: '5000',
    paymentCount: 0,
  },
];

describe('supplier transfer reporting', () => {
  it('computes exact net cash and counts each paid supplier once across all periods', () => {
    const report = summarize(rows, range, 'current');
    expect(report.totals).toEqual({
      paid: BigInt(400000),
      returned: BigInt(30000),
      count: 4,
      suppliers: new Set(['a', 'b']),
    });
    expect(report.periods).toHaveLength(3);
    expect(report.periods[0]?.range.from).toBe(range.from);
    expect(report.periods[2]?.range.to).toBe(range.to);
    expect(supplierReportCsv(rows, range, 'current')).toContain('جمع کل,,4,2,400000,30000,370000');
  });

  it('anchors current year and rolling annual periods to Tehran civil time and the Persian calendar', () => {
    const midnight = new Date('2026-04-20T21:30:00Z');
    expect(periodRange('daily', midnight)).toEqual({ from: '2026-04-21', to: '2026-04-21' });
    expect(periodRange('weekly', midnight)).toEqual({ from: '2026-04-18', to: '2026-04-21' });
    expect(periodRange('monthly', midnight)).toEqual({ from: '2026-04-21', to: '2026-04-21' });
    expect(periodRange('current', midnight)).toEqual({ from: '2026-03-21', to: '2026-04-21' });
    expect(periodRange('annual', midnight)).toEqual({ from: '2025-04-22', to: '2026-04-21' });
  });

  it('keeps refund-only and empty ranges distinct from suppliers with payments', () => {
    const range = { from: '2026-05-22', to: '2026-05-22' };
    const report = summarize([rows[3]!], range, 'daily');
    expect(report.totals.suppliers.size).toBe(0);
    expect(report.totals.returned).toBe(BigInt(5000));
    expect(supplierReportCsv([], range, 'daily')).toContain('جمع کل,,0,0,0,0,0');
  });
});
