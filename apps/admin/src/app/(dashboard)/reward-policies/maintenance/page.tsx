import { PaymentOperationTabs } from '@/components/transactions/payment-operation-tabs';
import { cookies } from 'next/headers';
import { AdminIcon } from '@/components/layout/admin-icon';
import { WalletMaintenanceBalances } from '@/components/reward-policies/wallet-maintenance-balances';
import { WalletMaintenanceIssues } from '@/components/reward-policies/wallet-maintenance-issues';
import { Alert } from '@/components/ui/alert';
import { ButtonLink } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { requireAdminSession } from '@/lib/auth/session';
import { SESSION_COOKIE_NAME } from '@/lib/auth/session-cookie';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { formatAdminDateTime, formatAdminInteger } from '@/lib/presentation/formatters';
import { parseWalletMaintenanceReport } from '@/lib/reward-policies/wallet-maintenance';

export const dynamic = 'force-dynamic';

const path = '/reward-policies/maintenance';
const maxPage = 10_000;
type SearchParams = { status?: string; page?: string };

async function loadReport(query: URLSearchParams) {
  const token = (await cookies()).get(SESSION_COOKIE_NAME)?.value;
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(
      `/api/v1/wallet/admin/maintenance/report?${query}`,
      token,
    );
    return response.ok ? parseWalletMaintenanceReport(await readJsonResponse(response)) : null;
  } catch {
    return null;
  }
}

export default async function WalletMaintenancePage({
  searchParams,
}: Readonly<{ searchParams: Promise<SearchParams> }>) {
  const user = await requireAdminSession({ permissions: ['finance.read'], returnTo: path });
  const filters = await searchParams;
  const status = filters.status === 'resolved' ? 'resolved' : 'open';
  const requestedPage = Number(filters.page);
  const page =
    Number.isInteger(requestedPage) && requestedPage >= 1 && requestedPage <= maxPage
      ? requestedPage
      : 1;
  const report = await loadReport(new URLSearchParams({ status, page: String(page) }));
  const pageHref = (next: number) => `${path}?status=${status}&page=${next}`;

  return (
    <main className="admin-container space-y-6 py-6 sm:py-8 lg:py-10">
      <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[var(--admin-color-border)] bg-linear-to-bl from-[var(--admin-color-primary-soft)] to-[var(--admin-color-surface)] p-4 sm:p-6">
        <div className="min-w-0 space-y-2.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <AdminIcon
              name="finance"
              className="size-10 shrink-0 rounded-xl bg-[var(--admin-color-primary)] p-2 text-white"
            />
            <h1 className="text-2xl font-black sm:text-3xl">تطبیق مالی کیف پول</h1>
          </div>
          <p className="max-w-2xl text-sm leading-6 text-[var(--admin-color-muted)]">
            این گزارش نشان می‌دهد اعتبار مشتریان در چه وضعیتی است و کدام رزرو، پرداخت یا ماندهٔ کیف
            پول نیاز به بررسی دارد.
          </p>
          {report && (
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={report.enabled ? 'success' : 'warning'} dot>
                {report.enabled ? 'پردازش خودکار فعال است' : 'پردازش خودکار غیرفعال است'}
              </Badge>
              <span className="text-xs text-[var(--admin-color-muted)]">
                زمان گزارش {formatAdminDateTime(report.asOf)}
              </span>
            </div>
          )}
        </div>
        <nav aria-label="دسترسی‌های مرتبط با تطبیق کیف پول" className="flex flex-wrap gap-2">
          {report && (
            <ButtonLink href="#wallet-reconciliation-issues" variant="secondary" size="sm">
              پرونده‌های تطبیق
            </ButtonLink>
          )}
          <ButtonLink href="/customer-club" variant="outline" size="sm">
            داشبورد باشگاه
          </ButtonLink>
          <ButtonLink href="/reward-policies" variant="outline" size="sm">
            پاداش خرید
          </ButtonLink>
        </nav>
      </header>
      <PaymentOperationTabs current="/reward-policies/maintenance" />
      {!report ? (
        <Alert
          tone="danger"
          action={
            <ButtonLink href={pageHref(page)} variant="outline">
              تلاش دوباره
            </ButtonLink>
          }
        >
          دریافت گزارش کیف پول انجام نشد.
        </Alert>
      ) : (
        <>
          {!report.enabled && (
            <Alert tone="warning" title="ثبت خودکار انقضا و بررسی مغایرت‌ها متوقف است">
              اعداد مانده از دفتر کیف پول خوانده می‌شوند. فهرست پرونده‌ها فقط موارد ثبت‌شده تا این
              لحظه را نشان می‌دهد.
            </Alert>
          )}
          <WalletMaintenanceBalances totals={report.totals} />
          <section
            id="wallet-reconciliation-issues"
            aria-labelledby="wallet-reconciliation-issues-title"
            className="scroll-mt-6 space-y-3"
          >
            <div>
              <h2 id="wallet-reconciliation-issues-title" className="text-lg font-black">
                پرونده‌های تطبیق
              </h2>
              <p className="mt-1 text-sm leading-6 text-[var(--admin-color-muted)]">
                مغایرت‌های ثبت‌شده، رزروهای معطل و پرداخت‌های نیازمند بررسی را از این بخش به سفارش
                یا کیف پول مشتری پیگیری کن.
              </p>
            </div>
            <nav aria-label="وضعیت موارد تطبیق" className="mb-4 flex flex-wrap gap-2">
              <ButtonLink
                href={path}
                aria-current={status === 'open' ? 'page' : undefined}
                variant={status === 'open' ? 'primary' : 'outline'}
                size="sm"
              >
                پرونده‌های باز
              </ButtonLink>
              <ButtonLink
                href={`${path}?status=resolved`}
                aria-current={status === 'resolved' ? 'page' : undefined}
                variant={status === 'resolved' ? 'primary' : 'outline'}
                size="sm"
              >
                پرونده‌های تعیین‌تکلیف‌شده
              </ButtonLink>
            </nav>
            <WalletMaintenanceIssues
              rows={report.issues}
              canReadOrders={user.permissions.includes('orders.read')}
              status={status}
              enabled={report.enabled}
              page={page}
            />
            {(page > 1 || report.hasMore) && (
              <nav
                aria-label="صفحه‌بندی موارد تطبیق"
                className="mt-4 flex flex-wrap items-center gap-3"
              >
                {page > 1 && (
                  <ButtonLink href={pageHref(page - 1)} variant="outline" size="sm">
                    صفحهٔ قبل
                  </ButtonLink>
                )}
                <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
                {report.hasMore && page < maxPage && (
                  <ButtonLink href={pageHref(page + 1)} variant="outline" size="sm">
                    صفحهٔ بعد
                  </ButtonLink>
                )}
              </nav>
            )}
          </section>
        </>
      )}
    </main>
  );
}
