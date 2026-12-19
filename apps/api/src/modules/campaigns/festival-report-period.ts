import { growthRevenuePeriod } from '../growth-attribution/growth-revenue.service';
import type { FestivalAnalyticsQueryDto } from './dto/festival-analytics.dto';

const dayKey = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

function shiftDay(day: string, offset: number) {
  const date = new Date(`${day}T00:00:00.000Z`);
  if (!Number.isFinite(date.valueOf())) return day;
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

export function festivalReportPeriod(
  { startsAt, endsAt }: { startsAt: Date; endsAt: Date },
  now: Date,
  { from, to }: Pick<FestivalAnalyticsQueryDto, 'from' | 'to'> = {},
) {
  const start = dayKey.format(startsAt);
  // Campaign end is exclusive. A midnight end belongs to the previous report day.
  const last = dayKey.format(new Date(Math.min(now.valueOf(), endsAt.valueOf() - 1)));
  const end = last < start ? start : last;
  const recent = shiftDay(to ?? end, -91);
  const defaultFrom = recent > start ? recent : start;
  const resolvedFrom = from ?? (to && to < start ? to : defaultFrom);
  const resolvedTo = to ?? (from && from > end ? from : end);
  return {
    period: growthRevenuePeriod({ from: resolvedFrom, to: resolvedTo }),
    defaultPeriodCapped: !from && !to && defaultFrom > start,
  };
}
