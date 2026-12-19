import type { components } from '@hamidian/contracts';
import { campaignStatusLabels } from './campaign-model';
import { campaignListView, campaignsPath } from './campaign-routes';
import {
  calendarDayMilliseconds as day,
  calendarMonth,
  calendarParts,
  formatCalendarDay,
  readCalendarValue,
  todayInTehran,
} from '../presentation/dual-calendar';

export type Overview = components['schemas']['CampaignOverviewDto'];
export type OverviewActivity = components['schemas']['CampaignOverviewActivityDto'];
export type OverviewReference = components['schemas']['CampaignOverviewReferenceDto'];
export type OverviewSearch = Record<string, string | string[] | undefined>;

const presets = {
  '7': '۷ روز اخیر',
  '30': '۳۰ روز اخیر',
  '90': '۹۰ روز اخیر',
  custom: 'بازهٔ دلخواه',
} as const;
export const overviewPresets = Object.entries(presets).map(([value, label]) => ({ value, label }));
const date = (value: number) => formatCalendarDay(value, 'gregory');
export const calendarPath = '/campaigns/calendar';

export function overviewPeriod(search: OverviewSearch, now: Date) {
  const today = todayInTehran(now);
  const custom = search.period === 'custom';
  const preset = custom
    ? 'custom'
    : search.period === '7' || search.period === '90'
      ? search.period
      : '30';
  const from =
    typeof search.from === 'string' ? readCalendarValue(search.from, 'date')?.day : undefined;
  const to = typeof search.to === 'string' ? readCalendarValue(search.to, 'date')?.day : undefined;
  const valid =
    !custom || (from !== undefined && to !== undefined && from <= to && to - from < 92 * day);
  return {
    preset,
    valid,
    from:
      custom && from !== undefined
        ? date(from)
        : date(today - ((custom ? 30 : Number(preset)) - 1) * day),
    to: custom && to !== undefined ? date(to) : date(today),
  } as const;
}

export function overviewCalendar(search: OverviewSearch, now: Date, full: boolean) {
  const today = todayInTehran(now);
  const picked =
    typeof search.day === 'string' ? readCalendarValue(search.day, 'date')?.day : undefined;
  const anchor =
    picked && picked >= Date.UTC(1900, 0, 2) && picked < Date.UTC(2200, 0, 1) ? picked : today;
  const mode = full && search.calendar === 'month' ? 'month' : 'week';
  const { year, month } = calendarParts(anchor, 'persian');
  const currentMonth = calendarMonth('persian', year, month)!;
  const start =
    mode === 'month'
      ? currentMonth.start - currentMonth.leading * day
      : anchor - ((new Date(anchor).getUTCDay() + 1) % 7) * day;
  const length =
    mode === 'month' ? Math.ceil((currentMonth.leading + currentMonth.length) / 7) * 7 : 7;
  const end = start + length * day;
  const view = campaignListView(search.activityView);
  const status =
    typeof search.activityStatus === 'string' &&
    Object.hasOwn(campaignStatusLabels, search.activityStatus)
      ? (search.activityStatus as keyof typeof campaignStatusLabels)
      : undefined;
  return {
    mode,
    anchor,
    today,
    start,
    end,
    view,
    status,
    days: Array.from({ length }, (_, index) => {
      const time = start + index * day;
      return { time, inMonth: mode === 'week' || calendarParts(time, 'persian').month === month };
    }),
    previous: mode === 'month' ? currentMonth.start - day : start - day,
    next: mode === 'month' ? currentMonth.start + currentMonth.length * day : end,
    query: {
      view,
      status,
      fromTehran: `${formatCalendarDay(start, 'persian')} 00:00`,
      toTehran: `${formatCalendarDay(end, 'persian')} 00:00`,
    },
  };
}

export type OverviewCalendar = ReturnType<typeof overviewCalendar>;
export type OverviewPeriod = ReturnType<typeof overviewPeriod>;

export function overviewHref(
  path: '/campaigns' | typeof calendarPath,
  calendar: OverviewCalendar,
  period: OverviewPeriod,
  changes: Record<string, string | undefined> = {},
) {
  const params = {
    day: date(calendar.anchor),
    calendar: calendar.mode,
    activityView: calendar.view,
    activityStatus: calendar.status,
    period: period.preset,
    from: period.preset === 'custom' ? period.from : undefined,
    to: period.preset === 'custom' ? period.to : undefined,
    ...changes,
  };
  const query = new URLSearchParams(
    Object.entries(params).flatMap(([key, value]) => (value ? [[key, value]] : [])),
  );
  return `${path}?${query}`;
}

export function overviewActivityHref(activity: OverviewReference, festivalReview = false) {
  if (activity.kind === 'FESTIVAL')
    return campaignsPath('festivals', {
      id: activity.id,
      step: festivalReview ? 'review' : undefined,
    });
  if (activity.managementPurpose === 'SALES')
    return campaignsPath('sales', { id: activity.id, step: 'review' });
  return campaignsPath(activity.kind === 'MARKETING' ? 'marketing' : undefined, {
    id: activity.id,
  });
}

export function activityDays(activities: OverviewActivity[], calendar: OverviewCalendar) {
  const windows = activities.flatMap((activity) => {
    const first = readCalendarValue(activity.startsTehran, 'date-time');
    const last = readCalendarValue(activity.endsTehran, 'date-time');
    if (!first || !last) return [];
    return [
      { activity, start: first.day, endsBefore: last.day + (last.time === '00:00' ? 0 : day) },
    ];
  });
  return new Map(
    calendar.days.map(({ time }) => [
      time,
      windows
        .filter(({ start, endsBefore }) => start <= time && time < endsBefore)
        .map(({ activity }) => activity),
    ]),
  );
}
