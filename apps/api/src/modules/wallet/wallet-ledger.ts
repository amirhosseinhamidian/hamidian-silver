import type { Prisma } from '../../generated/prisma/client';
import type { WalletBucket, WalletSource } from '../../generated/prisma/enums';

export function spendableWalletLots(userId: string, now: Date): Prisma.WalletLotWhereInput {
  return {
    userId,
    expiresAt: { gt: now },
    OR: [
      { referralGrantJob: null },
      { referralGrantJob: { recoveryDueToman: 0, nextAttemptAt: null } },
    ],
  };
}

export const bucketField = {
  PENDING: 'pendingToman',
  AVAILABLE: 'availableToman',
  RESERVED: 'reservedToman',
  CAPTURED: 'capturedToman',
  EXPIRED: 'expiredToman',
  REVOKED: 'revokedToman',
} as const satisfies Record<WalletBucket, string>;

export type WalletRequest = {
  userId: string;
  idempotencyKey: string;
};

export type WalletGrant = WalletRequest & {
  orderId: string;
  sourceKey: string;
  amountToman: number;
} & (
    | {
        source: WalletSource;
        policyVersion: number;
        referralPolicyVersion?: never;
        expiresAt: Date;
      }
    | { source: 'PURCHASE'; policyVersion: number; referralPolicyVersion?: never; expiresAt: null }
    | { source: 'REFERRAL'; referralPolicyVersion: number; policyVersion?: never; expiresAt: Date }
  );

export type WalletLotRequest = WalletRequest & { lotId: string };
export type WalletReserve = WalletRequest & { orderId: string; amountToman: number };
export type WalletReservationRequest = WalletRequest & { reservationId: string };
export type WalletCorrection = { actorUserId: string; reason: string };
export type WalletReverseGrant = WalletLotRequest & {
  amountToman: number;
} & Partial<WalletCorrection>;
export type WalletReverseCapture = WalletReservationRequest & {
  amountToman: number;
} & Partial<WalletCorrection>;

export function allocateWalletAmount<T extends { capacity: number }>(
  sources: readonly T[],
  amount: number,
) {
  const allocations: { source: T; amount: number }[] = [];
  let unallocated = amount;
  for (const source of sources) {
    const used = Math.min(Math.max(0, source.capacity), unallocated);
    if (used > 0) allocations.push({ source, amount: used });
    unallocated -= used;
    if (unallocated === 0) break;
  }
  return unallocated === 0 ? allocations : null;
}

export function returnedWalletBucket(now: Date, expiresAt: Date | null) {
  if (expiresAt === null) throw new Error('Reserved wallet credit must have an expiry.');
  return expiresAt > now ? 'AVAILABLE' : 'EXPIRED';
}
