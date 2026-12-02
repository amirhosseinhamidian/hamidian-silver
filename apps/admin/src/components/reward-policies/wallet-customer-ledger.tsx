import { WalletActionForm } from '@/components/reward-policies/wallet-action-form';
import { WalletLedgerFilter } from '@/components/reward-policies/wallet-ledger-filter';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ButtonLink } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { TableScrollRegion } from '@/components/ui/data-table';
import {
  formatAdminDateTime,
  formatAdminInteger,
  formatAdminToman,
} from '@/lib/presentation/formatters';
import {
  rewardJobLabels,
  walletBucketLabels,
  walletOperationLabels,
  type AdminWalletLedger,
  type RewardJobPage,
} from '@/lib/reward-policies/wallet-operations';

export function WalletPageLinks({
  page,
  hasMore,
  href,
  label,
}: {
  page: number;
  hasMore: boolean;
  href: (page: number) => string;
  label: string;
}) {
  if (page === 1 && !hasMore) return null;
  return (
    <nav aria-label={label} className="mt-4 flex flex-wrap items-center gap-3">
      {page > 1 && (
        <ButtonLink href={href(page - 1)} size="sm" variant="outline">
          صفحهٔ قبل
        </ButtonLink>
      )}
      <span className="text-sm">صفحهٔ {formatAdminInteger(page)}</span>
      {hasMore && page < 10_000 && (
        <ButtonLink href={href(page + 1)} size="sm" variant="outline">
          صفحهٔ بعد
        </ButtonLink>
      )}
    </nav>
  );
}

