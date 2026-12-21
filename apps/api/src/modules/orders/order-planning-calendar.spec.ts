import {
  asTehranDay,
  civilDay,
  dateForDay,
  isValidDay,
  suggestOrderPlan,
} from './order-planning-calendar';

const calendar = {
  workingDays: [6, 7, 1, 2, 3, 4],
  holidays: ['2026-12-19'],
  defaultSupplyDays: null,
  dispatchDays: 1,
  revision: 1,
};
const item = { supplierIdSnapshot: null, supplierPreparationDaysSnapshot: null };

describe('order planning calendar', () => {
  it('uses Tehran midnight and rejects overflowed dates', () => {
    expect(asTehranDay(new Date('2026-12-20T20:29:59.999Z'))).toBe('2026-12-20');
    expect(asTehranDay(new Date('2026-12-20T20:30:00.000Z'))).toBe('2026-12-21');
    expect(civilDay(dateForDay('2026-12-21'))).toBe('2026-12-21');
    expect(isValidDay('2026-02-29')).toBe(false);
    expect(isValidDay('2028-02-29')).toBe(true);
  });

  it('skips off days, holidays and supplier pause, preferring overrides and the slowest item', () => {
    const supplier = {
      isActive: true,
      preparationDays: 2,
      workingDays: [7, 1, 2, 3],
      pausedUntil: dateForDay('2026-12-20'),
    };
    const suppliers = new Map([['supplier', supplier]]);
    const sourced = { ...item, supplierIdSnapshot: 'supplier' };
    expect(suggestOrderPlan('2026-12-18', calendar, [sourced], suppliers)).toEqual({
      supplyDay: '2026-12-23',
      dispatchDay: '2026-12-24',
    });
    expect(
      suggestOrderPlan(
        '2026-12-18',
        { ...calendar, defaultSupplyDays: 2 },
        [{ ...sourced, supplierPreparationDaysSnapshot: 0 }, item],
        suppliers,
      ),
    ).toEqual({ supplyDay: '2026-12-22', dispatchDay: '2026-12-23' });
  });

  it('leaves unknown lead times manual and distinguishes zero from an unknown dispatch date', () => {
    expect(suggestOrderPlan('2026-12-18', calendar, [item], new Map())).toBeNull();
    const ready = { ...item, supplierPreparationDaysSnapshot: 0 };
    expect(
      suggestOrderPlan('2026-12-18', { ...calendar, dispatchDays: null }, [ready], new Map()),
    ).toEqual({
      supplyDay: '2026-12-20',
      dispatchDay: null,
    });
    expect(
      suggestOrderPlan('2026-12-18', { ...calendar, dispatchDays: 0 }, [ready], new Map()),
    ).toEqual({
      supplyDay: '2026-12-20',
      dispatchDay: '2026-12-20',
    });
  });
});
