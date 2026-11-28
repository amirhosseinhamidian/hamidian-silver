import type { components } from '@hamidian/contracts';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { readIssuanceState } from './growth-rollout';
import { asObject } from './policy-simulator';
import { caseUuid } from './referral-risk';
import { parseWalletMaintenanceReport } from './wallet-maintenance';

export const clubReportPeriods = [30, 90, 365] as const;

export function readClubReportPeriod(value: string | string[] | undefined) {
  return clubReportPeriods.find((days) => String(days) === value) ?? 30;
}

const referralKeys = [
  'registered',
  'converted',
  'pending',
  'approved',
  'rejected',
  'expired',
  'flagged',
  'grantedToman',
  'buyerDiscountToman',
] as const satisfies readonly (keyof components['schemas']['ReferralGrantTotalsDto'])[];

function isCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

export function readClubReferrals(value: unknown) {
  const totals = asObject(asObject(value)?.totals);
  if (!totals || !referralKeys.every((key) => isCount(totals[key]))) return null;
  const summary = totals as Record<(typeof referralKeys)[number], number>;
  const { registered, converted, pending, approved, rejected, expired } = summary;
  if (converted > registered || pending + approved + rejected + expired !== registered) return null;
  return summary;
}

const rewardStatuses = [
  'PENDING',
  'PROCESSING',
  'WAITING',
  'COMPLETED',
  'SKIPPED',
  'DEAD_LETTER',
] as const;

export function readClubRewardQueue(value: unknown) {
  const queue = asObject(value);
  if (!queue || !isCount(queue.due) || !Array.isArray(queue.statuses)) return null;
  const counts = new Map<string, number>();
  for (const row of queue.statuses) {
    const entry = asObject(row);
    if (
      !entry ||
      !rewardStatuses.some((status) => entry.status === status) ||
      typeof entry.status !== 'string' ||
      !isCount(entry.count) ||
      counts.has(entry.status)
    )
      return null;
    counts.set(entry.status, entry.count);
  }
  return { due: queue.due, failed: counts.get('DEAD_LETTER') ?? 0 };
}

type WalletDashboard = components['schemas']['WalletDashboardDto'];

const activityKinds = ['GRANT', 'ACTIVATE', 'CAPTURE', 'EXPIRE', 'REVOKE_GRANT', 'REVERSE_CAPTURE'];

export function readClubWalletActivity(value: unknown): WalletDashboard | null {
  const report = asObject(value);
  if (
    !report ||
    typeof report.asOf !== 'string' ||
    !Number.isFinite(Date.parse(report.asOf)) ||
    ![
      'activeCustomers',
      'expiringInSevenDaysToman',
      'purchaseIssuedToman',
      'referralIssuedToman',
    ].every((key) => isCount(report[key])) ||
    !Array.isArray(report.months) ||
    report.months.length !== 12 ||
    !Array.isArray(report.activity) ||
    report.activity.length > 5
  )
    return null;

  let previousMonth: number | undefined;
  for (const value of report.months) {
    const row = asObject(value);
    if (
      !row ||
      typeof row.month !== 'string' ||
      !/^\d{4}-(0[1-9]|1[0-2])$/.test(row.month) ||
      !isCount(row.issuedToman) ||
      !isCount(row.capturedToman)
    )
      return null;
    const [year, month] = row.month.split('-').map(Number);
    const index = year * 12 + month;
    if (previousMonth !== undefined && index !== previousMonth + 1) return null;
    previousMonth = index;
  }
  for (const value of report.activity) {
    const row = asObject(value);
    if (
      !row ||
      typeof row.id !== 'string' ||
      !caseUuid.test(row.id) ||
      typeof row.kind !== 'string' ||
      !activityKinds.includes(row.kind) ||
      typeof row.recordedAt !== 'string' ||
      !Number.isFinite(Date.parse(row.recordedAt)) ||
      !isCount(row.amountToman)
    )
      return null;
  }

  return report as WalletDashboard;
}

type ClubRiskCase = Pick<
  components['schemas']['ReferralRiskCaseDto'],
  'attributionId' | 'action' | 'dueAt' | 'overdue'
>;

function isClubRiskCase(value: unknown): value is ClubRiskCase {
  const row = asObject(value);
  return Boolean(
    row &&
    typeof row.attributionId === 'string' &&
    caseUuid.test(row.attributionId) &&
    (row.action === 'REVIEW' || row.action === 'HOLD') &&
    typeof row.overdue === 'boolean' &&
    (row.dueAt === null ||
      (typeof row.dueAt === 'string' && Number.isFinite(Date.parse(row.dueAt)))),
  );
}

export function readClubRiskQueue(value: unknown) {
  const queue = asObject(value);
  if (
    !queue ||
    typeof queue.hasMore !== 'boolean' ||
    !Array.isArray(queue.items) ||
    !queue.items.every(isClubRiskCase)
  )
    return null;
  return { items: queue.items, hasMore: queue.hasMore };
}

export async function readClubSource(token: string | undefined, path: string) {
  if (!token) return null;
  try {
    const response = await requestAdminCatalog(`/api/v1${path}`, token, {
      signal: AbortSignal.timeout(5_000),
    });
    return response.ok ? await readJsonResponse(response) : null;
  } catch {
    return null;
  }
}

export async function loadCustomerClubDashboard(
  token: string | undefined,
  days: (typeof clubReportPeriods)[number],
) {
  const [wallet, referrals, queue, issuance, activity, risks] = await Promise.all([
    readClubSource(token, '/wallet/admin/maintenance/report?status=open'),
    readClubSource(token, `/referral-grants?days=${days}`),
    readClubSource(token, '/wallet/admin/purchase-reward-jobs'),
    readClubSource(token, '/wallet/admin/credit-issuance'),
    readClubSource(token, '/wallet/admin/maintenance/dashboard'),
    readClubSource(token, '/referral-risk/cases?queue=open'),
  ]);
  return {
    wallet: parseWalletMaintenanceReport(wallet),
    referrals: readClubReferrals(referrals),
    queue: readClubRewardQueue(queue),
    issuance: readIssuanceState(issuance),
    activity: readClubWalletActivity(activity),
    risks: readClubRiskQueue(risks),
  };
}

export type CustomerClubDashboard = Awaited<ReturnType<typeof loadCustomerClubDashboard>>;
