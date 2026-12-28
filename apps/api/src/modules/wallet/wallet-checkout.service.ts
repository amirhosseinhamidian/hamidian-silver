import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { MIN_WALLET_CASH_PAYMENT_TOMAN, TOMAN_INT_MAX } from '../../common/toman';
import type { Prisma } from '../../generated/prisma/client';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import type { PromotionLine } from '../promotions/promotion-engine';
import {
  calculateRedemption,
  calculateRewardPolicy,
} from '../reward-policies/reward-policy-engine';
import { RewardPoliciesService } from '../reward-policies/reward-policies.service';
import type { RewardSampleLineDto } from '../reward-policies/dto/reward-policy.dto';
import {
  allocateCheckoutDiscount,
  allocateCheckoutToman,
  type CheckoutPromotion,
} from './wallet-checkout';
import { spendableWalletLots, type WalletCorrection } from './wallet-ledger';
import { WalletLedgerService } from './wallet-ledger.service';
import { purchaseRewardOrderSelect, resolvePurchaseRewardBasis } from './purchase-reward-basis';
import {
  evaluatePurchaseReward,
  readPurchaseRewardBudget,
  rewardablePurchasesAt,
  type RecordedPurchaseReward,
} from './purchase-reward-calculation';
import type { WalletPreviewDto } from './dto/customer-wallet.dto';

type WalletOrder = { id: string; userId: string; walletAppliedToman: number };
type WalletAllocation = {
  policyVersion: number;
  bandCode: string | null;
  amountToman: number;
  lineAmounts: number[];
};
type WalletQuote = {
  allocation: WalletAllocation | null;
  maximumToman?: number;
  redemptionBaseToman?: number;
  reason: WalletPreviewDto['walletUnavailableReason'];
};

export const openWalletAttemptStatuses = [
  'CREATED',
  'REDIRECTED',
  'AWAITING_REVIEW',
  'RECONCILIATION_REQUIRED',
] as const;

