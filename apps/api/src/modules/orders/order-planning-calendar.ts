const tehranDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  calendar: 'gregory',
  numberingSystem: 'latn',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const dayMs = 86_400_000;

export type PlanningCalendar = {
  workingDays: number[];
  holidays: string[];
  defaultSupplyDays: number | null;
  dispatchDays: number | null;
  revision: number;
};

export function asTehranDay(at: Date) {
  return tehranDay.format(at);
}

export function civilDay(value: Date) {
  return value.toISOString().slice(0, 10);
}

export function dateForDay(day: string) {
  return new Date(day + 'T00:00:00.000Z');
}

export function isValidDay(day: string) {
  const date = dateForDay(day);
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(day) &&
    Number.isFinite(+date) &&
    civilDay(date) === day &&
    day >= '2000-01-01'
  );
}

type SupplierCalendar = {
  workingDays: number[];
  pausedUntil: Date | null;
  preparationDays: number | null;
  isActive: boolean;
};

export function suggestOrderPlan(
  anchor: string,
  calendar: PlanningCalendar,
  items: { supplierPreparationDaysSnapshot: number | null; supplierIdSnapshot: string | null }[],
  suppliers: ReadonlyMap<string, SupplierCalendar>,
) {
  if (!calendar.workingDays.length || !items.length) return null;
  const holidays = new Set(calendar.holidays);
  let supplyDay = anchor;
  for (const item of items) {
    const supplier = item.supplierIdSnapshot ? suppliers.get(item.supplierIdSnapshot) : undefined;
    if (item.supplierIdSnapshot && !supplier?.isActive) return null;
    const days =
      item.supplierPreparationDaysSnapshot ??
      supplier?.preparationDays ??
      calendar.defaultSupplyDays;
    if (days === null || days < 0 || days > 365) return null;
    const day = addWorkDays(
      anchor,
      days,
      supplier?.workingDays.length ? supplier.workingDays : calendar.workingDays,
      holidays,
      supplier?.pausedUntil ? civilDay(supplier.pausedUntil) : undefined,
    );
    if (!day) return null;
    if (day > supplyDay) supplyDay = day;
  }
  return {
    supplyDay,
    dispatchDay:
      calendar.dispatchDays === null
        ? null
        : addWorkDays(supplyDay, calendar.dispatchDays, calendar.workingDays, holidays),
  };
}

function addWorkDays(
  from: string,
  remaining: number,
  weekdays: number[],
  holidays: Set<string>,
  pausedUntil?: string,
) {
  for (let offset = 0, time = +dateForDay(from); offset < 3660; offset++, time += dayMs) {
    const date = new Date(time);
    const day = civilDay(date);
    if (
      (pausedUntil && day <= pausedUntil) ||
      holidays.has(day) ||
      !weekdays.includes(date.getUTCDay() || 7)
    ) {
      continue;
    }
    if (remaining === 0) return day;
    remaining--;
  }
  return null;
}
