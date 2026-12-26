import Link from 'next/link';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { RetryButton } from '@/components/ui/retry-button';
import { Select } from '@/components/ui/select';
import { campaignStatusLabels } from '@/lib/campaigns/campaign-model';
import {
  activityDays,
  calendarPath,
  overviewActivityHref,
  overviewHref,
  type Overview,
  type OverviewCalendar,
  type OverviewPeriod,
  type OverviewReference,
} from '@/lib/campaigns/campaign-overview';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import { formatAdminInteger } from '@/lib/presentation/formatters';

const dateLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  dateStyle: 'medium',
  timeZone: 'UTC',
});
const monthLabel = new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
  year: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const weekdays = ['شنبه', 'یکشنبه', 'دوشنبه', 'سه‌شنبه', 'چهارشنبه', 'پنجشنبه', 'جمعه'];
const dateQuery = (time: number) => formatCalendarDay(time, 'gregory');

export function overviewActivityType(activity: OverviewReference) {
  if (activity.kind === 'FESTIVAL') return 'جشنواره';
  if (activity.managementPurpose === 'SALES') return 'پیشنهاد فروش';
  return activity.kind === 'MARKETING' ? 'بازاریابی' : 'کمپین';
}

export function CampaignCalendarView({
  data,
  calendar,
  period,
  full,
}: {
  data: Overview | null;
  calendar: OverviewCalendar;
  period: OverviewPeriod;
  full: boolean;
}) {
  const path = full ? calendarPath : '/campaigns';
  const href = (changes: Record<string, string | undefined>) =>
    `${overviewHref(path, calendar, period, changes)}#campaign-calendar`;
  const byDay = activityDays(data?.activities ?? [], calendar);
  const title =
    calendar.mode === 'month'
      ? monthLabel.format(calendar.anchor)
      : `${dateLabel.format(calendar.start)} تا ${dateLabel.format(calendar.days[6].time)}`;
  const dayLimit = full ? 6 : 3;

  return (
    <Card
      title="تقویم فعالیت‌ها"
      id="campaign-calendar"
      className="scroll-mt-24"
      description={title}
      action={
        full ? undefined : (
          <ButtonLink
            href={overviewHref(calendarPath, calendar, period)}
            variant="outline"
            size="sm"
          >
            تقویم کامل
          </ButtonLink>
        )
      }
    >
      <div className="mb-4 space-y-3">
        <div className="flex flex-wrap gap-2">
          <ButtonLink
            href={href({ day: dateQuery(calendar.previous) })}
            variant="outline"
            size="sm"
          >
            بازهٔ قبل
          </ButtonLink>
          <ButtonLink href={href({ day: dateQuery(calendar.today) })} variant="outline" size="sm">
            امروز
          </ButtonLink>
          <ButtonLink href={href({ day: dateQuery(calendar.next) })} variant="outline" size="sm">
            بازهٔ بعد
          </ButtonLink>
          {full &&
            (['week', 'month'] as const).map((mode) => (
              <ButtonLink
                key={mode}
                href={href({ calendar: mode })}
                aria-current={calendar.mode === mode ? 'page' : undefined}
                size="sm"
                variant={calendar.mode === mode ? 'secondary' : 'outline'}
              >
                {mode === 'week' ? 'هفتگی' : 'ماهانه'}
              </ButtonLink>
            ))}
        </div>
        <form
          key={`${calendar.anchor}:${calendar.view}:${calendar.status}`}
          action={`${path}#campaign-calendar`}
          method="get"
          className="grid items-end gap-2 sm:grid-cols-2 xl:grid-cols-4"
        >
          <input type="hidden" name="calendar" value={calendar.mode} />
          <input type="hidden" name="period" value={period.preset} />
          {period.preset === 'custom' && (
            <>
              <input type="hidden" name="from" value={period.from} />
              <input type="hidden" name="to" value={period.to} />
            </>
          )}
          <DualCalendarPicker
            kind="date"
            name="day"
            label="تاریخ تقویم"
            defaultValue={dateQuery(calendar.anchor)}
          />
          <label className="grid gap-1 text-sm">
            نوع فعالیت
            <Select
              name="activityView"
              aria-label="نوع فعالیت"
              defaultValue={calendar.view ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ فعالیت‌ها' },
                { value: 'festivals', label: 'جشنواره‌ها' },
                { value: 'sales', label: 'کمپین‌های فروش' },
                { value: 'marketing', label: 'کمپین‌های بازاریابی' },
              ]}
            />
          </label>
          <label className="grid gap-1 text-sm">
            وضعیت فعالیت
            <Select
              name="activityStatus"
              aria-label="وضعیت فعالیت"
              defaultValue={calendar.status ?? 'all'}
              options={[
                { value: 'all', label: 'همهٔ وضعیت‌ها' },
                ...Object.entries(campaignStatusLabels).map(([value, label]) => ({ value, label })),
              ]}
            />
          </label>
          <Button type="submit" variant="secondary">
            اعمال فیلتر تقویم
          </Button>
        </form>
      </div>
      {!data ? (
        <Alert tone="danger" action={<RetryButton />}>
          دریافت فعالیت‌های تقویم ممکن نشد.
        </Alert>
      ) : (
        <>
          {data.hasMore && (
            <Alert tone="warning">
              ۲۰۰ فعالیت نخست نمایش داده شده‌اند. برای دیدن نتایج بیشتر، نوع فعالیت، وضعیت یا بازه
              را محدود کنید.
            </Alert>
          )}
          {data.activities.length === 0 && (
            <p className="mb-3 text-sm">در این بازه، فعالیتی با فیلترهای انتخابی ثبت نشده است.</p>
          )}
          <ol
            aria-label={calendar.mode === 'month' ? 'روزهای ماه' : 'روزهای هفته'}
            className="grid gap-px overflow-hidden rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-border)] md:grid-cols-7"
          >
            {calendar.days.map(({ time, inMonth }, index) => {
              const rows = byDay.get(time) ?? [];
              return (
                <li
                  key={time}
                  aria-current={time === calendar.today ? 'date' : undefined}
                  className={`min-w-0 px-2 py-2 md:min-h-20 ${inMonth ? 'bg-[var(--admin-color-surface)]' : 'bg-[var(--admin-color-surface-subtle)]'}`}
                >
                  <div className="flex flex-wrap gap-x-1 text-xs font-semibold">
                    <span
                      className={index > 6 && calendar.mode === 'month' ? 'md:sr-only' : undefined}
                    >
                      {weekdays[index % 7]}
                    </span>
                    <time dateTime={dateQuery(time)}>{dateLabel.format(time)}</time>
                    {time === calendar.today && (
                      <span className="text-[var(--admin-color-primary)]">امروز</span>
                    )}
                  </div>
                  {rows.length > 0 && (
                    <ul className="mt-1 grid gap-1">
                      {rows.slice(0, dayLimit).map((activity) => (
                        <li
                          key={activity.id}
                          className="rounded bg-[var(--admin-color-primary-soft)] px-1.5 py-1 text-xs [overflow-wrap:anywhere]"
                        >
                          <Link
                            className="underline underline-offset-2"
                            href={overviewActivityHref(activity)}
                          >
                            {activity.name}
                          </Link>
                        </li>
                      ))}
                      {rows.length > dayLimit && (
                        <li>
                          <a className="text-xs underline" href="#calendar-activities">
                            {formatAdminInteger(rows.length - dayLimit)} فعالیت دیگر
                          </a>
                        </li>
                      )}
                    </ul>
                  )}
                </li>
              );
            })}
          </ol>
          {data.activities.length > 0 && (
            <details
              id="calendar-activities"
              className="mt-4 scroll-mt-24 rounded border border-[var(--admin-color-border)] p-3"
              open
            >
              <summary className="cursor-pointer font-semibold">فعالیت‌های این بازه</summary>
              <ul className="mt-2 divide-y divide-[var(--admin-color-border)]">
                {data.activities.map((activity) => (
                  <li
                    key={activity.id}
                    className="grid gap-1.5 py-2 text-sm [overflow-wrap:anywhere]"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Link
                        className="font-semibold underline"
                        href={overviewActivityHref(activity)}
                      >
                        {activity.name}
                      </Link>
                      <span className="text-xs text-[var(--admin-color-muted)]">
                        {overviewActivityType(activity)}
                      </span>
                      <Badge tone={activity.status === 'ACTIVE' ? 'success' : 'neutral'}>
                        {activity.archivedAt
                          ? 'بایگانی‌شده'
                          : campaignStatusLabels[activity.status]}
                      </Badge>
                    </div>
                    {activity.related.length > 0 && (
                      <div className="flex flex-wrap gap-x-2 gap-y-1 text-xs">
                        <span>فعالیت‌های مرتبط</span>
                        {activity.related.map((related) => (
                          <Link
                            key={related.id}
                            className="underline"
                            href={overviewActivityHref(related)}
                          >
                            {related.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </Card>
  );
}
