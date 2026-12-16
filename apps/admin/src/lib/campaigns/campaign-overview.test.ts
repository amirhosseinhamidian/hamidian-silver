import { describe, expect, it } from 'vitest';
import {
  activityDays,
  overviewCalendar,
  overviewHref,
  overviewPeriod,
  type OverviewActivity,
} from './campaign-overview';

const now = new Date('2026-12-15T21:15:00Z');

describe('marketing overview dates', () => {
  it('uses inclusive Tehran periods and validates manual limits', () => {
    expect(overviewPeriod({}, now)).toEqual({
      preset: '30',
      valid: true,
      from: '2026-11-17',
      to: '2026-12-16',
    });
    expect(overviewPeriod({ period: '7' }, now).from).toBe('2026-12-10');
    expect(
      overviewPeriod({ period: 'custom', from: '2026-09-16', to: '2026-12-16' }, now).valid,
    ).toBe(true);
    expect(
      overviewPeriod({ period: 'custom', from: '2026-09-15', to: '2026-12-16' }, now).valid,
    ).toBe(false);
    expect(
      overviewPeriod({ period: 'custom', from: '2026-12-17', to: '2026-12-16' }, now).valid,
    ).toBe(false);
  });

  it('starts on Saturday, uses half-open day boundaries, and preserves filters in links', () => {
    const calendar = overviewCalendar(
      { activityView: 'sales', activityStatus: 'ACTIVE' },
      now,
      false,
    );
    expect(calendar.days).toHaveLength(7);
    expect(new Date(calendar.start).getUTCDay()).toBe(6);
    const activity: OverviewActivity = {
      id: 'a',
      name: 'نمونه',
      kind: 'LEGACY',
      managementPurpose: 'SALES',
      status: 'ACTIVE',
      archivedAt: null,
      startsTehran: '1405/09/24 12:00',
      endsTehran: '1405/09/25 00:00',
      related: [],
    };
    const days = activityDays([activity], calendar);
    expect(days.get(Date.UTC(2026, 11, 15))).toEqual([activity]);
    expect(days.get(Date.UTC(2026, 11, 16))).toEqual([]);
    const full = overviewCalendar({ calendar: 'month', day: '2026-12-16' }, now, true);
    expect(full.days.length % 7).toBe(0);
    expect(full.days.filter(({ inMonth }) => inMonth)).toHaveLength(30);
    const url = new URL(
      overviewHref('/campaigns/calendar', calendar, overviewPeriod({ period: '7' }, now), {
        calendar: 'month',
      }),
      'http://localhost:3002',
    );
    expect(Object.fromEntries(url.searchParams)).toMatchObject({
      period: '7',
      activityView: 'sales',
      activityStatus: 'ACTIVE',
      calendar: 'month',
    });
  });
});
