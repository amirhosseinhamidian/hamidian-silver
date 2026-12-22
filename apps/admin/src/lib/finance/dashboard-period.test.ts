import { describe, expect, it } from 'vitest';
import { dashboardMoney, dashboardRange } from './dashboard-period';

describe('financial dashboard calendar', () => {
  it('starts Saturday at Tehran midnight and moves between calendar weeks', () => {
    expect(dashboardRange('weekly', 0, new Date('2026-06-19T20:29:59Z'))).toEqual({
      from: '2026-06-13',
      to: '2026-06-19',
    });
    const saturday = new Date('2026-06-19T20:30:00Z');
    expect(dashboardRange('weekly', 0, saturday)).toEqual({ from: '2026-06-20', to: '2026-06-20' });
    expect(dashboardRange('weekly', -1, saturday)).toEqual({
      from: '2026-06-13',
      to: '2026-06-19',
    });
  });

  it('uses Persian month, quarter, year and a distinct rolling twelve months', () => {
    const now = new Date('2026-06-24T08:00:00Z');
    expect(dashboardRange('monthly', 0, now)).toEqual({ from: '2026-06-22', to: '2026-06-24' });
    expect(dashboardRange('monthly', -1, now)).toEqual({ from: '2026-05-22', to: '2026-06-21' });
    expect(dashboardRange('quarterly', 0, now)).toEqual({ from: '2026-06-22', to: '2026-06-24' });
    expect(dashboardRange('quarterly', -1, now)).toEqual({ from: '2026-03-21', to: '2026-06-21' });
    expect(dashboardRange('current', 0, now)).toEqual({ from: '2026-03-21', to: '2026-06-24' });
    expect(dashboardRange('annual', 0, now)).toEqual({ from: '2025-06-25', to: '2026-06-24' });
    expect(dashboardRange('year', -1, now)).toEqual({ from: '2025-03-21', to: '2026-03-20' });
  });
});

describe('million-toman display', () => {
  it('rounds by integer arithmetic and distinguishes zero, small and negative amounts', () => {
    expect(dashboardMoney('0')).toBe('۰ میلیون تومان');
    expect(dashboardMoney('4999')).toBe('کمتر از ۰٫۰۱ میلیون تومان');
    expect(dashboardMoney('-5000')).toBe('−۰٫۰۱ میلیون تومان');
    expect(dashboardMoney('1250123')).toBe('۱٫۲۵ میلیون تومان');
    expect(dashboardMoney('90071992547409929999')).toBe('۹۰٬۰۷۱٬۹۹۲٬۵۴۷٬۴۰۹٫۹۳ میلیون تومان');
  });
});
