import { cookies } from 'next/headers';
import {
  CaseReference,
  ReferralRiskCaseDetail,
  ReferralRiskQueueTable,
} from '@/components/referral-policies/referral-risk-cases';
import {
  ReferralRiskMetrics,
  ReferralRiskPolicySummary,
} from '@/components/referral-policies/referral-risk-overview';
import { ReferralRiskPolicyForm } from '@/components/referral-policies/referral-risk-policy-form';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/ui/empty-state';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import {
  actionLabels,
  caseUuid,
  referralRiskPath,
  type RiskCase,
  type RiskPolicyOverview,
  type RiskQueue,
  type RiskQueueSummary,
} from '@/lib/reward-policies/referral-risk';

export const dynamic = 'force-dynamic';

const queues = [
  ['open', 'در انتظار بررسی'],
  ['resolved', 'تعیین‌تکلیف‌شده'],
  ['all', 'همه'],
] as const;
type Query = { view?: string; page?: string; queue?: string; case?: string; version?: string };

export default async function ReferralRiskPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Query> }>) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: referralRiskPath,
  });
  const canWrite = user.permissions.includes('finance.write');
  const query = await searchParams;
  const view = query.view === 'policy' ? 'policy' : 'cases';
  const pageNumber = Number(query.page);
  const page =
    Number.isInteger(pageNumber) && pageNumber >= 1 && pageNumber <= 10_000 ? pageNumber : 1;
  const queue = query.queue === 'resolved' || query.queue === 'all' ? query.queue : 'open';
  const requestedId =
    typeof query.case === 'string' && caseUuid.test(query.case) ? query.case.toLowerCase() : null;
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;

  async function read<T>(path: string): Promise<T | null> {
    if (!token) return null;
    try {
      const response = await requestAdminCatalog(`/api/v1/referral-risk/${path}`, token, {
        cache: 'no-store',
      });
      return response.ok ? ((await readJsonResponse(response)) as T) : null;
    } catch {
      return null;
    }
  }

  const [policies, cases, summary, requestedDetail] = await Promise.all([
    read<RiskPolicyOverview>(`policies?page=${view === 'policy' ? page : 1}`),
    read<RiskQueue>(
      view === 'cases' ? `cases?page=${page}&queue=${queue}` : 'cases?page=1&queue=all',
    ),
    view === 'cases' ? read<RiskQueueSummary>('cases/summary') : null,
    requestedId ? read<RiskCase>(`cases/${requestedId}`) : null,
  ]);
  const active = policies?.active;
  const policy = policies?.history.find((row) => String(row.version) === query.version) ?? active;
  const selectedId =
    requestedId ?? (view === 'cases' ? cases?.items[0]?.attributionId : null) ?? null;
  const detail = requestedId
    ? requestedDetail
    : selectedId
      ? await read<RiskCase>(`cases/${selectedId}`)
      : null;

  const caseOptions = [
    ...new Map(
      [...(detail ? [detail] : []), ...(cases?.items ?? [])].map((row) => [row.attributionId, row]),
    ).values(),
  ].map((row) => ({
    value: row.attributionId,
    label: `${row.attributionId.slice(0, 8).toUpperCase()} · ${formatAdminDateTime(row.assessedAt)} · ${actionLabels[row.action]}`,
  }));
  const href = (next: number, version?: number | null) => {
    const params = new URLSearchParams({ view, queue, page: String(next) });
    if (selectedId && view === 'policy') params.set('case', selectedId);
    if (version !== undefined && version !== null) params.set('version', String(version));
    return `${referralRiskPath}?${params}`;
  };
  const casesHref = `${referralRiskPath}?queue=${queue}`;
  const policyHref = `${referralRiskPath}?view=policy&queue=${queue}${selectedId ? `&case=${selectedId}` : ''}`;
  const caseHref = (id: string) => `${href(page)}&case=${id}#risk-case`;
  const hasMore = view === 'cases' ? cases?.hasMore : policies?.hasMore;
  const pagination = (page > 1 || hasMore) && (
    <nav aria-label="صفحه‌بندی" className="flex flex-wrap items-center gap-3">
      {page > 1 && (
        <ButtonLink href={href(page - 1)} size="sm" variant="outline">
          صفحهٔ قبل
        </ButtonLink>
      )}
      <span className="text-sm text-[var(--admin-color-muted)]">
        صفحهٔ {formatAdminInteger(page)}
      </span>
      {hasMore && page < 10_000 && (
        <ButtonLink href={href(page + 1)} size="sm" variant="outline">
          صفحهٔ بعد
        </ButtonLink>
      )}
    </nav>
  );

  return (
    <main className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">بررسی ریسک معرفی</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            بررسی معرفی‌های مشکوک و تصمیم‌گیری دربارهٔ پاداش آن‌ها
          </p>
        </div>
        <ButtonLink href="/reward-policies/referrals" size="sm" variant="outline">
          سیاست پاداش معرفی
        </ButtonLink>
      </header>

      {view === 'cases' && <ReferralRiskMetrics summary={summary} />}
      <nav
        aria-label="بخش‌های بررسی ریسک"
        className="flex flex-wrap gap-2 border-b border-[var(--admin-color-border)] pb-3"
      >
        <ButtonLink
          href={casesHref}
          aria-current={view === 'cases' ? 'page' : undefined}
          variant={view === 'cases' ? 'primary' : 'outline'}
        >
          صف پرونده‌ها
        </ButtonLink>
        <ButtonLink
          href={policyHref}
          aria-current={view === 'policy' ? 'page' : undefined}
          variant={view === 'policy' ? 'primary' : 'outline'}
        >
          تنظیمات ریسک
        </ButtonLink>
      </nav>

      {view === 'cases' ? (
        <>
          <div className="grid items-start gap-6 min-[1400px]:grid-cols-[minmax(0,1.38fr)_minmax(0,1fr)]">
            <Card
              title="صف پرونده‌ها"
              description="پرونده‌های دارای مهلت، بر اساس نزدیک‌ترین مهلت نمایش داده می‌شوند."
              className="min-w-0"
            >
              <div className="space-y-5">
                <nav aria-label="وضعیت پرونده‌ها" className="flex flex-wrap gap-2">
                  {queues.map(([key, label]) => {
                    const count = summary
                      ? key === 'all'
                        ? summary.open + summary.resolved
                        : summary[key]
                      : null;
                    return (
                      <ButtonLink
                        key={key}
                        href={`${referralRiskPath}?queue=${key}`}
                        size="sm"
                        aria-current={queue === key ? 'true' : undefined}
                        variant={queue === key ? 'primary' : 'outline'}
                      >
                        {label}
                        {count === null ? '' : ` (${formatAdminInteger(count)})`}
                      </ButtonLink>
                    );
                  })}
                </nav>
                {!cases ? (
                  <Alert
                    tone="danger"
                    action={<ButtonLink href={href(page)}>تلاش دوباره</ButtonLink>}
                  >
                    دریافت صف انجام نشد.
                  </Alert>
                ) : cases.items.length ? (
                  <ReferralRiskQueueTable
                    rows={cases.items}
                    selectedId={selectedId}
                    caseHref={caseHref}
                  />
                ) : (
                  <EmptyState
                    title="پرونده‌ای در این صفحه نیست"
                    description="برای دیدن وضعیت‌های دیگر، فیلتر صف را تغییر دهید."
                  />
                )}
                {pagination}
              </div>
            </Card>
            {detail ? (
              <ReferralRiskCaseDetail
                detail={detail}
                canWrite={canWrite}
                canReadOrders={user.permissions.includes('orders.read')}
                policyHref={policyHref}
                preserveCaseHref={requestedId ? undefined : caseHref(detail.attributionId)}
              />
            ) : (
              <Card title="جزئیات پرونده" className="min-w-0" id="risk-case">
                {selectedId ? (
                  <Alert tone="danger">دریافت پرونده انجام نشد.</Alert>
                ) : (
                  <p className="text-sm text-[var(--admin-color-muted)]">
                    با انتخاب پرونده، شواهد و تصمیم‌های آن اینجا نمایش داده می‌شوند.
                  </p>
                )}
              </Card>
            )}
          </div>
          {active ? (
            <ReferralRiskPolicySummary policy={active} settingsHref={policyHref} />
          ) : (
            <Alert tone="warning">خلاصهٔ سیاست فعال در دسترس نیست.</Alert>
          )}
        </>
      ) : policies && active && policy ? (
        <>
          <ReferralRiskPolicyForm
            key={`${policy.version}:${active.version}`}
            policy={policy}
            expectedVersion={active.version}
            canPublish={canWrite}
            caseOptions={caseOptions}
            selectedCase={detail?.attributionId ?? null}
          />
          <Card
            title="تاریخچهٔ نسخه‌ها"
            description={
              active.version === null
                ? 'سیاست پیش‌فرض سامانه فعال است.'
                : `نسخهٔ فعال ${formatAdminInteger(active.version)}`
            }
          >
            {policies.history.length ? (
              <ul className="mb-3 divide-y divide-[var(--admin-color-border)]">
                {policies.history.map((row) => (
                  <li key={row.version} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                    <ButtonLink
                      href={href(page, row.version)}
                      aria-current={policy.version === row.version ? 'true' : undefined}
                      size="sm"
                      variant={policy.version === row.version ? 'primary' : 'outline'}
                    >
                      نسخهٔ {formatAdminInteger(row.version ?? 0)}
                    </ButtonLink>
                    {row.publishedAt && (
                      <time dateTime={row.publishedAt}>{formatAdminDateTime(row.publishedAt)}</time>
                    )}
                    {row.publishedById && (
                      <span className="text-[var(--admin-color-muted)]">
                        منتشرکننده <CaseReference id={row.publishedById} />
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mb-3 text-sm text-[var(--admin-color-muted)]">
                هنوز نسخه‌ای منتشر نشده است.
              </p>
            )}
            {pagination}
          </Card>
        </>
      ) : (
        <Alert tone="danger" action={<ButtonLink href={href(page)}>تلاش دوباره</ButtonLink>}>
          دریافت سیاست انجام نشد.
        </Alert>
      )}
    </main>
  );
}
