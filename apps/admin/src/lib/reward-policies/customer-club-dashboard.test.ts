import { describe, expect, it } from 'vitest';
import {
  readClubReferrals,
  readClubReportPeriod,
  readClubRewardQueue,
} from './customer-club-dashboard';

const empty = {
  registered: 0,
  converted: 0,
  pending: 0,
  approved: 0,
  rejected: 0,
  expired: 0,
  flagged: 0,
  grantedToman: 0,
  buyerDiscountToman: 0,
};

describe('customer club dashboard', () => {
  it('uses only the referral report periods supported by the API', () => {
    expect(readClubReportPeriod('90')).toBe(90);
    expect(readClubReportPeriod('365')).toBe(365);
    expect(readClubReportPeriod('7')).toBe(30);
    expect(readClubReportPeriod(['90', '365'])).toBe(30);
  });

  it('preserves a valid empty cohort and rejects misleading totals', () => {
    expect(readClubReferrals({ totals: empty })).toEqual(empty);
    expect(
      readClubReferrals({
        totals: { ...empty, registered: 3, pending: 2, approved: 1, converted: 1 },
      }),
    ).toMatchObject({ registered: 3, converted: 1 });
    expect(readClubReferrals({ totals: { ...empty, registered: 2, pending: 3 } })).toBeNull();
    expect(readClubReferrals({ totals: { ...empty, converted: 1 } })).toBeNull();
    expect(readClubReferrals(null)).toBeNull();
  });

  it('distinguishes an empty reward queue from missing or invalid data', () => {
    expect(readClubRewardQueue({ due: 0, statuses: [] })).toEqual({ due: 0, failed: 0 });
    expect(
      readClubRewardQueue({ due: 2, statuses: [{ status: 'DEAD_LETTER', count: 1 }] }),
    ).toEqual({ due: 2, failed: 1 });
    expect(readClubRewardQueue({ due: -1, statuses: [] })).toBeNull();
    expect(readClubRewardQueue({ due: 0 })).toBeNull();
  });
});
