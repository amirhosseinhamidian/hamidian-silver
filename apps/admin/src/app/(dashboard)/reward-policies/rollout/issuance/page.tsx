import type { components } from '@hamidian/contracts';
import { cookies } from 'next/headers';
import { Badge, type BadgeTone } from '@/components/ui/badge';
import { Button, ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DataTable, type DataTableColumn } from '@/components/ui/data-table';
import { Input } from '@/components/ui/form-control';
import { ClubOperationsRefresh } from '@/components/reward-policies/club-operations-refresh';
import { WalletActionForm } from '@/components/reward-policies/wallet-action-form';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readClubSource } from '@/lib/reward-policies/customer-club-dashboard';
import {
  clubOperationsPath,
  readClubOperationsFilters,
} from '@/lib/reward-policies/club-operations';
import { asObject } from '@/lib/reward-policies/policy-simulator';
import {
  formatAdminDateTime,
  formatAdminInteger,
  toAsciiDigits,
} from '@/lib/presentation/formatters';

export const dynamic = 'force-dynamic';
const path = '/reward-policies/rollout/issuance';
type Report = components['schemas']['IssuanceQueuePageDto'];
type Row = Report['items'][number];
type Query = Record<string, string | string[] | undefined>;

const filters = {
  all: 'همه',
  purchase: 'پاداش خرید',
  referral: 'پاداش معرفی',
  errors: 'نیازمند پیگیری',
} as const;
const sources = { PURCHASE: 'پاداش خرید', REFERRAL: 'پاداش معرفی' } as const;
const reasonLabels: Partial<Record<NonNullable<Row['reason']>, string>> = {
  REVIEW_HOLD: 'این مورد به‌صورت دستی برای بررسی نگه داشته شده است.',
  LEASE_EXPIRED: 'مهلت پردازش پایان یافته و سامانه باید وضعیت کار را دوباره بررسی کند.',
  LEASE_EXHAUSTED: 'مهلت پردازش پایان یافته و سقف تلاش‌ها هم پر شده است.',
  PROCESSING_FAILED: 'صدور اعتبار با خطای پردازش روبه‌رو شده است.',
  PROCESSING_ERROR: 'پردازش پاداش معرفی با خطای موقت روبه‌رو شد.',
  RISK_PENDING: 'پاداش در انتظار تعیین تکلیف پروندهٔ ریسک معرفی است.',
  RECOVERY_DUE: 'بخشی از اعتبار به تطبیق یا اصلاح نیاز دارد.',
  DELIVERY_PENDING: 'پاداش در انتظار تحویل سفارش است.',
  RETURN_PENDING: 'پردازش تا مشخص شدن وضعیت مرجوعی در انتظار است.',
  ORDER_INELIGIBLE: 'سفارش واجد شرایط دریافت پاداش نیست.',
  POLICY_DISABLED: 'سیاست پاداش این سفارش غیرفعال است.',
  POLICY_INELIGIBLE: 'سفارش شرایط سیاست پاداش را ندارد.',
  WALLET_POLICY_INELIGIBLE: 'قواعد کیف پول اجازهٔ صدور این پاداش را نمی‌دهند.',
  REFERRAL_COMBINATION_EXCLUDED: 'طبق سیاست، این پاداش با پاداش معرفی جمع نمی‌شود.',
  EXISTING_PURCHASE_CREDIT: 'اعتبار خرید این سفارش پیش از این ثبت شده است.',
  NO_REWARD: 'برای این سفارش پاداشی محاسبه نشده است.',
  NO_PENDING_CREDIT: 'اعتبار در انتظار فعال‌سازی وجود ندارد.',
  CREDIT_EXPIRED: 'مهلت اعتبار سر رسیده است.',
  ATTRIBUTION_EXPIRED: 'مهلت انتساب معرفی پایان یافته است.',
  BUYER_DISCOUNT_ALREADY_APPLIED: 'هدیهٔ معرفی در خرید اعمال شده است.',
  RISK_REJECTED: 'پاداش در فرایند بررسی ریسک رد شده است.',
  REFERRER_INELIGIBLE: 'معرف شرایط دریافت این پاداش را ندارد.',
  PROGRAM_DISABLED: 'برنامهٔ پاداش این معرفی غیرفعال است.',
  UNCONFIRMED: 'اطلاعات لازم برای تأیید هنوز کامل نشده است.',
  NO_MATCH: 'شرط منطبق در سیاست پیدا نشد.',
  USE_LIMIT: 'سقف دفعات استفاده پر شده است.',
  BUDGET_LIMIT: 'سقف بودجهٔ سیاست پر شده است.',
  VALUE_LIMIT: 'مبلغ از سقف سیاست عبور می‌کند.',
  ACTIVATED: 'اعتبار ثبت و فعال شده است.',
  ISSUED: 'صدور اعتبار ثبت شده است.',
  CORRECTED: 'اصلاح اعتبار ثبت شده است.',
};

