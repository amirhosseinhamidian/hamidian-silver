import type { components } from '@hamidian/contracts';
import { cookies } from 'next/headers';
import { AdminIcon, type AdminIconName } from '@/components/layout/admin-icon';
import {
  WalletCustomerJobs,
  WalletCustomerLedger,
} from '@/components/reward-policies/wallet-customer-ledger';
import { WalletCustomerSearch } from '@/components/reward-policies/wallet-customer-search';
import {
  WalletExpiryManagement,
  type WalletExpiryData,
} from '@/components/reward-policies/wallet-expiry-management';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminPhone,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import { parseWalletMaintenanceReport } from '@/lib/reward-policies/wallet-maintenance';
import {
  walletCustomerName,
  walletOperationLabels,
  walletOperationsPath,
  walletUuid,
  type AdminWalletBalance,
  type AdminWalletLedger,
  type RewardJobPage,
  type WalletDirectory,
} from '@/lib/reward-policies/wallet-operations';

export const dynamic = 'force-dynamic';
type Filters = {
  userId?: string;
  ledgerPage?: string;
  jobPage?: string;
  kind?: string;
  lotPage?: string;
  expiryPage?: string;
};
const root = '/api/v1/wallet/admin';
const reconciliationPath = '/reward-policies/maintenance';
const unavailable = 'در دسترس نیست';
const money = (amount?: number) =>
  typeof amount === 'number' && Number.isSafeInteger(amount)
    ? formatAdminToman(amount)
    : unavailable;
const count = (value?: number) =>
  typeof value === 'number' && Number.isSafeInteger(value)
    ? formatAdminInteger(value)
    : unavailable;

async function readAdmin<T>(
  token: string | undefined,
  path: string,
  body?: unknown,
): Promise<T | null> {
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(path, token, {
      signal: AbortSignal.timeout(5_000),
      ...(body === undefined
        ? {}
        : {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          }),
    });
    return response.ok ? ((await readJsonResponse(response)) as T) : null;
  } catch {
    return null;
  }
}

function pageNumber(value: string | undefined) {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 && number <= 10_000 ? number : 1;
}

const tones = {
  primary: 'bg-[var(--admin-color-primary-soft)] text-[var(--admin-color-primary)]',
  warning: 'bg-[var(--admin-color-warning-soft)] text-[var(--admin-color-warning)]',
  info: 'bg-[var(--admin-color-info-soft)] text-[var(--admin-color-info)]',
  neutral: 'bg-[var(--admin-color-surface-subtle)] text-[var(--admin-color-muted)]',
};

