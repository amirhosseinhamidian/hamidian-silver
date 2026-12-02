import type { components } from '@hamidian/contracts';

import { requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { parseGrowthFilters } from '@/lib/growth/growth-report';
import {
  readClubReferrals,
  readClubRewardQueue,
  readClubRiskQueue,
  readClubSource,
} from './customer-club-dashboard';
import { readIssuanceState } from './growth-rollout';
import { asObject } from './policy-simulator';
import { caseUuid } from './referral-risk';
import { parseWalletMaintenanceReport } from './wallet-maintenance';

export const clubOperationsPath = '/reward-policies/rollout';
export const clubOperationsPeriods = [7, 30] as const;
type OperationsPeriod = (typeof clubOperationsPeriods)[number];

export function readClubOperationsFilters(query: {
  days?: string | string[];
  page?: string | string[];
}) {
  const days = clubOperationsPeriods.find((period) => String(period) === query.days) ?? 7;
  const page =
    typeof query.page === 'string' && /^\d{1,5}$/.test(query.page) ? Number(query.page) : 1;
  return { days, page: page >= 1 && page <= 10_000 ? page : 1 };
}

export const clubWalletOperationLabels = {
  GRANT: 'صدور اعتبار',
  ACTIVATE: 'فعال‌سازی اعتبار',
  CAPTURE: 'مصرف اعتبار',
  EXPIRE: 'انقضای اعتبار',
  REVOKE_GRANT: 'لغو پاداش',
  REVERSE_CAPTURE: 'بازگشت اعتبار مصرفی',
} as const;

type OperationsReport = components['schemas']['WalletOperationsReportDto'];
type ClubOperationKind = keyof typeof clubWalletOperationLabels;

function isClubOperationKind(value: unknown): value is ClubOperationKind {
  return typeof value === 'string' && Object.hasOwn(clubWalletOperationLabels, value);
}

export function isClubOperationsCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function isDateTime(value: unknown) {
  return typeof value === 'string' && Number.isFinite(Date.parse(value));
}

export function readClubOperationsReport(
  value: unknown,
  days: OperationsPeriod,
  page: number,
): OperationsReport | null {
  const report = asObject(value);
  if (
    !report ||
    !isDateTime(report.asOf) ||
    report.page !== page ||
    typeof report.hasMore !== 'boolean' ||
    !isClubOperationsCount(report.expiringCustomers) ||
    !isClubOperationsCount(report.expiringToman) ||
    !Array.isArray(report.totals) ||
    !Array.isArray(report.daily) ||
    report.daily.length !== days ||
    !Array.isArray(report.items) ||
    report.items.length > 8
  )
    return null;

  const kinds = new Set<ClubOperationKind>();
  for (const value of report.totals) {
    const row = asObject(value);
    if (
      !row ||
      !isClubOperationKind(row.kind) ||
      kinds.has(row.kind) ||
      !isClubOperationsCount(row.count) ||
      !isClubOperationsCount(row.amountToman)
    )
      return null;
    kinds.add(row.kind);
  }

  let previousDay: number | undefined;
  for (const value of report.daily) {
    const row = asObject(value);
    if (
      !row ||
      typeof row.day !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(row.day) ||
      !isClubOperationsCount(row.issued) ||
      !isClubOperationsCount(row.activated) ||
      !isClubOperationsCount(row.returned)
    )
      return null;
    const day = Date.parse(row.day);
    if (
      !Number.isFinite(day) ||
      new Date(day).toISOString().slice(0, 10) !== row.day ||
      (previousDay !== undefined && day - previousDay !== 86_400_000)
    )
      return null;
    previousDay = day;
  }

  for (const value of report.items) {
    const row = asObject(value);
    if (
      !row ||
      typeof row.id !== 'string' ||
      !caseUuid.test(row.id) ||
      !isClubOperationKind(row.kind) ||
      !isDateTime(row.recordedAt) ||
      !isClubOperationsCount(row.amountToman) ||
      typeof row.recordedByAdmin !== 'boolean'
    )
      return null;
  }
  return report as OperationsReport;
}

async function probeService(request: () => Promise<Response>) {
  const startedAt = performance.now();
  try {
    const response = await request();
    return { ok: response.ok, elapsed: Math.round(performance.now() - startedAt) };
  } catch {
    return { ok: false, elapsed: null };
  }
}

export async function loadClubOperations(
  token: string | undefined,
  { days, page }: { days: OperationsPeriod; page: number },
  canReadPayments: boolean,
  canReadGrowth: boolean,
) {
  const storefrontOrigin = process.env.STOREFRONT_HEALTH_ORIGIN;
  const { from, to } = parseGrowthFilters({});
  const read = (endpoint: string) => readClubSource(token, endpoint);
  const [
    flags,
    wallet,
    jobs,
    referrals,
    risk,
    report,
    payments,
    apiHealth,
    storefrontHealth,
    growth,
  ] = await Promise.all([
    read('/wallet/admin/credit-issuance'),
    read('/wallet/admin/maintenance/report?status=open'),
    read('/wallet/admin/purchase-reward-jobs'),
    read('/referral-grants?days=30'),
    read('/referral-risk/cases?queue=open'),
    read(
      '/wallet/admin/maintenance/operations?' +
        new URLSearchParams({ days: String(days), page: String(page) }),
    ),
    canReadPayments ? read('/payments/operations/summary') : null,
    token
      ? probeService(() =>
          requestAdminCatalog('/api/v1/health/ready', token, {
            signal: AbortSignal.timeout(3_000),
          }),
        )
      : null,
    storefrontOrigin
      ? probeService(() =>
          fetch(new URL('/api/health', storefrontOrigin), {
            cache: 'no-store',
            redirect: 'error',
            signal: AbortSignal.timeout(3_000),
          }),
        )
      : null,
    canReadGrowth
      ? read(
          '/growth-attribution/dashboard?' +
            new URLSearchParams({ from, to, page: '1', limit: '1' }),
        )
      : null,
  ]);
  const queue = readClubRewardQueue(jobs);
  const oldestDueAt = asObject(jobs)?.oldestDueAt;
  return {
    flags: asObject(flags),
    issuance: readIssuanceState(flags),
    wallet: parseWalletMaintenanceReport(wallet),
    queue,
    oldestDueAt: typeof oldestDueAt === 'string' && isDateTime(oldestDueAt) ? oldestDueAt : null,
    referrals: readClubReferrals(referrals),
    risks: readClubRiskQueue(risk),
    report: readClubOperationsReport(report, days, page),
    payments: asObject(payments),
    apiHealth,
    storefrontHealth,
    growth: asObject(asObject(growth)?.totals),
  };
}

export type ClubOperationsData = Awaited<ReturnType<typeof loadClubOperations>>;
