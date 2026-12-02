import { describe, expect, it } from 'vitest';
import { readClubOperationsFilters, readClubOperationsReport } from './club-operations';

describe('club operations', () => {
  it('accepts known report windows and valid history pages', () => {
    expect(readClubOperationsFilters({ days: '30', page: '3' })).toEqual({ days: 30, page: 3 });
    expect(readClubOperationsFilters({ days: ['30', '7'], page: '10001' })).toEqual({
      days: 7,
      page: 1,
    });
    expect(readClubOperationsFilters({ days: '0', page: 'NaN' })).toEqual({ days: 7, page: 1 });
  });

  it('keeps a complete zero report and rejects incorrect or missing days', () => {
    const report = {
      asOf: '2026-11-29T08:00:00Z',
      expiringCustomers: 0,
      expiringToman: 0,
      totals: [],
      items: [],
      page: 1,
      hasMore: false,
      daily: Array.from({ length: 7 }, (_, index) => ({
        day: '2026-11-' + (23 + index),
        issued: 0,
        activated: 0,
        returned: 0,
      })),
    };
    expect(readClubOperationsReport(report, 7, 1)).toEqual(report);
    expect(readClubOperationsReport(report, 30, 1)).toBeNull();
    expect(
      readClubOperationsReport(
        { ...report, daily: [report.daily[0], ...report.daily.slice(0, 6)] },
        7,
        1,
      ),
    ).toBeNull();
    expect(readClubOperationsReport(null, 7, 1)).toBeNull();
  });
});