function reference(row: Row) {
  return row.orderNumber ?? row.referenceId.slice(0, 8).toUpperCase();
}

function sourceLabel(row: Row) {
  return row.recipient
    ? sources[row.source] + (row.recipient === 'REFERRER' ? ' · معرف' : ' · معرفی‌شونده')
    : sources[row.source];
}

function rowKey(row: Row) {
  return [row.source, row.referenceId, row.recipient].filter(Boolean).join('-');
}

function status(row: Row): [string, BadgeTone] {
  switch (row.stage) {
    case 'ATTENTION':
      return row.nextRetryAt &&
        (row.reason === 'PROCESSING_FAILED' || row.reason === 'PROCESSING_ERROR')
        ? ['تلاش مجدد زمان‌بندی شده', 'warning']
        : ['نیازمند پیگیری', 'danger'];
    case 'DUE':
      return ['آمادهٔ پردازش', 'warning'];
    case 'WAITING':
      return ['در انتظار', 'info'];
    case 'IN_PROGRESS':
      return ['در حال پردازش', 'info'];
    case 'FINISHED':
      if (row.reason === 'ACTIVATED' || row.reason === 'ISSUED') return ['صادرشده', 'success'];
      if (row.status === 'REJECTED') return ['رد شده', 'danger'];
      if (row.status === 'EXPIRED') return ['منقضی', 'neutral'];
      if (row.status === 'SKIPPED') return ['بدون صدور', 'neutral'];
      return ['تکمیل‌شده', 'success'];
  }
}

function StatusBadge({ row }: { row: Row }) {
  const [label, tone] = status(row);
  return (
    <Badge tone={tone} className="whitespace-normal">
      {label}
    </Badge>
  );
}

function shownTime(value: string | null, unknown = '—') {
  return value ? <time dateTime={value}>{formatAdminDateTime(value)}</time> : unknown;
}

