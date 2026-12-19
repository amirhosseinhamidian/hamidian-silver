import { cookies } from 'next/headers';
import Link from 'next/link';
import { Button, ButtonLink } from '@/components/ui/button';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Card } from '@/components/ui/card';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLink,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { DualCalendarPicker } from '@/components/ui/dual-calendar-picker';
import { RetryButton } from '@/components/ui/retry-button';
import { GrowthDashboardTrend } from '@/components/growth/growth-dashboard-trend';
import { requireAdminSession } from '@/lib/auth/session';
import { createAdminApiClient } from '@/lib/auth/server-api';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import {
  calendarPath,
  overviewActivityHref,
  overviewCalendar,
  overviewHref,
  overviewPeriod,
  overviewPresets,
  type Overview,
  type OverviewSearch,
} from '@/lib/campaigns/campaign-overview';
import { loadGrowthOverview } from '@/lib/growth/growth-data';
import { growthDashboardHref, parseGrowthFilters } from '@/lib/growth/growth-report';
import { formatCalendarDay } from '@/lib/presentation/dual-calendar';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import { CampaignCalendarView, overviewActivityType } from './campaign-calendar-view';

const alertCopy = {
  PUBLICATION_BLOCKED: { level: 'فوری', text: 'انتشار خودکار متوقف شده است', tone: 'danger' },
  ENDING_SOON: { level: 'نزدیک پایان', text: 'تا ۴۸ ساعت دیگر به پایان می‌رسد', tone: 'warning' },
  PAUSED: { level: 'نیاز به بررسی', text: 'فعالیت متوقف است', tone: 'neutral' },
} as const;

