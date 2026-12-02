import type { components } from '@hamidian/contracts';

export const walletOperationsPath = '/reward-policies/wallet-operations';
export const walletUuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;

export type AdminWalletBalance = components['schemas']['WalletBalanceDto'] & {
  nextExpiryToman?: number;
};
export type AdminWalletLedger = components['schemas']['WalletLedgerPageDto'];
export type WalletCustomer = components['schemas']['WalletCustomerOptionDto'];
export type WalletDirectory = components['schemas']['WalletDirectoryPageDto'];
export type WalletDirectoryRow = WalletDirectory['items'][number];
export type WalletDirectoryQuery = components['schemas']['WalletDirectoryQueryDto'];
export const walletDirectoryPageSize = 20;

export const walletOperationLabels = {
  GRANT: 'صدور پاداش',
  ACTIVATE: 'فعال‌سازی',
  RESERVE: 'رزرو',
  RELEASE: 'آزادسازی',
  CAPTURE: 'مصرف اعتبار',
  EXPIRE: 'انقضا',
  REVOKE_GRANT: 'اصلاح پاداش',
  REVERSE_CAPTURE: 'برگشت اعتبار',
} as const;

export const walletBucketLabels = {
  PENDING: 'در انتظار فعال‌سازی',
  AVAILABLE: 'قابل مصرف',
  RESERVED: 'رزروشده',
  CAPTURED: 'مصرف‌شده',
  EXPIRED: 'منقضی',
  REVOKED: 'لغوشده',
} as const;

export const walletDirectoryStatusLabels = {
  available: 'دارای اعتبار فعال',
  pending: 'در انتظار فعال‌سازی',
  reserved: 'دارای رزرو',
  expiring: 'نزدیک به انقضا',
  review: 'نیازمند بررسی',
} as const;

export function walletCustomerName({ firstName, lastName }: WalletCustomer) {
  return [firstName, lastName].filter(Boolean).join(' ') || 'نام ثبت نشده';
}

export function walletDirectoryCsv(items: readonly WalletDirectoryRow[]) {
  const rows = items.map((row) => [
    walletCustomerName(row),
    row.phone,
    row.id,
    row.availableToman,
    row.pendingToman,
    row.reservedToman,
    row.expiringToman,
    row.needsReview ? 'نیازمند بررسی' : '—',
  ]);
  const headers = [
    'نام مشتری',
    'موبایل',
    'شناسه',
    'قابل مصرف (تومان)',
    'در انتظار (تومان)',
    'رزروشده (تومان)',
    'نزدیک انقضا (تومان)',
    'تطبیق',
  ];
  return walletCsv(headers, rows);
}

export function walletCsv(
  headers: readonly string[],
  rows: readonly (readonly (string | number)[])[],
) {
  return (
    '\ufeff' +
    [headers, ...rows]
      .map((row) =>
        row
          .map((value) => {
            if (typeof value === 'number') return String(value);
            const safe = /^[\s\ufeff]*[=+@-]|^[\t\r\n]/.test(value) ? "'" + value : value;
            return '"' + safe.replaceAll('"', '""') + '"';
          })
          .join(','),
      )
      .join('\r\n')
  );
}
export type PolicyVersionPage = components['schemas']['RewardPolicyListDto'];
export type PolicyVersion = components['schemas']['RewardPolicyDetailDto'];

export const rewardJobLabels = {
  PENDING: 'در صف',
  PROCESSING: 'در حال پردازش',
  WAITING: 'در انتظار فعال‌سازی',
  COMPLETED: 'تکمیل‌شده',
  SKIPPED: 'بدون پاداش',
  DEAD_LETTER: 'نیازمند پیگیری',
};
export type CustomerRewardJob = {
  orderId: string;
  orderNumber: string;
  status: keyof typeof rewardJobLabels;
  attempts: number;
  resultCode: string | null;
  reviewHeldAt: string | null;
  nextAttemptAt: string;
};
export type RewardJobPage = { items: CustomerRewardJob[]; page: number; hasMore: boolean };