export default async function IssuanceQueuePage({
  searchParams,
}: Readonly<{ searchParams: Promise<Query> }>) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: path });
  const query = await searchParams;
  const context = readClubOperationsFilters({ days: query.days, page: query.operationPage });
  const filter =
    typeof query.filter === 'string' && Object.hasOwn(filters, query.filter)
      ? (query.filter as keyof typeof filters)
      : 'all';
  const q = typeof query.q === 'string' ? toAsciiDigits(query.q.trim()).slice(0, 36) : '';
  const number = typeof query.page === 'string' ? Number(query.page) : 1;
  const page = Number.isInteger(number) && number >= 1 && number <= 10_000 ? number : 1;
  const returnQuery = { days: String(context.days), operationPage: String(context.page) };
  const href = (change: { next?: number; filter?: keyof typeof filters; item?: string }) =>
    path +
    '?' +
    new URLSearchParams({
      ...returnQuery,
      filter: change.filter ?? filter,
      page: String(change.next ?? 1),
      ...(q ? { q } : {}),
      ...(change.item ? { item: change.item } : {}),
    }) +
    (change.item ? '#issuance-detail' : '');
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const apiQuery = new URLSearchParams({ filter, page: String(page), ...(q ? { q } : {}) });
  const [data, control] = await Promise.all([
    readClubSource(token, '/wallet/admin/purchase-reward-jobs/issuance-queue?' + apiQuery),
    readClubSource(token, '/wallet/admin/credit-issuance'),
  ]);
  const report = data as Report | null;
  const mode = asObject(control)?.mode;
  const flags = asObject(control);
  const selected =
    typeof query.item === 'string'
      ? report?.items.find((row) => rowKey(row) === query.item)
      : report?.items[0];
  const canReadOrders = user.permissions.includes('orders.read');
  const canWrite = user.permissions.includes('finance.write');
  const summary = report?.summary;
  const values = [
    [
      'در انتظار پردازش',
      summary && formatAdminInteger(summary.pending),
      'در انتظار نوبت، پیش‌نیاز یا فعال شدن صدور',
      'border-blue-200 bg-[var(--admin-color-info-soft)]',
    ],
    [
      'آمادهٔ پردازش',
      summary && formatAdminInteger(summary.ready),
      'موعد پردازش رسیده و پیش‌نیاز صف برقرار است',
      'border-amber-200 bg-[var(--admin-color-warning-soft)]',
    ],
    [
      'موارد نیازمند پیگیری',
      summary && formatAdminInteger(summary.attention),
      'خطای پردازش، تعلیق بررسی یا اصلاح اعتبار',
      'border-red-200 bg-[var(--admin-color-danger-soft)]',
    ],
    [
      'آخرین صدور موفق',
      summary?.latestIssue && formatAdminDateTime(summary.latestIssue.occurredAt),
      summary?.latestIssue
        ? sources[summary.latestIssue.source] + ' · زمان ثبت اعتبار در دفتر'
        : 'زمان آخرین اعتبارِ ثبت‌شده در دفتر',
      'border-emerald-200 bg-[var(--admin-color-success-soft)]',
    ],
  ];
  const columns: DataTableColumn<Row>[] = [
    {
      id: 'ref',
      header: 'مرجع سفارش یا معرفی',
      cell: (row) => (
        <bdi className="font-bold" title={row.referenceId}>
          {reference(row)}
        </bdi>
      ),
    },
    { id: 'source', header: 'نوع پاداش', cell: sourceLabel },
    { id: 'status', header: 'وضعیت', cell: (row) => <StatusBadge row={row} /> },
    {
      id: 'last',
      header: 'آخرین تلاش ثبت‌شده',
      cell: (row) => shownTime(row.lastAttemptAt, 'در دسترس نیست'),
    },
    { id: 'next', header: 'تلاش بعدی', cell: (row) => shownTime(row.nextRetryAt) },
    {
      id: 'action',
      header: 'اقدام',
      cell: (row) => (
        <ButtonLink
          size="sm"
          variant="outline"
          href={href({ next: report?.page, item: rowKey(row) })}
          aria-current={selected && rowKey(selected) === rowKey(row) ? 'true' : undefined}
        >
          {row.canRetry && canWrite ? 'جزئیات و تلاش مجدد' : 'مشاهدهٔ جزئیات'}
        </ButtonLink>
      ),
    },
  ];

  return (
    <main className="admin-container space-y-6 py-6 sm:space-y-8 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">وضعیت و خطاهای صدور پاداش</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            کارهای در صف، خطاها و زمان ثبت اعتبار خرید و معرفی را پیگیری کنید.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <ClubOperationsRefresh />
          <ButtonLink
            href={
              clubOperationsPath +
              '?' +
              new URLSearchParams({ days: returnQuery.days, page: returnQuery.operationPage })
            }
            size="sm"
            variant="outline"
          >
            بازگشت به مرکز عملیات
          </ButtonLink>
        </div>
      </header>
      <dl className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {values.map(([label, value, detail, tone]) => (
          <div key={label} className={`min-w-0 space-y-2 rounded-xl border p-4 ${tone}`}>
            <dt className="text-sm font-bold">{label}</dt>
            <dd className="text-xl font-black tabular-nums">{value ?? 'در دسترس نیست'}</dd>
            <dd className="text-xs leading-6 text-[var(--admin-color-muted)]">{detail}</dd>
          </div>
        ))}
      </dl>
      <div className="flex flex-wrap gap-2 text-xs" aria-label="وضعیت پردازش خودکار">
        <Badge tone={mode === 'LIVE' ? 'success' : 'neutral'}>
          صدور جدید{' '}
          {mode === 'LIVE'
            ? 'فعال'
            : mode === 'PAUSED'
              ? 'متوقف'
              : mode === 'SHADOW'
                ? 'در حالت شبیه‌سازی'
                : 'در دسترس نیست'}
        </Badge>
        {(
          [
            ['purchaseRewardWorkerEnabled', 'پردازش پاداش خرید'],
            ['referralGrantWorkerEnabled', 'پردازش پاداش معرفی'],
          ] as const
        ).map(([key, label]) => (
          <Badge key={key} tone={flags?.[key] === true ? 'success' : 'neutral'}>
            {label}{' '}
            {flags?.[key] === true ? 'فعال' : flags?.[key] === false ? 'غیرفعال' : 'در دسترس نیست'}
          </Badge>
        ))}
        <span className="self-center rounded-lg border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] px-2 py-1 text-[var(--admin-color-muted)]">
          آخرین نتیجهٔ ثبت‌شدهٔ پردازش ·{' '}
          {shownTime(summary?.latestProcessingAt ?? null, 'در دسترس نیست')}
        </span>
      </div>
      <section aria-labelledby="issuance-queue-title" className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <h2 id="issuance-queue-title" className="text-lg font-bold">
            صف صدور پاداش
          </h2>
          <nav aria-label="فیلتر صف" className="flex flex-wrap gap-2">
            {(Object.keys(filters) as Array<keyof typeof filters>).map((key) => (
              <ButtonLink
                key={key}
                href={href({ filter: key })}
                size="sm"
                aria-current={key === filter ? 'true' : undefined}
                variant={key === filter ? 'primary' : 'outline'}
              >
                {filters[key]}
              </ButtonLink>
            ))}
          </nav>
        </div>
        <form action={path} aria-label="جست‌وجوی صف" className="flex flex-wrap items-end gap-2">
          <input type="hidden" name="days" value={returnQuery.days} />
          <input type="hidden" name="operationPage" value={returnQuery.operationPage} />
          <input type="hidden" name="filter" value={filter} />
          <label className="grid min-w-0 flex-1 gap-1 text-xs sm:max-w-sm">
            شمارهٔ کامل سفارش یا شناسهٔ معرفی
            <Input name="q" defaultValue={q} maxLength={36} />
          </label>
          <Button type="submit" size="sm">
            جست‌وجو
          </Button>
          {q && (
            <ButtonLink
              href={path + '?' + new URLSearchParams({ ...returnQuery, filter })}
              variant="outline"
              size="sm"
            >
              پاک کردن جست‌وجو
            </ButtonLink>
          )}
        </form>
        <DataTable
          caption="صف صدور پاداش"
          rows={report?.items ?? []}
          columns={columns}
          getRowKey={rowKey}
          getRowClassName={(row) =>
            selected && rowKey(selected) === rowKey(row)
              ? 'bg-[var(--admin-color-primary-soft)]'
              : undefined
          }
          error={!report ? { description: 'اطلاعات صف دریافت نشد.' } : undefined}
          emptyTitle="در این فیلتر موردی پیدا نشد"
          footer={
            report && (
              <nav
                aria-label="صفحه‌بندی صف صدور"
                className="flex flex-wrap items-center gap-3 border-t border-[var(--admin-color-border)] p-4 text-sm"
              >
                <span>
                  صفحهٔ {formatAdminInteger(report.page)} · {formatAdminInteger(report.total)} مورد
                </span>
                {report.page > 1 && (
                  <ButtonLink href={href({ next: report.page - 1 })} size="sm" variant="outline">
                    صفحهٔ قبل
                  </ButtonLink>
                )}
                {report.page * report.pageSize < report.total && (
                  <ButtonLink href={href({ next: report.page + 1 })} size="sm" variant="outline">
                    صفحهٔ بعد
                  </ButtonLink>
                )}
              </nav>
            )
          }
        />
      </section>
      {selected && (
        <Card id="issuance-detail" title="جزئیات مورد انتخاب‌شده" className="scroll-mt-20">
          <div className="grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
            <dl className="grid gap-4 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-[var(--admin-color-muted)]">مرجع</dt>
                <dd>
                  <bdi className="font-bold" title={selected.referenceId}>
                    {reference(selected)}
                  </bdi>
                </dd>
              </div>
              <div>
                <dt className="text-[var(--admin-color-muted)]">نوع پاداش</dt>
                <dd>{sourceLabel(selected)}</dd>
              </div>
              <div>
                <dt className="text-[var(--admin-color-muted)]">وضعیت فعلی</dt>
                <dd className="mt-1">
                  <StatusBadge row={selected} />
                </dd>
              </div>
              <div>
                <dt className="text-[var(--admin-color-muted)]">تعداد تلاش‌های ثبت‌شده</dt>
                <dd>{formatAdminInteger(selected.attempts)}</dd>
              </div>
              <div>
                <dt className="text-[var(--admin-color-muted)]">آخرین تلاش</dt>
                <dd>{shownTime(selected.lastAttemptAt, 'در دسترس نیست')}</dd>
              </div>
              <div>
                <dt className="text-[var(--admin-color-muted)]">تلاش بعدی</dt>
                <dd>{shownTime(selected.nextRetryAt)}</dd>
              </div>
            </dl>
            <div className="space-y-4">
              <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm leading-7">
                {selected.reason
                  ? (reasonLabels[selected.reason] ??
                    'جزئیات قابل نمایش برای نتیجهٔ این پردازش ثبت نشده است.')
                  : 'برای این مورد هنوز نتیجه‌ای ثبت نشده است.'}
                {selected.nextRetryAt &&
                  (selected.reason === 'PROCESSING_ERROR' ||
                    selected.reason === 'PROCESSING_FAILED') &&
                  ' تلاش بعدی زمان‌بندی شده است.'}
              </p>
              <div className="flex flex-wrap items-start gap-2">
                {selected.canRetry && selected.orderId && canWrite && (
                  <WalletActionForm
                    key={rowKey(selected)}
                    action={{ kind: 'retry', id: selected.orderId }}
                    label="تلاش مجدد"
                    fieldId="issuance-retry"
                  />
                )}
                {selected.orderId && canReadOrders && (
                  <ButtonLink
                    href={'/orders?orderId=' + selected.orderId}
                    size="sm"
                    variant="outline"
                  >
                    مشاهدهٔ سفارش
                  </ButtonLink>
                )}
                {selected.source === 'REFERRAL' && (
                  <ButtonLink
                    href={
                      selected.reason === 'RISK_PENDING'
                        ? '/reward-policies/referral-risk?case=' + selected.referenceId
                        : '/reward-policies/referral-grants'
                    }
                    size="sm"
                    variant="outline"
                  >
                    {selected.reason === 'RISK_PENDING'
                      ? 'بررسی پروندهٔ ریسک'
                      : 'گزارش پاداش معرفی'}
                  </ButtonLink>
                )}
              </div>
            </div>
          </div>
        </Card>
      )}
    </main>
  );
}
