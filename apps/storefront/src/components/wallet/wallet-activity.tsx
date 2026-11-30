import type { components } from '@hamidian/contracts';
import { ButtonLink } from '@/components/ui/button';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { formatWalletDate } from '@/lib/wallet/wallet-presentation';

export type WalletHistory = components['schemas']['CustomerWalletLedgerDto'];
type Operation = WalletHistory['items'][number];
type Movement = Operation['movements'][number];

export const walletSourceLabels = { PURCHASE: 'پاداش خرید', REFERRAL: 'پاداش معرفی' } as const;
const operationLabels: Record<Operation['kind'], string> = {
  GRANT: 'صدور پاداش',
  ACTIVATE: 'فعال‌سازی پاداش',
  RESERVE: 'رزرو برای پرداخت',
  RELEASE: 'آزادسازی رزرو',
  CAPTURE: 'مصرف اعتبار',
  EXPIRE: 'انقضای اعتبار',
  REVOKE_GRANT: 'اصلاح پاداش',
  REVERSE_CAPTURE: 'برگشت اعتبار مصرف‌شده',
};
const bucketLabels: Record<Movement['toBucket'], string> = {
  PENDING: 'در انتظار فعال‌سازی',
  AVAILABLE: 'قابل استفاده',
  RESERVED: 'رزروشده',
  CAPTURED: 'مصرف‌شده',
  EXPIRED: 'منقضی‌شده',
  REVOKED: 'لغوشده',
};

const amountTones = {
  positive: { sign: '+', className: 'text-emerald-900' },
  negative: { sign: '−', className: 'text-red-800' },
  neutral: { sign: '', className: 'text-[var(--sf-color-ink)]' },
};

const badgeTones = {
  PENDING: 'bg-amber-50 text-amber-900',
  AVAILABLE: 'bg-emerald-50 text-emerald-900',
  RESERVED: 'bg-amber-50 text-amber-900',
  CAPTURED: 'bg-[var(--sf-color-surface-emphasis)] text-[var(--sf-color-ink)]',
  EXPIRED: 'bg-[var(--sf-color-surface-emphasis)] text-[var(--sf-color-ink)]',
  REVOKED: 'bg-red-50 text-red-800',
};

export function isWalletHistory(value: WalletHistory) {
  return Array.isArray(value.items) && typeof value.hasMore === 'boolean';
}

function amountTone(operation: Operation, pending: boolean, expired: boolean) {
  if (pending) return amountTones.neutral;
  switch (operation.kind) {
    case 'ACTIVATE':
      return amountTones.positive;
    case 'REVERSE_CAPTURE':
      return expired ? amountTones.neutral : amountTones.positive;
    case 'CAPTURE':
    case 'EXPIRE':
    case 'REVOKE_GRANT':
      return amountTones.negative;
    default:
      return amountTones.neutral;
  }
}

function MovementDetails({ movements }: { movements: Operation['movements'] }) {
  return (
    <ul className="mt-2 space-y-2 text-xs leading-6 text-[var(--sf-color-muted)]">
      {movements.map((entry, index) => {
        const orderId = entry.reservationOrderId ?? entry.originOrderId;
        return (
          <li key={`${entry.lotId}-${index}`} className="space-x-2 space-x-reverse">
            <span>
              {walletSourceLabels[entry.source]} · {formatTomanPrice(entry.amountToman)}
            </span>
            {entry.expiresAt ? (
              <span>
                سررسید <time dateTime={entry.expiresAt}>{formatWalletDate(entry.expiresAt)}</time>
              </span>
            ) : entry.toBucket === 'PENDING' ? (
              <span>مهلت مصرف از فعال‌سازی شروع می‌شود</span>
            ) : null}
            {orderId && (
              <ButtonLink
                size="sm"
                variant="text"
                href={`/account/orders/${encodeURIComponent(orderId)}`}
              >
                مشاهدهٔ سفارش
              </ButtonLink>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function WalletActivity({
  items,
  showDetails = false,
}: {
  items: readonly Operation[];
  showDetails?: boolean;
}) {
  if (items.length === 0)
    return (
      <p className="py-3 text-sm text-[var(--sf-color-muted)]">
        هنوز فعالیتی در تاریخچهٔ اعتبار ثبت نشده است.
      </p>
    );
  return (
    <table
      role="table"
      aria-label="تاریخچهٔ اعتبار"
      className="block w-full text-sm md:table md:table-fixed"
    >
      <thead role="rowgroup" className="hidden bg-[var(--sf-color-surface)] md:table-header-group">
        <tr role="row">
          {['فعالیت', 'منبع', 'تاریخ', 'مبلغ', 'وضعیت'].map((label, index) => (
            <th
              key={label}
              role="columnheader"
              scope="col"
              className={`p-3 text-start ${index === 0 ? 'w-[29%]' : ''}`}
            >
              {label}
            </th>
          ))}
        </tr>
      </thead>
      <tbody role="rowgroup" className="block md:table-row-group">
        {items.map((operation) => {
          const statuses = [...new Set(operation.movements.map(({ toBucket }) => toBucket))];
          const sources = [
            ...new Set(operation.movements.map(({ source }) => walletSourceLabels[source])),
          ];
          const amount = operation.movements.reduce((sum, { amountToman }) => sum + amountToman, 0);
          const tone = amountTone(
            operation,
            statuses.includes('PENDING'),
            statuses.includes('EXPIRED'),
          );
          return (
            <tr
              key={operation.id}
              role="row"
              className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-2 gap-y-2 border-t border-[var(--sf-color-border)] py-3 align-top md:table-row md:py-0"
            >
              <th
                role="rowheader"
                scope="row"
                className="col-start-1 row-start-1 min-w-0 text-start font-semibold md:p-3"
              >
                {operationLabels[operation.kind]}
                {showDetails && <MovementDetails movements={operation.movements} />}
              </th>
              <td
                role="cell"
                className="col-start-1 row-start-2 min-w-0 text-xs text-[var(--sf-color-muted)] md:p-3 md:text-sm"
              >
                {sources.join('، ') || '—'}
              </td>
              <td
                role="cell"
                className="col-start-1 row-start-3 min-w-0 text-xs text-[var(--sf-color-muted)] md:p-3 md:text-sm"
              >
                <time dateTime={operation.recordedAt}>
                  {formatWalletDate(operation.recordedAt)}
                </time>
              </td>
              <td
                role="cell"
                className={`col-start-2 row-start-1 text-end font-bold md:p-3 md:text-start ${tone.className}`}
              >
                <bdi>
                  {operation.movements.length > 0 && Number.isSafeInteger(amount)
                    ? `${tone.sign}${formatTomanPrice(amount)}`
                    : '—'}
                </bdi>
              </td>
              <td
                role="cell"
                className="col-start-2 row-start-2 row-span-2 flex max-w-[8rem] flex-wrap content-start justify-end gap-1 md:table-cell md:max-w-none md:p-3"
              >
                {statuses.map((status) => (
                  <span
                    key={status}
                    className={`inline-block rounded-full px-2 py-0.5 text-xs leading-5 ${badgeTones[status]}`}
                  >
                    {bucketLabels[status]}
                  </span>
                ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