@Injectable()
export class WalletCheckoutService {
  constructor(
    private readonly policies: RewardPoliciesService,
    private readonly ledger: WalletLedgerService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async estimatePurchaseReward(
    tx: Prisma.TransactionClient,
    userId: string | null,
    line: PromotionLine,
    promotion: CheckoutPromotion | null | undefined,
    now: Date,
  ) {
    return this.estimateBasketPurchaseReward(tx, userId, now, {
      lines: [
        {
          productId: line.productId,
          categoryIds: [...line.categoryIds],
          merchandiseToman: line.unitSalePriceToman,
          directDiscountToman: allocateCheckoutDiscount([line], promotion)[0],
          settledCreditToman: 0,
          refundedCashToman: 0,
        },
      ],
      couponApplied: false,
      shippingDiscountToman: 0,
    });
  }

  async estimateBasketPurchaseReward(
    tx: Prisma.TransactionClient,
    userId: string | null,
    now: Date,
    sample: {
      lines: (RewardSampleLineDto & { allowPurchaseReward?: boolean })[];
      couponApplied: boolean;
      shippingDiscountToman: number;
    },
  ) {
    if (!this.config?.get<boolean>('PURCHASE_REWARD_WORKER_ENABLED', false)) return 0;
    const [control, { policy }] = await Promise.all([
      tx.growthCreditIssuanceControl.findUnique({ where: { id: 1 }, select: { mode: true } }),
      this.policies.active(now, tx),
    ]);
    if (control?.mode !== 'LIVE' || !policy?.enabled || !policy.definition.enabled) return 0;
    const [{ usage }, previousPurchases] = await Promise.all([
      readPurchaseRewardBudget(tx, userId, null, now),
      userId ? rewardablePurchasesAt(tx, userId, now) : Promise.resolve(null),
    ]);
    // Anonymous visitors have no known purchase rank. Show a conservative estimate.
    const ranks = previousPurchases === null ? [0, 1, 2] : [previousPurchases];
    return Math.min(
      ...ranks.map(
        (previousCompletedPurchases) =>
          calculateRewardPolicy(policy.version, policy.definition, {
            ...sample,
            outcome: 'PAID',
            otherOrderIncentivesToman: 0,
            availableCreditToman: 0,
            usage,
            previousCompletedPurchases,
          }).estimatedRewardToman,
      ),
    );
  }

  async quote(
    tx: Prisma.TransactionClient,
    userId: string,
    lines: readonly PromotionLine[],
    payableBeforeWalletToman: number,
    promotion?: CheckoutPromotion | null,
    appliedDiscounts?: readonly number[],
    requestedToman?: number,
    excludedNetAmounts?: readonly number[],
  ): Promise<WalletQuote> {
    if (this.config?.get<boolean>('WALLET_CHECKOUT_ENABLED') === false)
      return { allocation: null, reason: 'POLICY_DISABLED' };
    const cashCap = payableBeforeWalletToman - MIN_WALLET_CASH_PAYMENT_TOMAN;
    if (cashCap <= 0) return { allocation: null, reason: 'MINIMUM_CASH' };

    const now = new Date();
    const { policy } = await this.policies.active(now, tx);
    if (!policy?.enabled) return { allocation: null, reason: 'POLICY_DISABLED' };

    const balance = await tx.walletLot.aggregate({
      where: { ...spendableWalletLots(userId, now), availableToman: { gt: 0 } },
      _sum: { availableToman: true },
    });
    const availableToman = Math.min(balance._sum.availableToman ?? 0, TOMAN_INT_MAX);
    if (!availableToman) return { allocation: null, reason: 'NO_AVAILABLE_CREDIT' };

    const couponApplied = promotion?.rule.coupon ?? false;
    if (couponApplied && !policy.definition.redemptionEligibility.allowCoupon) {
      return { allocation: null, reason: 'COUPON_EXCLUDED' };
    }

    const merchandise = lines.map((line) => line.unitSalePriceToman * line.quantity);
    const discounts = appliedDiscounts ?? allocateCheckoutDiscount(lines, promotion);
    const redemption = calculateRedemption(
      policy.definition,
      lines.map(({ productId, categoryIds }, index) => ({
        productId,
        categoryIds: [...categoryIds],
        merchandiseToman: merchandise[index],
        directDiscountToman: discounts[index] + (excludedNetAmounts?.[index] ?? 0),
      })),
      couponApplied,
      availableToman,
      cashCap,
    );
    if (!redemption.maximumToman) {
      return {
        allocation: null,
        redemptionBaseToman: redemption.redemptionBaseToman,
        reason: redemption.redemptionBaseToman ? 'POLICY_LIMIT' : 'NO_ELIGIBLE_ITEMS',
      };
    }

    const amountToman = Math.min(
      redemption.maximumToman,
      requestedToman ?? redemption.maximumToman,
    );
    return {
      maximumToman: redemption.maximumToman,
      redemptionBaseToman: redemption.redemptionBaseToman,
      allocation: {
        policyVersion: policy.version,
        bandCode: redemption.bandCode,
        amountToman,
        lineAmounts: allocateCheckoutToman(amountToman, redemption.weights),
      },
      reason: null,
    };
  }

  async reserve(tx: Prisma.TransactionClient, order: WalletOrder, key: string) {
    if (!order.walletAppliedToman) return;
    try {
      await this.ledger.reserve(
        {
          userId: order.userId,
          orderId: order.id,
          amountToman: order.walletAppliedToman,
          idempotencyKey: key,
        },
        tx,
      );
    } catch (error) {
      if (!(error instanceof ConflictException)) throw error;
      throw new DomainException(
        ErrorCode.WALLET_CREDIT_UNAVAILABLE,
        'اعتبار لازم برای این سفارش در دسترس نیست. مبلغ سفارش را دوباره بررسی کنید.',
      );
    }
  }

  // Payment callers hold the order row lock until the attempt and its funding both commit.
  async reacquire(tx: Prisma.TransactionClient, order: WalletOrder) {
    if (!order.walletAppliedToman) return;
    const active = await this.reservation(tx, order, 'RESERVED');
    if (active) return;
    await this.reserve(tx, order, `checkout:retry:${order.id}:${randomUUID()}`);
  }

  async capture(tx: Prisma.TransactionClient, order: WalletOrder) {
    if (!order.walletAppliedToman) return;
    const reserved = await this.reservation(tx, order, 'RESERVED');
    if (!reserved)
      throw new ConflictException('Wallet credit is no longer reserved for this order.');
    await this.ledger.capture(
      {
        userId: order.userId,
        reservationId: reserved.id,
        idempotencyKey: `checkout:capture:${reserved.id}`,
      },
      tx,
    );
  }

  async hasOpenPayment(tx: Prisma.TransactionClient, orderId: string) {
    return Boolean(
      await tx.paymentAttempt.findFirst({
        where: { payment: { orderId }, status: { in: [...openWalletAttemptStatuses] } },
        select: { id: true },
      }),
    );
  }

  async releaseAfterFailure(tx: Prisma.TransactionClient, order: WalletOrder) {
    if (order.walletAppliedToman && !(await this.hasOpenPayment(tx, order.id))) {
      await this.release(tx, order);
    }
  }

  async release(tx: Prisma.TransactionClient, order: WalletOrder) {
    if (!order.walletAppliedToman) return;
    const reserved = await this.reservation(tx, order, 'RESERVED');
    if (!reserved) return;
    await this.ledger.release(
      {
        userId: order.userId,
        reservationId: reserved.id,
        idempotencyKey: `checkout:release:${reserved.id}`,
      },
      tx,
    );
  }

  async reduceOrderCredit(
    tx: Prisma.TransactionClient,
    order: WalletOrder,
    amountToman: number,
    revisionId: string,
    captured: boolean,
    correction: WalletCorrection,
  ) {
    const key = `checkout:item-adjustment:${revisionId}`;
    if (captured) {
      const restored = await this.restore(tx, order, amountToman, key, correction);
      if (restored !== amountToman)
        throw new ConflictException('سهم اعتبار قلم با ماندهٔ اعتبار تسویه‌شده مطابقت ندارد.');
      return;
    }
    await this.ledger.lockAccount(tx, order.userId);
    if (await this.reservation(tx, order, 'RESERVED')) {
      await this.release(tx, order);
      await this.reserve(
        tx,
        { ...order, walletAppliedToman: order.walletAppliedToman - amountToman },
        key,
      );
    }
  }

  async restore(
    tx: Prisma.TransactionClient,
    order: WalletOrder,
    requestedToman: number,
    key: string,
    correction?: WalletCorrection,
  ) {
    if (!order.walletAppliedToman || !requestedToman) return;
    const capture = await tx.walletReservation.findFirst({
      where: { orderId: order.id, userId: order.userId, status: 'CAPTURED' },
      select: { id: true, amountToman: true },
    });
    if (!capture || capture.amountToman < order.walletAppliedToman)
      throw new ConflictException('The original wallet capture could not be found.');

    await this.ledger.lockAccount(tx, order.userId);
    const priorOperation = await tx.walletOperation.findUnique({
      where: { userId_idempotencyKey: { userId: order.userId, idempotencyKey: key } },
      select: { id: true },
    });
    if (priorOperation) return;
    const previous = await tx.walletLedgerEntry.aggregate({
      where: { reservationId: capture.id, fromBucket: 'CAPTURED' },
      _sum: { amountToman: true },
    });
    const amountToman = Math.min(
      requestedToman,
      order.walletAppliedToman,
      capture.amountToman - (previous._sum.amountToman ?? 0),
    );
    if (amountToman <= 0) return;
    await this.ledger.reverseCapture(
      {
        userId: order.userId,
        reservationId: capture.id,
        amountToman,
        idempotencyKey: key,
        ...correction,
      },
      tx,
    );
    return amountToman;
  }

  async adjustPurchaseReward(
    tx: Prisma.TransactionClient,
    order: Pick<WalletOrder, 'id' | 'userId'>,
    key: string,
    fullyRefunded: boolean,
    correction?: WalletCorrection,
  ) {
    const where = { orderId: order.id, userId: order.userId, source: 'PURCHASE' as const };
    if (!(await tx.walletLot.findFirst({ where, select: { id: true } }))) return;
    await this.ledger.lockAccount(tx, order.userId);
    const lot = await tx.walletLot.findFirst({ where });
    if (
      !lot ||
      lot.policyVersion === null ||
      (lot.expiresAt !== null && lot.expiresAt <= new Date())
    )
      return;
    const remaining = fullyRefunded
      ? 0
      : await this.remainingPurchaseReward(tx, order, lot.policyVersion);
    const amountToman = Math.min(
      lot.pendingToman + lot.availableToman,
      lot.grantedToman - lot.revokedToman - remaining,
    );
    if (amountToman <= 0) return;
    await this.ledger.revokeGrant(
      { userId: order.userId, lotId: lot.id, amountToman, idempotencyKey: key, ...correction },
      tx,
    );
  }

  private async remainingPurchaseReward(
    tx: Prisma.TransactionClient,
    order: Pick<WalletOrder, 'id' | 'userId'>,
    version: number,
  ) {
    const recordedOrder = await tx.order.findUniqueOrThrow({
      where: { id: order.id },
      select: purchaseRewardOrderSelect,
    });
    if (!recordedOrder.paidAt) return 0;
    const { definition } = await this.policies.read(version, tx);
    const job = await tx.purchaseRewardJob.findUnique({
      where: { orderId: order.id },
      select: { calculation: true, policyVersion: true },
    });
    if (job?.calculation && job.policyVersion === version) {
      const applied = evaluatePurchaseReward(
        version,
        definition,
        recordedOrder,
        job.calculation as unknown as RecordedPurchaseReward,
      );
      return applied.estimatedRewardToman;
    }

    const previousCompletedPurchases = await tx.order.count({
      where: {
        userId: order.userId,
        channel: 'WEBSITE',
        OR: [
          { paidAt: { lt: recordedOrder.paidAt } },
          { paidAt: recordedOrder.paidAt, id: { lt: order.id } },
        ],
      },
    });
    return evaluatePurchaseReward(version, definition, recordedOrder, {
      basis: resolvePurchaseRewardBasis(recordedOrder),
      previousCompletedPurchases,
      otherOrderIncentivesToman: 0,
      usage: {
        customerRewardsToman: 0,
        periodRewardsToman: 0,
        customerIncentivesToman: 0,
        periodIncentivesToman: 0,
      },
    }).estimatedRewardToman;
  }

  private async reservation(
    tx: Prisma.TransactionClient,
    order: WalletOrder,
    status: 'RESERVED' | 'CAPTURED',
  ) {
    const row = await tx.walletReservation.findFirst({
      where: { orderId: order.id, userId: order.userId, status },
      select: { id: true, amountToman: true },
    });
    if (row && row.amountToman !== order.walletAppliedToman) {
      throw new ConflictException('The wallet reservation and order snapshot do not match.');
    }
    return row;
  }
}
