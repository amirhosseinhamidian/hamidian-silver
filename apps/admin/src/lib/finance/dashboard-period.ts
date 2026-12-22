import {
  calendarDay,
  calendarDayMilliseconds as dayMillis,
  calendarParts,
  todayInTehran,
} from '@/lib/presentation/dual-calendar';
import { gregorian, periodRange, type DateRange } from './report-period';

export const dashboardPresets = [
  ['weekly', 'هفتهٔ شمسی'],
  ['monthly', 'ماه شمسی'],
  ['quarterly', 'فصل شمسی'],
  ['annual', '۱۲ ماه اخیر'],
  ['current', 'سال جاری شمسی'],
  ['year', 'سال شمسی مشخص'],
  ['custom', 'بازهٔ دلخواه'],
] as const;

export type DashboardPreset = (typeof dashboardPresets)[number][0];

export function dashboardRange(
  preset: Exclude<DashboardPreset, 'custom'>,
  offset: number,
  now = new Date(),
): DateRange {
  const today = todayInTehran(now);
  if (preset === 'annual' || preset === 'current') return periodRange(preset, now);
  if (preset === 'weekly') {
    const saturday = today - ((new Date(today).getUTCDay() + 1) % 7) * dayMillis;
    const start = saturday + offset * 7 * dayMillis;
    return { from: gregorian(start), to: gregorian(Math.min(start + 6 * dayMillis, today)) };
  }

  const { year, month } = calendarParts(today, 'persian');
  const count = preset === 'year' ? 12 : preset === 'quarterly' ? 3 : 1;
  const monthIndex = year * 12 + Math.floor((month - 1) / count) * count + offset * count;
  const monthStart = (index: number) =>
    calendarDay('persian', Math.floor(index / 12), (index % 12) + 1, 1) ?? today;
  const start = monthStart(monthIndex);
  return {
    from: gregorian(start),
    to: gregorian(Math.min(monthStart(monthIndex + count) - dayMillis, today)),
  };
}

export function dashboardYears(now = new Date()) {
  const { year } = calendarParts(todayInTehran(now), 'persian');
  return Array.from({ length: 50 }, (_, index) => ({
    value: String(-index),
    year: year - index,
  }));
}

const million = BigInt(1_000_000);
const localized = new Intl.NumberFormat('fa-IR');
const digits = new Intl.NumberFormat('fa-IR', { useGrouping: false, minimumIntegerDigits: 2 });

export function dashboardMoney(input: string | bigint) {
  const amount = BigInt(input);
  const absolute = amount < BigInt(0) ? -amount : amount;
  const hundredths = (absolute + BigInt(5_000)) / BigInt(10_000);
  const whole = localized.format(hundredths / BigInt(100));
  const fractional = hundredths % BigInt(100);
  const sign = amount < BigInt(0) ? '−' : '';
  const fraction = fractional ? '٫' + digits.format(fractional).replace(/۰$/, '') : '';
  if (absolute > BigInt(0) && absolute < million / BigInt(200))
    return `${sign}کمتر از ۰٫۰۱ میلیون تومان`;
  return `${sign}${whole}${fraction} میلیون تومان`;
}
