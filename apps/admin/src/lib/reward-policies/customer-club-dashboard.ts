import type { components } from '@hamidian/contracts';
import { readJsonResponse, requestAdminCatalog } from '@/lib/catalog/catalog-api';
import { readIssuanceState } from './growth-rollout';
import { asObject } from './policy-simulator';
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

async function readClubSource(token: string | undefined, path: string) {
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
  const [wallet, referrals, queue, issuance] = await Promise.all([
    readClubSource(token, '/wallet/admin/maintenance/report?status=open'),
    readClubSource(token, `/referral-grants?days=${days}`),
    readClubSource(token, '/wallet/admin/purchase-reward-jobs'),
    readClubSource(token, '/wallet/admin/credit-issuance'),
  ]);
  return {
    wallet: parseWalletMaintenanceReport(wallet),
    referrals: readClubReferrals(referrals),
    queue: readClubRewardQueue(queue),
    issuance: readIssuanceState(issuance),
  };
}

export type CustomerClubDashboard = Awaited<ReturnType<typeof loadCustomerClubDashboard>>;
