import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { Prisma } from '../src/generated/prisma/client';
import type { ReferralRewardRuleDto } from '../src/modules/referrals/dto/referral-reward-policy.dto';
import { ReferralGrantReportService } from '../src/modules/referrals/referral-grant-report.service';
import { ReferralGrantWorker } from '../src/modules/referrals/referral-grant.worker';
import { defaultReferralRiskPolicy } from '../src/modules/referrals/referral-risk-engine';
import { ReferralsService } from '../src/modules/referrals/referrals.service';
import { RewardPoliciesService } from '../src/modules/reward-policies/reward-policies.service';
import { GrowthCreditIssuanceService } from '../src/modules/wallet/growth-credit-issuance.service';
import { WalletLedgerService } from '../src/modules/wallet/wallet-ledger.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';
import { seedReferralPurchase } from './support/referral-purchase';

it.each([false, true])(
  'issues referral credit once and corrects a returned purchase (future buyer credit: %s)',
  async (futureBuyerCredit) => {
    const { db, close } = await createIsolatedTestDatabase();
    const config = new ConfigService({ REFERRALS_ENABLED: true });
    const referrals = new ReferralsService(db, config);
    const ledger = new WalletLedgerService(db);
    const reports = new ReferralGrantReportService(db);
    const worker = new ReferralGrantWorker(db, ledger, new RewardPoliciesService(db), config);
    const issuance = new GrowthCreditIssuanceService(db, config);
    try {
      const [referrer, buyer] = await Promise.all(
        ['+989120114001', '+989120114002'].map((phone) =>
          db.user.create({ data: { phone, phoneVerifiedAt: new Date() } }),
        ),
      );
      const effectiveAt = new Date(Date.now() - 86_400_000);
      const publication = {
        createdById: referrer.id,
        publishedById: referrer.id,
        effectiveAt,
        publishedAt: effectiveAt,
      };
      await db.rewardPolicyVersion.create({
        data: {
          ...publication,
          requestId: randomUUID(),
          definition: {
            enabled: true,
            budget: {
              incentivesPerOrderToman: 50_000,
              incentivesPerPeriodToman: 50_000,
              incentivesPerCustomerPeriodToman: 50_000,
            },
          },
        },
      });
      const inviter: ReferralRewardRuleDto = {
        code: 'inviter',
        enabled: true,
        recipient: 'REFERRER',
        priority: 1,
        purchaseRank: 'FIRST',
        method: 'PERCENT',
        value: 2000,
        minimumToman: 1,
        capToman: futureBuyerCredit ? 2_000 : 10_000,
        expiryDays: 12,
        maxUsesPerRecipient: 2,
        periodBudgetToman: 10000,
        campaignIds: [],
        allowedCategoryIds: [],
        allowCampaign: false,
        allowCoupon: false,
        allowPurchaseReward: false,
      };
      const policy = await db.referralRewardPolicyVersion.create({
        data: {
          ...publication,
          requestId: randomUUID(),
          definition: {
            enabled: true,
            periodBudgetToman: 3_000,
            ...(futureBuyerCredit ? { referredBenefit: 'FUTURE_CREDIT' } : {}),
            rules: [
              inviter,
              ...(futureBuyerCredit
                ? [
                    {
                      ...inviter,
                      code: 'buyer-credit',
                      recipient: 'REFERRED',
                      method: 'FIXED',
                      value: 2_500,
                    },
                  ]
                : []),
            ],
          },
        },
      });
      await seedReferralPurchase(db, referrer.id);
      const { code } = await referrals.issueCode(referrer.id);
      const claim = await referrals.claim(buyer.id, code);
      const key = {
        attributionId_recipient: { attributionId: claim.id, recipient: 'REFERRER' as const },
      };
      if (futureBuyerCredit)
        await expect(referrals.checkout(buyer.id)).resolves.toEqual({ available: false });
      const [{ paidAt }] = await db.$queryRaw<{ paidAt: Date }[]>`
      SELECT clock_timestamp()::timestamptz(3) AS "paidAt"
    `;
      const order = await seedReferralPurchase(db, buyer.id, paidAt);
      if (!futureBuyerCredit)
        await db.$transaction(async (tx) => {
          await tx.order.update({
            where: { id: order.id },
            data: {
              discountTotalToman: 1_000,
              grandTotalToman: 24_000,
              referralDiscountToman: 1_000,
              referralCheckoutAttributionId: claim.id,
              referralCheckoutRuleCode: 'buyer-first',
              referralCheckoutExpiresAt: new Date(Date.now() + 86_400_000),
            },
          });
          await tx.payment.update({
            where: { orderId: order.id },
            data: { status: 'PAID', amountToman: 24_000 },
          });
        });
      await worker.run();
      await expect(db.walletLot.count({ where: { source: 'REFERRAL' } })).resolves.toBe(0);

      await db.referralRiskAssessment.create({
        data: {
          attributionId: claim.id,
          orderId: order.id,
          action: 'HOLD',
          autoAction: 'HOLD',
          score: 0,
          confidence: 'LOW',
          policySnapshot: JSON.parse(
            JSON.stringify(defaultReferralRiskPolicy()),
          ) as Prisma.InputJsonObject,
          assessedAt: new Date(),
          dueAt: new Date(Date.now() + 86_400_000),
          expiresAt: new Date(Date.now() + 86_400_000),
        },
      });
      await worker.run();
      await expect(db.walletLot.count({ where: { source: 'REFERRAL' } })).resolves.toBe(0);
      await expect(referrals.overview(referrer.id, 1)).resolves.toMatchObject({
        outgoing: { items: [{ id: claim.id, rewardStatus: 'IN_REVIEW' }] },
      });
      const pendingReturn = await db.orderReturn.create({ data: { orderId: order.id } });
      await db.referralRiskAssessment.update({
        where: { attributionId: claim.id },
        data: { action: 'ALLOW', dueAt: null, revision: 2 },
      });
      await expect(db.referralGrantJob.findUniqueOrThrow({ where: key })).resolves.toMatchObject({
        nextAttemptAt: expect.any(Date),
      });
      await worker.run();
      await expect(db.referralGrantJob.findUnique({ where: key })).resolves.toMatchObject({
        status: 'PENDING',
        resultCode: 'RETURN_PENDING',
        riskRevision: 2,
      });
      await db.orderReturn.update({
        where: { id: pendingReturn.id },
        data: { status: 'CANCELLED', cancelledAt: new Date() },
      });
      const initial = await issuance.status();
      const paused = await issuance.setMode('PAUSED', initial.version);
      await worker.run();
      await expect(db.walletLot.count({ where: { source: 'REFERRAL' } })).resolves.toBe(0);
      await expect(db.referralGrantJob.findUnique({ where: key })).resolves.toMatchObject({
        status: 'PENDING',
        attempts: 0,
      });
      const live = await issuance.setMode('LIVE', paused.version);
      await Promise.all([worker.run(), worker.run()]);
      const expected = { userId: referrer.id, source: 'REFERRAL' as const, sourceKey: claim.id };
      const lot = await db.walletLot.findFirstOrThrow({ where: expected });
      expect(lot).toMatchObject({
        orderId: order.id,
        referralPolicyVersion: policy.version,
        grantedToman: 2_000,
        availableToman: 2_000,
        pendingToman: 0,
      });
      expect(lot.activatedAt).not.toBeNull();
      expect(lot.expiresAt?.getTime()).toBe(lot.activatedAt!.getTime() + 12 * 86_400_000);
      await expect(db.walletLot.count({ where: expected })).resolves.toBe(1);
      await expect(db.walletOperation.count({ where: { userId: referrer.id } })).resolves.toBe(2);
      const buyerLotScope = {
        userId: buyer.id,
        source: 'REFERRAL' as const,
        sourceKey: `${claim.id}:referred`,
      };
      if (futureBuyerCredit) {
        const buyerCredit = await db.walletLot.findFirstOrThrow({ where: buyerLotScope });
        expect(buyerCredit).toMatchObject({
          orderId: order.id,
          referralPolicyVersion: policy.version,
          grantedToman: 1_000,
          availableToman: 1_000,
          activatedAt: expect.any(Date),
        });
        expect(buyerCredit.expiresAt?.getTime()).toBe(
          buyerCredit.activatedAt!.getTime() + 12 * 86_400_000,
        );
      }
      await expect(db.walletLot.count({ where: buyerLotScope })).resolves.toBe(
        futureBuyerCredit ? 1 : 0,
      );
      const customerReferral = (await referrals.overview(referrer.id, 1)).outgoing.items[0];
      expect(customerReferral).toMatchObject({ id: claim.id, rewardStatus: 'ISSUED' });
      expect(customerReferral).not.toHaveProperty('resultCode');
      expect(customerReferral).not.toHaveProperty('referredUserId');
      await expect(reports.report({ status: 'APPROVED' })).resolves.toMatchObject({
        totals: {
          registered: 1,
          converted: 1,
          approved: 1,
          grantedToman: futureBuyerCredit ? 3_000 : 2_000,
          buyerDiscountToman: futureBuyerCredit ? 0 : 1_000,
        },
        items: [{ id: claim.id, status: 'APPROVED', policyVersion: policy.version }],
      });

      const { warehouseId } = await db.order.findUniqueOrThrow({ where: { id: order.id } });
      const spendOrder = await db.order.create({
        data: {
          warehouseId,
          userId: referrer.id,
          orderNumber: 'referral-reward-spend',
          reservationExpiresAt: new Date(Date.now() + 600_000),
          merchandiseTotalToman: 25_000,
          grandTotalToman: 24_000,
          walletAppliedToman: 1_000,
        },
      });
      const reservation = await ledger.reserve({
        userId: referrer.id,
        orderId: spendOrder.id,
        amountToman: 1_000,
        idempotencyKey: randomUUID(),
      });
      const reservationId = reservation.movements[0].reservationId!;
      await ledger.capture({ userId: referrer.id, reservationId, idempotencyKey: randomUUID() });
      await db.orderItem.updateMany({
        where: { orderId: order.id },
        data: {
          returnedQuantity: 1,
          returnAllocatedQuantity: 1,
        },
      });
      await expect(ledger.balance(referrer.id)).resolves.toMatchObject({ availableToman: 0 });
      await issuance.setMode('PAUSED', live.version);
      await worker.run();
      await expect(db.walletLot.findUnique({ where: { id: lot.id } })).resolves.toMatchObject({
        revokedToman: 1_000,
        availableToman: 0,
        capturedToman: 1_000,
      });
      if (futureBuyerCredit) {
        await expect(
          db.walletLot.findFirstOrThrow({ where: buyerLotScope }),
        ).resolves.toMatchObject({
          revokedToman: 1_000,
          availableToman: 0,
        });
      }
      const correction = await db.referralGrantJob.findUniqueOrThrow({ where: key });
      expect(correction).toMatchObject({
        status: 'REJECTED',
        recoveryDueToman: 1_000,
        nextAttemptAt: expect.any(Date),
      });
      await expect(referrals.overview(referrer.id, 1)).resolves.toMatchObject({
        outgoing: { items: [{ id: claim.id, rewardStatus: 'INELIGIBLE' }] },
      });
      await ledger.reverseCapture({
        userId: referrer.id,
        reservationId,
        amountToman: 1_000,
        idempotencyKey: randomUUID(),
      });
      await expect(ledger.balance(referrer.id)).resolves.toMatchObject({ availableToman: 0 });
      await worker.run(correction.nextAttemptAt!);
      await expect(db.walletLot.findUnique({ where: { id: lot.id } })).resolves.toMatchObject({
        revokedToman: 2_000,
        availableToman: 0,
        capturedToman: 0,
      });
      await expect(reports.report({ status: 'REJECTED' })).resolves.toMatchObject({
        totals: {
          converted: 0,
          rejected: 1,
          revokedToman: futureBuyerCredit ? 3_000 : 2_000,
          recoveryDueToman: 0,
        },
      });
    } finally {
      await close();
    }
  },
  120_000,
);