function ActivityUpdates({ data }: { data: Overview | null }) {
  return (
    <div className="grid items-start gap-4 lg:grid-cols-2">
      <Card title="هشدارهای اولویت‌دار">
        {!data ? (
          <p className="text-sm">دریافت هشدارها ممکن نشد.</p>
        ) : data.alerts.length === 0 ? (
          <p className="text-sm">هشدار فعالی ثبت نشده است.</p>
        ) : (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {data.alerts.map(({ kind, activity }) => {
              const { level, text, tone } = alertCopy[kind];
              return (
                <li
                  key={activity.id}
                  className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm"
                >
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-semibold">{activity.name}</p>
                    <p className="text-xs">{text}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={tone}>{level}</Badge>
                    <Link
                      href={`${overviewActivityHref(activity, true)}#campaign-actions`}
                      className="underline"
                      aria-label={`بررسی وضعیت ${activity.name}`}
                    >
                      بررسی وضعیت
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      <Card title="فعالیت‌های پایان‌یافتهٔ ۷ روز اخیر">
        {!data ? (
          <p className="text-sm">دریافت فعالیت‌های پایان‌یافته ممکن نشد.</p>
        ) : data.recentlyEnded.length === 0 ? (
          <p className="text-sm">در هفت روز اخیر فعالیتی پایان نیافته است.</p>
        ) : (
          <ul className="divide-y divide-[var(--admin-color-border)]">
            {data.recentlyEnded.map(({ activity, endedAt }) => (
              <li
                key={activity.id}
                className="flex flex-wrap items-start justify-between gap-2 py-2 text-sm [overflow-wrap:anywhere]"
              >
                <span>
                  <Link href={overviewActivityHref(activity)} className="font-semibold underline">
                    {activity.name}
                  </Link>{' '}
                  <span className="text-xs">{overviewActivityType(activity)}</span>
                </span>
                <time dateTime={endedAt} className="text-xs">
                  {formatAdminDateTime(endedAt)}
                </time>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

export async function CampaignOverviewPage({
  search,
  full = false,
}: {
  search: OverviewSearch;
  full?: boolean;
}) {
  const path = full ? calendarPath : '/campaigns';
  const user = await requireAdminSession({ permissions: ['settings.read'], returnTo: path });
  const now = new Date();
  const period = overviewPeriod(search, now);
  const calendar = overviewCalendar(search, now, full);
  const client = createAdminApiClient((await cookies()).get(SESSION_COOKIE_NAME)?.value);
  const hasFinance = user.permissions.includes('finance.read');
  const reportFilters = parseGrowthFilters({ from: period.from, to: period.to }, now);
  const [calendarResult, report] = await Promise.all([
    client
      .GET('/api/v1/campaigns/overview', { params: { query: calendar.query }, cache: 'no-store' })
      .catch(() => null),
    !full && hasFinance && period.valid ? loadGrowthOverview(reportFilters) : null,
  ]);
  const data = calendarResult?.data ?? null;

  return (
    <main className="admin-container min-w-0 space-y-5 py-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-bold">
          {full ? 'تقویم کامل فعالیت‌ها' : 'نمای کلی بازاریابی'}
        </h1>
        {full ? (
          <ButtonLink href={overviewHref('/campaigns', calendar, period)} variant="outline">
            بازگشت به نمای کلی
          </ButtonLink>
        ) : (
          <div className="flex flex-wrap gap-2">
            <ButtonLink href="/campaigns?panel=activities" variant="outline">
              همهٔ فعالیت‌ها
            </ButtonLink>
            {user.permissions.includes('settings.write') && (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button>ایجاد فعالیت</Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent>
                  <DropdownMenuLink href="/campaigns/festivals?create=1">
                    جشنوارهٔ جدید
                  </DropdownMenuLink>
                  <DropdownMenuLink href="/campaigns/sales?create=sales">
                    پیشنهاد فروش جدید
                  </DropdownMenuLink>
                  <DropdownMenuLink href="/campaigns/marketing?create=marketing">
                    کمپین بازاریابی جدید
                  </DropdownMenuLink>
                </DropdownMenuContent>
              </DropdownMenu>
            )}
          </div>
        )}
      </header>
      {!full && (
        <Card
          title="شاخص‌های بازاریابی"
          description="عملکرد کل فروشگاه در بازهٔ انتخابی، به وقت تهران"
        >
          {hasFinance ? (
            <>
              <nav aria-label="بازه‌های آمادهٔ گزارش" className="mb-3 flex flex-wrap gap-2">
                {overviewPresets
                  .filter(({ value }) => value !== 'custom')
                  .map(({ value, label }) => (
                    <ButtonLink
                      key={value}
                      href={overviewHref('/campaigns', calendar, period, {
                        period: value,
                        from: undefined,
                        to: undefined,
                      })}
                      size="sm"
                      variant={period.preset === value ? 'secondary' : 'outline'}
                      aria-current={period.preset === value ? 'page' : undefined}
                    >
                      {label}
                    </ButtonLink>
                  ))}
              </nav>
              <details className="mb-4 text-sm" open={period.preset === 'custom'}>
                <summary className="mb-2 cursor-pointer font-semibold">بازهٔ دلخواه</summary>
                <form
                  key={`${period.from}:${period.to}`}
                  action="/campaigns"
                  method="get"
                  className="grid items-end gap-2 sm:grid-cols-3"
                >
                  <input type="hidden" name="period" value="custom" />
                  <input
                    type="hidden"
                    name="day"
                    value={formatCalendarDay(calendar.anchor, 'gregory')}
                  />
                  {calendar.view && (
                    <input type="hidden" name="activityView" value={calendar.view} />
                  )}
                  {calendar.status && (
                    <input type="hidden" name="activityStatus" value={calendar.status} />
                  )}
                  <DualCalendarPicker
                    kind="date"
                    name="from"
                    label="از تاریخ گزارش"
                    defaultValue={period.from}
                    required
                  />
                  <DualCalendarPicker
                    kind="date"
                    name="to"
                    label="تا تاریخ گزارش"
                    defaultValue={period.to}
                    required
                  />
                  <Button type="submit" variant="secondary">
                    اعمال بازهٔ دلخواه
                  </Button>
                </form>
              </details>
              {!period.valid ? (
                <Alert tone="danger">بازهٔ گزارش باید معتبر، به‌ترتیب و حداکثر ۹۲ روز باشد.</Alert>
              ) : !report ? (
                <Alert tone="danger" action={<RetryButton />}>
                  گزارش عملکرد در دسترس نیست.
                </Alert>
              ) : (
                <>
                  <dl className="grid grid-cols-2 gap-2 xl:grid-cols-5">
                    {[
                      ['خرید تأییدشده', formatAdminInteger(report.totals.confirmedOrders)],
                      [
                        'خرید منتسب به کمپین',
                        formatAdminInteger(report.totals.campaignAttributedOrders),
                      ],
                      ['وصول خالص', formatAdminToman(report.totals.netCollectedToman)],
                      ['تخفیف خرید قطعی', formatAdminToman(report.totals.orderDiscountToman)],
                      [
                        'هزینهٔ تبلیغات ثبت‌شده',
                        report.totals.recordedSpendToman == null
                          ? 'هزینه‌ای ثبت نشده'
                          : formatAdminToman(report.totals.recordedSpendToman),
                      ],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="rounded border border-[var(--admin-color-border)] p-3"
                      >
                        <dt className="text-xs">{label}</dt>
                        <dd className="mt-1 break-words font-bold">{value}</dd>
                      </div>
                    ))}
                  </dl>
                  <div className="mt-3">
                    <ButtonLink
                      href={growthDashboardHref(reportFilters)}
                      variant="outline"
                      size="sm"
                    >
                      گزارش تفصیلی همین بازه
                    </ButtonLink>
                  </div>
                </>
              )}
            </>
          ) : (
            <p className="text-sm">نمایش شاخص‌های مالی به مجوز مشاهدهٔ گزارش مالی نیاز دارد.</p>
          )}
        </Card>
      )}
      {!full && <ActivityUpdates data={data} />}
      <CampaignCalendarView data={data} calendar={calendar} period={period} full={full} />
      {!full && report && (
        <Card
          title="روند فروش، تخفیف و تبلیغات"
          description="از شاخص روند، وصول خالص، تخفیف خرید یا هزینهٔ ثبت‌شده را انتخاب کنید."
        >
          <GrowthDashboardTrend daily={report.daily} overview key={`${period.from}:${period.to}`} />
        </Card>
      )}
    </main>
  );
}