export function WalletCustomerLedger({
  ledger,
  userId,
  canWrite,
  canReadOrders,
  page,
  kind,
  customerHref,
  href,
}: {
  ledger: AdminWalletLedger | null;
  userId: string;
  canWrite: boolean;
  canReadOrders: boolean;
  page: number;
  kind?: string;
  customerHref: string;
  href: (page: number) => string;
}) {
  return (
    <Card
      id="wallet-ledger"
      className="min-w-0 scroll-mt-20"
      title="تاریخچهٔ تراکنش‌های کیف پول"
      description="هر ردیف یک جابه‌جایی در دفتر اعتبار مشتری است."
      action={<WalletLedgerFilter value={kind} customerHref={customerHref} />}
    >
      {!ledger ? (
        <Alert tone="danger">دریافت تاریخچهٔ تراکنش‌ها انجام نشد.</Alert>
      ) : ledger.items.length === 0 ? (
        <p className="rounded-lg bg-[var(--admin-color-surface-subtle)] p-4 text-sm">
          تراکنشی مطابق این فیلتر در این صفحه ثبت نشده است.
        </p>
      ) : (
        <TableScrollRegion label="تاریخچهٔ تراکنش‌های کیف پول مشتری">
          <table className="w-full min-w-[38rem] text-sm">
            <caption className="sr-only">گردش دفتر کیف پول و مبالغ به تومان</caption>
            <thead className="bg-[var(--admin-color-surface-subtle)] text-xs text-[var(--admin-color-muted)]">
              <tr>
                {['زمان', 'تراکنش و منبع', 'مبلغ', 'وضعیت', 'مرجع', 'جزئیات'].map((label) => (
                  <th scope="col" key={label} className="p-2.5 text-start whitespace-nowrap">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-[var(--admin-color-border)]">
              {ledger.items.flatMap((entry) =>
                entry.movements.map((movement, index) => {
                  const correction =
                    entry.kind === 'GRANT'
                      ? 'REVOKE_GRANT'
                      : entry.kind === 'CAPTURE'
                        ? 'REVERSE_CAPTURE'
                        : null;
                  const targetId =
                    correction === 'REVOKE_GRANT' ? movement.lotId : movement.reservationId;
                  const orderId = movement.reservationOrderId ?? movement.originOrderId;
                  return (
                    <tr key={entry.id + '-' + index} className="align-top">
                      <td className="p-2.5 text-xs">
                        <time dateTime={entry.recordedAt}>
                          {formatAdminDateTime(entry.recordedAt)}
                        </time>
                      </td>
                      <th scope="row" className="p-2.5 text-start text-xs">
                        <span className="font-bold">{walletOperationLabels[entry.kind]}</span>
                        <span className="mt-1 block font-medium text-[var(--admin-color-muted)]">
                          {movement.source === 'PURCHASE' ? 'پاداش خرید' : 'معرفی دوستان'}
                        </span>
                      </th>
                      <td className="p-2.5 text-xs font-bold whitespace-nowrap tabular-nums">
                        {formatAdminToman(movement.amountToman)}
                      </td>
                      <td className="p-2.5 whitespace-nowrap">
                        <Badge
                          tone={
                            movement.toBucket === 'AVAILABLE'
                              ? 'success'
                              : movement.toBucket === 'PENDING'
                                ? 'warning'
                                : 'neutral'
                          }
                        >
                          {walletBucketLabels[movement.toBucket]}
                        </Badge>
                      </td>
                      <td className="p-2.5 text-xs">
                        {canReadOrders ? (
                          <ButtonLink href={'/orders?orderId=' + orderId} variant="ghost" size="sm">
                            سفارش
                          </ButtonLink>
                        ) : (
                          <bdi title={orderId}>{orderId.slice(0, 8)}</bdi>
                        )}
                      </td>
                      <td className="max-w-72 p-2.5 text-xs">
                        <details>
                          <summary className="w-fit cursor-pointer font-semibold text-[var(--admin-color-primary)]">
                            مشاهده
                          </summary>
                          <div className="mt-2 grid min-w-36 gap-2 rounded-lg bg-[var(--admin-color-surface-subtle)] p-2.5">
                            <p>
                              {movement.expiresAt
                                ? 'سررسید ' + formatAdminDateTime(movement.expiresAt)
                                : 'مهلت از فعال‌سازی آغاز می‌شود'}
                            </p>
                            <p>نسخهٔ سیاست {formatAdminInteger(movement.policyVersion)}</p>
                            <p className="break-all">
                              شناسهٔ بسته <bdi>{movement.lotId}</bdi>
                            </p>
                            {movement.fromBucket && (
                              <p>از وضعیت {walletBucketLabels[movement.fromBucket]}</p>
                            )}
                            {entry.reason && <p className="break-words">دلیل ثبت {entry.reason}</p>}
                            {entry.actorUserId && (
                              <p className="break-all">
                                ثبت‌کننده <bdi>{entry.actorUserId}</bdi>
                              </p>
                            )}
                            {canWrite &&
                              correction &&
                              targetId &&
                              (correction === 'REVOKE_GRANT' || index === 0) && (
                                <WalletActionForm
                                  fieldId={'correction-' + entry.id + '-' + index}
                                  label={
                                    correction === 'REVOKE_GRANT'
                                      ? 'کسر از پاداش'
                                      : 'برگشت اعتبار مصرف‌شده'
                                  }
                                  action={{ kind: 'corrections', id: userId, targetId, correction }}
                                />
                              )}
                          </div>
                        </details>
                      </td>
                    </tr>
                  );
                }),
              )}
            </tbody>
          </table>
        </TableScrollRegion>
      )}
      {ledger && (
        <WalletPageLinks
          page={page}
          hasMore={ledger.hasMore}
          href={href}
          label="صفحه‌بندی تراکنش‌ها"
        />
      )}
    </Card>
  );
}

export function WalletCustomerJobs({
  jobs,
  canWrite,
  canReadOrders,
  page,
  href,
}: {
  jobs: RewardJobPage | null;
  canWrite: boolean;
  canReadOrders: boolean;
  page: number;
  href: (page: number) => string;
}) {
  return (
    <Card id="wallet-jobs" className="min-w-0 scroll-mt-20" title="وضعیت پردازش پاداش خرید">
      {!jobs ? (
        <Alert tone="danger">دریافت وضعیت پردازش انجام نشد.</Alert>
      ) : jobs.items.length === 0 ? (
        <p className="text-sm">موردی برای این حساب در این صفحه ثبت نشده است.</p>
      ) : (
        <ul className="divide-y divide-[var(--admin-color-border)]">
          {jobs.items.map((job) => (
            <li key={job.orderId} className="space-y-2 py-3">
              <div className="flex flex-wrap items-center gap-3 text-sm">
                <strong>{rewardJobLabels[job.status]}</strong>
                {canReadOrders ? (
                  <ButtonLink href={'/orders?orderId=' + job.orderId} size="sm" variant="outline">
                    سفارش {job.orderNumber}
                  </ButtonLink>
                ) : (
                  <span>سفارش {job.orderNumber}</span>
                )}
                {job.resultCode && <bdi className="text-xs">{job.resultCode}</bdi>}
              </div>
              {job.reviewHeldAt ? (
                <p className="text-sm">در قفل بررسی از {formatAdminDateTime(job.reviewHeldAt)}</p>
              ) : (
                (job.status === 'WAITING' || job.status === 'PENDING') && (
                  <p className="text-sm">نوبت بعد {formatAdminDateTime(job.nextAttemptAt)}</p>
                )
              )}
              {canWrite &&
                (job.status === 'PENDING' ||
                  job.status === 'WAITING' ||
                  job.status === 'DEAD_LETTER') && (
                  <WalletActionForm
                    key={String(job.reviewHeldAt)}
                    fieldId={'hold-' + job.orderId}
                    label={job.reviewHeldAt ? 'برداشتن قفل بررسی' : 'قفل برای بررسی'}
                    action={{ kind: 'review-hold', id: job.orderId, hold: !job.reviewHeldAt }}
                  />
                )}
              {canWrite && job.status === 'DEAD_LETTER' && !job.reviewHeldAt && (
                <WalletActionForm
                  fieldId={'retry-' + job.orderId}
                  label="تلاش دوبارهٔ پردازش"
                  action={{ kind: 'retry', id: job.orderId }}
                />
              )}
            </li>
          ))}
        </ul>
      )}
      {jobs && (
        <WalletPageLinks
          page={page}
          hasMore={jobs.hasMore}
          href={href}
          label="صفحه‌بندی صف پاداش"
        />
      )}
    </Card>
  );
}
