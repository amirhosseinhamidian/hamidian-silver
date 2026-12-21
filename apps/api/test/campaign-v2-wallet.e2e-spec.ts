import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { formatTehranDate } from '../src/modules/campaigns/campaign-calendar';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { PaymentRefundsService } from '../src/modules/finance/payment-refunds.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrderReturnsService } from '../src/modules/orders/order-returns.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { offerCommitmentUsage } from '../src/modules/promotions/promotion-budget';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { evaluatePolicyBasket } from '../src/modules/reward-policies/policy-simulation-basket';
import { RewardPoliciesService } from '../src/modules/reward-policies/reward-policies.service';
import { PurchaseRewardWorker } from '../src/modules/wallet/purchase-reward.worker';
import { WalletCheckoutService } from '../src/modules/wallet/wallet-checkout.service';
import { WalletLedgerService } from '../src/modules/wallet/wallet-ledger.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reserves and settles only allowed units and corrects rewards and credit on linked returns', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  try {
    const config = new ConfigService({
      OTP_PEPPER: 'local-t13-wallet-fixture',
      CAMPAIGN_V2_CHECKOUT_ENABLED: true,
      PURCHASE_REWARD_WORKER_ENABLED: true,
      MANUAL_SHIPPING_COST_TOMAN: 7_000,
    });
    const ledger = new WalletLedgerService(db);
    const policies = new RewardPoliciesService(db);
    const wallet = new WalletCheckoutService(policies, ledger, config);
    const worker = new PurchaseRewardWorker(db, policies, ledger, wallet, config);
    const promotions = new PromotionsService(db, config);
    const campaigns = new CampaignsService(
      db,
      new PublicMediaUrlService(config),
      undefined,
      config,
    );
    const quotas = new CampaignQuotasService(db, promotions);
    const orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      undefined,
      undefined,
      promotions,
      wallet,
    );
    const payments = new PaymentsService(
      db,
      config,
      {
        providerCode: 'irandargah',
        async initiate({ attemptId }) {
          return { authority: attemptId, paymentUrl: 'https://payments.example.test/stub' };
        },
        async verify({ authority }) {
          return { success: true, referenceId: authority };
        },
      },
      undefined,
      new OrderFinanceService(db),
      undefined,
      undefined,
      wallet,
    );
    const returns = new OrderReturnsService(db, wallet);
    const refunds = new PaymentRefundsService(db, wallet);
    const buyer = await db.user.create({ data: { phone: '+982100004813' } });
    const warehouse = await db.warehouse.create({
      data: { isDefault: true, name: 'انبار آزمون', code: 'T13' },
    });
    const now = new Date();
    const expiresAt = new Date(+now + 86_400_000);
    const eligible = {
      allowCoupon: true,
      allowedCategoryIds: [],
      excludedCategoryIds: [],
      excludedProductIds: [],
    };
    const policy = await db.rewardPolicyVersion.create({
      data: {
        requestId: randomUUID(),
        createdById: buyer.id,
        publishedById: buyer.id,
        publishedAt: now,
        effectiveAt: now,
        definition: {
          enabled: true,
          expiryDays: 30,
          grantEligibility: eligible,
          redemptionEligibility: eligible,
          grantRules: [
            {
              code: 'purchase',
              enabled: true,
              priority: 1,
              minimumToman: 1,
              capToman: 100_000,
              purchaseRank: 'ANY',
              method: 'PERCENT',
              value: 1_000,
            },
          ],
          redemptionBands: [
            {
              code: 'redemption',
              enabled: true,
              priority: 1,
              minimumToman: 1,
              rateBps: 5_000,
            },
          ],
          budget: {
            rewardPerOrderToman: 100_000,
            rewardPerCustomerPeriodToman: 500_000,
            rewardPerPeriodToman: 500_000,
            incentivesPerOrderToman: 500_000,
            incentivesPerCustomerPeriodToman: 500_000,
            incentivesPerPeriodToman: 500_000,
          },
        },
      },
    });
    await db.growthCreditIssuanceControl.update({ where: { id: 1 }, data: { mode: 'LIVE' } });
    const origin = await db.order.create({
      data: {
        orderNumber: 'HS-T13-ORIGIN',
        userId: buyer.id,
        warehouseId: warehouse.id,
        status: 'PAID',
        createdAt: now,
        paidAt: now,
        merchandiseTotalToman: 200_000,
        grandTotalToman: 200_000,
        reservationExpiresAt: expiresAt,
        payment: { create: { status: 'PAID', paidAt: now, amountToman: 200_000 } },
      },
    });
    const grant = await ledger.grant({
      userId: buyer.id,
      orderId: origin.id,
      source: 'PURCHASE',
      sourceKey: origin.id,
      policyVersion: policy.version,
      expiresAt,
      amountToman: 100_000,
      idempotencyKey: randomUUID(),
    });
    await ledger.activate({
      userId: buyer.id,
      lotId: grant.movements[0].lotId,
      idempotencyKey: randomUUID(),
    });
    const product = (slug: string) =>
      db.product.create({
        data: {
          slug,
          name: slug,
          status: 'ACTIVE',
          salePriceToman: 100_000,
          campaignBasePriceToman: 100_000,
          variants: {
            create: {
              sku: slug,
              inventories: { create: { warehouseId: warehouse.id, onHand: 5 } },
            },
          },
        },
        include: { variants: true },
      });
    const restricted = await product('t13-restricted-ring');
    const available = await product('t13-allowed-chain');
    const campaign = async (slug: string, productSlug: string, allowed?: false) => {
      const { id } = await campaigns.create(
        {
          slug,
          name: slug,
          message: 'آزمون',
          goal: 'آزمون باشگاه',
          managementPurpose: 'SALES',
          activityVersion: 2,
          allProducts: false,
          productSlugs: [productSlug],
          categorySlugs: [],
          budgetToman: 30_000,
          startsTehran: formatTehranDate(new Date(+now - 3_600_000)),
          endsTehran: formatTehranDate(expiresAt),
          bannerEnabled: false,
          bannerPriority: 0,
        },
        buyer.id,
      );
      await promotions.save(
        id,
        {
          kind: 'PERCENT',
          value: 2_000,
          minSubtotalToman: 0,
          maxDiscountToman: 30_000,
          maxDiscountBps: 5_000,
          priority: 10,
          bundleProductSlugs: [],
          expectedVersion: 0,
          v2Policy: {
            scopeMode: 'DYNAMIC',
            allowWalletCredit: allowed,
            allowPurchaseReward: allowed,
          },
        },
        buyer.id,
      );
      return id;
    };
    const first = await campaign('t13-restricted', restricted.slug, false);
    const second = await campaign('t13-allowed', available.slug);
    await quotas.save(
      first,
      {
        slug: restricted.slug,
        limit: 1,
        manualSold: 0,
        expectedRevision: 0,
        requestId: randomUUID(),
        reason: 'آزمون ظرفیت',
      },
      buyer.id,
    );
    await db.campaign.updateMany({
      where: { id: { in: [first, second] } },
      data: { status: 'ACTIVE' },
    });
    const activePolicy = (await policies.active()).policy!;
    await expect(
      evaluatePolicyBasket(db, activePolicy, {
        version: policy.version,
        items: [
          { productSlug: restricted.slug, variantSku: restricted.variants[0].sku, quantity: 2 },
        ],
        occurredAt: new Date().toISOString(),
        campaignId: first,
        outcome: 'PAID',
        previousCompletedPurchases: 0,
        shippingToman: 7_000,
        availableCreditToman: 100_000,
        couponApplied: false,
        usage: {
          customerRewardsToman: 0,
          periodRewardsToman: 0,
          customerIncentivesToman: 0,
          periodIncentivesToman: 0,
        },
      }),
    ).resolves.toMatchObject({
      merchandiseDiscountToman: 20_000,
      walletToman: 50_000,
      reward: {
        redemptionBaseToman: 100_000,
        rewardBaseToman: 50_000,
        estimatedRewardToman: 5_000,
      },
    });

    const basket = {
      items: [
        { variantId: restricted.variants[0].id, quantity: 2 },
        { variantId: available.variants[0].id, quantity: 1 },
      ],
      useWalletCredit: true,
      walletRequestedToman: 45_000,
      confirmOrdinaryPrice: true,
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: '09121234567',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
    } satisfies CreateOrderDto;
    const getQuote = () => orders.quotePrice(buyer.id, basket);
    const quote = await getQuote();
    expect(quote).toMatchObject({
      quoteVersion: 2,
      discountTotalToman: 40_000,
      walletRedemptionBaseToman: 180_000,
      walletMaximumToman: 90_000,
      walletAppliedToman: 45_000,
      payableToman: 222_000,
    });
    expect(quote.offerPlan?.offers.some((offer) => 'allowWalletCredit' in offer)).toBe(false);
    await expect(orders.estimateWallet(buyer.id, basket.items)).resolves.toMatchObject({
      walletAppliedToman: 90_000,
    });
    await expect(orders.estimatePurchaseReward(buyer.id, basket.items[0])).resolves.toMatchObject({
      estimatedRewardToman: 0,
    });
    await expect(orders.estimatePurchaseReward(buyer.id, basket.items[1])).resolves.toMatchObject({
      estimatedRewardToman: 8_000,
    });
    const cancelled = await orders.createOrder(buyer.id, {
      ...basket,
      quoteToken: quote.quoteToken,
    });
    await expect(ledger.balance(buyer.id)).resolves.toMatchObject({ reservedToman: 45_000 });
    await orders.cancelOrder(cancelled.id, { reason: 'لغو آزمایشی' }, buyer.id);
    await expect(ledger.balance(buyer.id)).resolves.toMatchObject({
      reservedToman: 0,
      availableToman: 100_000,
    });

    const order = await orders.createOrder(buyer.id, {
      ...basket,
      quoteToken: (await getQuote()).quoteToken,
    });
    const attempt = await payments.initiateOrderPayment(buyer.id, order.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(attempt.attemptId, attempt.authority!);
    await expect(
      payments.verifyCallback(attempt.attemptId, attempt.authority!),
    ).resolves.toMatchObject({ alreadyVerified: true });
    const queued = await db.purchaseRewardJob.findUniqueOrThrow({ where: { orderId: order.id } });
    const sweep = await worker.run(queued.nextAttemptAt);
    const job = await db.purchaseRewardJob.findUnique({ where: { orderId: order.id } });
    expect({ sweep, job }).toMatchObject({
      sweep: { claimed: 1 },
      job: { calculation: { baseToman: 135_000, grantedToman: 13_500 } },
    });
    const reward = () =>
      db.walletLot.findFirstOrThrow({ where: { orderId: order.id, source: 'PURCHASE' } });
    await expect(reward()).resolves.toMatchObject({ grantedToman: 13_500, revokedToman: 0 });
    await expect(offerCommitmentUsage(db, first)).resolves.toMatchObject({
      _sum: { merchandiseDiscountToman: 20_000, referralRewardToman: null },
    });
    await expect(offerCommitmentUsage(db, second)).resolves.toMatchObject({
      _sum: { merchandiseDiscountToman: 20_000 },
    });

    const shipped = await db.order.update({
      where: { id: order.id },
      data: { status: 'SHIPPED' },
      include: { items: true },
    });
    const line = shipped.items.find(({ variantId }) => variantId === restricted.variants[0].id)!;
    expect(line.walletAppliedToman).toBe(25_000);
    const returnOne = () =>
      returns.create(order.id, buyer.id, { items: [{ orderItemId: line.id, quantity: 1 }] });
    const receive = (entry: Awaited<ReturnType<typeof returnOne>>) =>
      returns.receive(entry.id, buyer.id, {
        items: [{ returnItemId: entry.items[0].id, disposition: 'RESTOCK' }],
      });
    const firstReturn = await returnOne();
    await receive(firstReturn);
    await expect(ledger.balance(buyer.id)).resolves.toMatchObject({ availableToman: 55_000 });
    await expect(reward()).resolves.toMatchObject({ revokedToman: 0 });

    const secondReturn = await returnOne();
    const refund = await refunds.create(buyer.id, {
      orderId: order.id,
      orderReturnId: secondReturn.id,
      amountToman: 75_000,
      idempotencyKey: randomUUID(),
    });
    const confirmation = { externalReference: randomUUID() };
    await refunds.confirm(refund.id, buyer.id, confirmation);
    await refunds.confirm(refund.id, buyer.id, confirmation);
    await expect(reward()).resolves.toMatchObject({ revokedToman: 7_500 });
    await receive(secondReturn);
    await receive(secondReturn);
    await expect(reward()).resolves.toMatchObject({ revokedToman: 7_500 });
    await expect(ledger.balance(buyer.id)).resolves.toMatchObject({ availableToman: 80_000 });
    await expect(offerCommitmentUsage(db, first)).resolves.toMatchObject({
      _sum: { merchandiseDiscountToman: 0 },
    });
    await expect(offerCommitmentUsage(db, second)).resolves.toMatchObject({
      _sum: { merchandiseDiscountToman: 20_000 },
    });
  } finally {
    await close();
  }
});
