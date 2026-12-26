import {
  calendarDay,
  calendarDayMilliseconds as oneDay,
  calendarMonth,
  calendarParts,
  formatCalendarDay,
  todayInTehran,
} from '@/lib/presentation/dual-calendar';

export type DateRange = { from: string; to: string };

export const presets = [
  ['daily', 'روزانه'],
  ['weekly', 'هفتگی'],
  ['monthly', 'ماهانه'],
  ['annual', 'سالانه'],
  ['current', 'سال جاری'],
] as const;
export type Preset = (typeof presets)[number][0];

export const gregorian = (instant: number) => formatCalendarDay(instant, 'gregory');
export const persianDay = (day: string) =>
  new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'UTC' }).format(new Date(day));

export function periodRange(preset: Preset, now = new Date()): DateRange {
  const today = todayInTehran(now);
  const { year, month, day } = calendarParts(today, 'persian');
  let start = today;
  switch (preset) {
    case 'weekly':
      start -= ((new Date(today).getUTCDay() + 1) % 7) * oneDay;
      break;
    case 'monthly':
      start = calendarDay('persian', year, month, 1) ?? today;
      break;
    case 'annual': {
      const lastYear = calendarMonth('persian', year - 1, month);
      if (lastYear) start = lastYear.start + Math.min(day, lastYear.length) * oneDay;
      break;
    }
    case 'current':
      start = calendarDay('persian', year, 1, 1) ?? today;
      break;
  }
  return { from: gregorian(start), to: gregorian(today) };
}

export const rangeLabel = (range: DateRange) =>
  range.from === range.to
    ? persianDay(range.from)
    : `${persianDay(range.from)} تا ${persianDay(range.to)}`;

export function validRange(range: DateRange) {
  const span = Date.parse(range.to) - Date.parse(range.from);
  return span >= 0 && span <= 366 * oneDay;
}