export default async function WalletOperationsPage({
  searchParams,
}: Readonly<{ searchParams: Promise<Filters> }>) {
  const user = await requireAdminSession({
    permissions: ['finance.read'],
    returnTo: walletOperationsPath,
  });
  const canWrite = user.permissions.includes('finance.write');
  const canReadOrders = user.permissions.includes('orders.read');
  const filters = await searchParams;
  const input = typeof filters.userId === 'string' ? filters.userId.trim().toLowerCase() : '';
  const requestedId = walletUuid.test(input) ? input : null;
  const kind =
    typeof filters.kind === 'string' && Object.hasOwn(walletOperationLabels, filters.kind)
      ? filters.kind
      : undefined;
  const ledgerPage = pageNumber(filters.ledgerPage);
  const jobPage = pageNumber(filters.jobPage);
  const lotPage = pageNumber(filters.lotPage);
  const expiryPage = pageNumber(filters.expiryPage);
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  const get = <T,>(path: string, body?: unknown) => readAdmin<T>(token, root + path, body);
  const [directory, report, requested] = await Promise.all([
    get<WalletDirectory>('/customers/directory', {}),
    get<components['schemas']['WalletMaintenanceReportDto']>('/maintenance/report?status=open'),
    requestedId ? get<WalletDirectory>('/customers/directory', { q: requestedId }) : null,
  ]);
  const summary = parseWalletMaintenanceReport(report);
  const selected = input ? requested?.items[0] : directory?.items[0];
  const userId = selected?.id;
  const ledgerQuery = (page: number, operationKind = kind) =>
    new URLSearchParams({
      page: String(page),
      ...(operationKind ? { kind: operationKind } : {}),
    }).toString();
  const [balance, ledger, jobs, latestLedger, expiryData] = userId
    ? await Promise.all([
        get<AdminWalletBalance>('/' + userId),
        get<AdminWalletLedger>('/' + userId + '/ledger?' + ledgerQuery(ledgerPage)),
        get<RewardJobPage>('/purchase-reward-jobs/customers/' + userId + '?page=' + jobPage),
        ledgerPage !== 1 || kind ? get<AdminWalletLedger>('/' + userId + '/ledger?page=1') : null,
        get<WalletExpiryData>(
          `/${userId}/expiry-management?lotPage=${lotPage}&historyPage=${expiryPage}`,
        ),
      ])
    : [null, null, null, null, null];
  const latest = (ledgerPage === 1 && !kind ? ledger : latestLedger)?.items[0];
  const customerHref = walletOperationsPath + '?userId=' + (userId ?? '');
  const href = (
    nextLedgerPage: number,
    nextJobPage: number,
    nextLotPage = lotPage,
    nextExpiryPage = expiryPage,
  ) =>
    customerHref +
    '&' +
    new URLSearchParams({
      ledgerPage: String(nextLedgerPage),
      jobPage: String(nextJobPage),
      ...(nextLotPage > 1 ? { lotPage: String(nextLotPage) } : {}),
      ...(nextExpiryPage > 1 ? { expiryPage: String(nextExpiryPage) } : {}),
      ...(kind ? { kind } : {}),
    });
  const metrics: {
    label: string;
    value: string;
    detail: string;
    icon: AdminIconName;
    tone: keyof typeof tones;
  }[] = [
    {
      label: 'اعتبار قابل استفاده',
      value: money(report?.spendableToman),
      detail: 'مانده‌ای که مشتریان می‌توانند مصرف کنند',
      icon: 'finance',
      tone: 'primary',
    },
    {
      label: 'در انتظار فعال‌سازی',
      value: money(summary?.totals.pendingToman),
      detail: 'پاداش‌های فعال‌نشده',
      icon: 'clock',
      tone: 'info',
    },
    {
      label: 'اعتبار رزروشده',
      value: money(summary?.totals.reservedToman),
      detail: 'اعتبار سفارش‌های در جریان',
      icon: 'products',
      tone: 'info',
    },
    {
      label: 'اعتبار نزدیک به انقضا',
      value: money(report?.expiringToman),
      detail: 'ماندهٔ فعال با سررسید تا ۷ روز آینده',
      icon: 'clock',
      tone: 'warning',
    },
    {
      label: 'مشتریان دارای کیف پول',
      value: count(report?.walletCustomers),
      detail: 'حساب‌های دارای سابقهٔ اعتبار',
      icon: 'users',
      tone: 'neutral',
    },
  ];

  return (
    <main className="admin-container space-y-5 py-6 sm:space-y-6 sm:py-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-black sm:text-3xl">مدیریت کیف پول مشتریان</h1>
          <p className="mt-2 text-sm leading-6 text-[var(--admin-color-muted)]">
            ماندهٔ اعتبار مشتریان و گردش دفتر کیف پول را بررسی و موارد نیازمند رسیدگی را پیگیری کن.
          </p>
        </div>
        <ButtonLink href="/customer-club" size="sm" variant="outline">
          داشبورد باشگاه
        </ButtonLink>
      </header>

      <dl
        className="grid gap-3 min-[27rem]:grid-cols-2 md:grid-cols-3 min-[90rem]:grid-cols-5"
        aria-label="شاخص‌های سراسری کیف پول"
      >
        {metrics.map(({ label, value, detail, icon, tone }) => (
          <div
            key={label}
            className="space-y-2 rounded-xl border border-[var(--admin-color-border)] bg-[var(--admin-color-surface)] p-4 shadow-[var(--admin-shadow-sm)]"
          >
            <AdminIcon name={icon} className={'size-8 rounded-lg p-1.5 ' + tones[tone]} />
            <dt className="text-sm font-bold">{label}</dt>
            <dd className="break-words text-lg font-black tabular-nums">{value}</dd>
            <dd className="text-xs leading-5 text-[var(--admin-color-muted)]">{detail}</dd>
          </div>
        ))}
      </dl>

      <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,2.6fr)_minmax(16rem,1fr)]">
        <WalletCustomerSearch initial={directory} selectedId={userId} />

        <div className="grid min-w-0 gap-4 xl:col-start-2 xl:row-start-2 xl:row-span-2">
          <Card id="wallet-detail" className="min-w-0 scroll-mt-24" title="جزئیات کیف پول مشتری">
            {!selected ? (
              <p className="text-sm leading-6 text-[var(--admin-color-muted)]">
                {input
                  ? 'حساب انتخاب‌شده در دسترس نیست. مشتری را از فهرست پیدا کن.'
                  : 'برای دیدن مانده و تراکنش‌ها یک مشتری را از فهرست انتخاب کن.'}
              </p>
            ) : (
              <div className="space-y-4">
                <div className="flex items-start gap-3">
                  <AdminIcon
                    name="user"
                    className="size-9 shrink-0 rounded-full bg-[var(--admin-color-primary-soft)] p-2 text-[var(--admin-color-primary)]"
                  />
                  <div className="min-w-0 space-y-1">
                    <h3 className="break-words font-bold">{walletCustomerName(selected)}</h3>
                    <bdi dir="ltr" className="text-sm">
                      {formatAdminPhone(selected.phone)}
                    </bdi>
                    <details className="text-xs text-[var(--admin-color-muted)]">
                      <summary className="w-fit cursor-pointer">شناسهٔ مشتری</summary>
                      <p className="break-all">
                        <bdi>{selected.id}</bdi>
                      </p>
                    </details>
                  </div>
                </div>
                {selected.needsReview && (
                  <Badge dot tone="warning">
                    مورد باز تطبیق
                  </Badge>
                )}
                {balance ? (
                  <dl className="grid gap-2 text-sm">
                    {[
                      ['قابل استفاده', money(balance.availableToman)],
                      ['در انتظار فعال‌سازی', money(balance.pendingToman)],
                      ['رزروشده', money(balance.reservedToman)],
                      ['نزدیک به انقضا · ۷ روز', money(selected.expiringToman)],
                    ].map(([label, value]) => (
                      <div
                        key={label}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-[var(--admin-color-surface-subtle)] px-3 py-2.5"
                      >
                        <dt className="text-xs">{label}</dt>
                        <dd className="font-bold tabular-nums">{value}</dd>
                      </div>
                    ))}
                    {balance.nextExpiryAt && (
                      <div className="space-y-1 border-t border-[var(--admin-color-border)] pt-2 text-xs">
                        <dt>نزدیک‌ترین سررسید</dt>
                        <dd>
                          {money(balance.nextExpiryToman)} ·{' '}
                          <time dateTime={balance.nextExpiryAt}>
                            {formatAdminDateTime(balance.nextExpiryAt)}
                          </time>
                        </dd>
                      </div>
                    )}
                  </dl>
                ) : (
                  <Alert tone="warning">دریافت ماندهٔ مشتری انجام نشد.</Alert>
                )}
                {latest && (
                  <div className="space-y-1 border-t border-[var(--admin-color-border)] pt-3 text-xs">
                    <p className="font-bold">آخرین فعالیت · {walletOperationLabels[latest.kind]}</p>
                    <time dateTime={latest.recordedAt}>
                      {formatAdminDateTime(latest.recordedAt)}
                    </time>
                  </div>
                )}
                <div className="flex flex-wrap gap-2">
                  <ButtonLink
                    href={customerHref + '#wallet-ledger'}
                    variant={canWrite ? 'primary' : 'outline'}
                    size="sm"
                  >
                    {canWrite ? 'بررسی و اصلاح از دفتر' : 'مشاهدهٔ دفتر'}
                  </ButtonLink>
                  <ButtonLink href="#wallet-jobs" variant="outline" size="sm">
                    پردازش پاداش
                  </ButtonLink>
                  <ButtonLink href="#wallet-expiry" variant="outline" size="sm">
                    سررسید و تمدید
                  </ButtonLink>
                </div>
              </div>
            )}
          </Card>

          <Card
            className="min-w-0"
            title="هشدارهای کیف پول"
            description="سررسیدها و مواردی که به رسیدگی نیاز دارند"
          >
            <ul className="grid gap-2 text-sm">
              <li className="rounded-lg bg-[var(--admin-color-warning-soft)] p-3">
                {count(report?.expiringCustomers)}{' '}
                <span className="text-xs">مشتری با اعتبار نزدیک به انقضا</span>
              </li>
              <li className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-3">
                {summary
                  ? (summary.hasMore ? 'بیش از ' : '') + count(summary.issues.length)
                  : unavailable}{' '}
                <span className="text-xs">مورد باز در تطبیق کیف پول</span>
              </li>
            </ul>
            <ButtonLink href={reconciliationPath} className="mt-3" variant="outline" size="sm">
              مشاهدهٔ گزارش تطبیق
            </ButtonLink>
          </Card>
        </div>

        {userId && (
          <div className="grid min-w-0 gap-4 xl:col-start-1">
            <WalletExpiryManagement
              data={expiryData}
              userId={userId}
              canWrite={canWrite}
              lotPage={lotPage}
              historyPage={expiryPage}
              href={(nextLotPage, nextExpiryPage) =>
                href(ledgerPage, jobPage, nextLotPage, nextExpiryPage) + '#wallet-expiry'
              }
            />
            <WalletCustomerLedger
              ledger={ledger}
              userId={userId}
              canWrite={canWrite}
              canReadOrders={canReadOrders}
              page={ledgerPage}
              kind={kind}
              customerHref={customerHref + '&jobPage=' + jobPage}
              href={(next) => href(next, jobPage) + '#wallet-ledger'}
            />
            <WalletCustomerJobs
              jobs={jobs}
              canWrite={canWrite}
              canReadOrders={canReadOrders}
              page={jobPage}
              href={(next) => href(ledgerPage, next) + '#wallet-jobs'}
            />
          </div>
        )}
      </div>
    </main>
  );
}
