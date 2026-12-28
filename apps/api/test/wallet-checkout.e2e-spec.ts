import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { CampaignLandingsService } from '../src/modules/campaigns/campaign-landings.service';
import { CampaignQuotasService } from '../src/modules/campaigns/campaign-quotas.service';
import { CampaignsService } from '../src/modules/campaigns/campaigns.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { PaymentRefundsService } from '../src/modules/finance/payment-refunds.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrderExpirationService } from '../src/modules/orders/order-expiration.service';
import { OrderReturnsService } from '../src/modules/orders/order-returns.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import type { PaymentGateway } from '../src/modules/payments/payment-gateway.port';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { RewardPoliciesService } from '../src/modules/reward-policies/reward-policies.service';
import { WalletCheckoutService } from '../src/modules/wallet/wallet-checkout.service';
import { WalletLedgerService } from '../src/modules/wallet/wallet-ledger.service';
import { createFestivalDraft, publishFestival } from './support/festival-purchase';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reserves once, restores credit on returns and reconciles a late payment without capturing released reservations', async () => {
  const config = new ConfigService({
    OTP_PEPPER: 'wallet-checkout-test',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 0,
    PURCHASE_REWARD_WORKER_ENABLED: true,
  });
  const { db, close } = await createIsolatedTestDatabase();
  const ledger = new WalletLedgerService(db);
  const wallet = new WalletCheckoutService(new RewardPoliciesService(db), ledger, config);
  const promotions = new PromotionsService(db, config);
  const quotas = new CampaignQuotasService(db, promotions);
  const media = new PublicMediaUrlService(config);
  const catalog = new CatalogService(db, media, undefined, promotions);
  const landings = new CampaignLandingsService(db, catalog, media, undefined, config);
  const campaigns = new CampaignsService(db, media, landings, config);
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
  const finance = new OrderFinanceService(db);
  let failureCode: string | null = 'INVALID_RESPONSE';
  const gateway: PaymentGateway = {
    providerCode: 'zarinpal',
    async initiate({ attemptId }) {
      return { authority: attemptId, paymentUrl: 'https://payments.example.test/pay' };
    },
    async verify({ authority }) {
      return failureCode
        ? {
            success: false,
            code: failureCode,
            ...(failureCode === '-51' ? { definitiveFailure: true as const } : {}),
          }
        : { success: true, referenceId: authority };
    },
  };
  const payments = new PaymentsService(
    db,
    config,
    gateway,
    undefined,
    finance,
    undefined,
    undefined,
    wallet,
  );
  const returns = new OrderReturnsService(db, wallet);
  const refunds = new PaymentRefundsService(db, wallet);
  const expiration = new OrderExpirationService(db, wallet);
  const key = randomUUID();
  const phoneSuffix = BigInt(`0x${key.replaceAll('-', '').slice(0, 12)}`).toString();
  const now = new Date();
  const expiry = new Date(+now + 24 * 60 * 60 * 1000);

  try {
    const user = await db.user.create({ data: { phone: `+0${phoneSuffix}` } });
    const warehouse = await db.warehouse.create({
      data: { name: 'Wallet checkout test', code: key, isDefault: true },
    });
    const product = await db.product.create({
      data: {
        name: 'کالای آزمایشی',
        slug: `wallet-${key}`,
        status: 'ACTIVE',
        salePriceToman: 20_000,
        variants: { create: { sku: key } },
      },
      include: { variants: true },
    });
    const variantId = product.variants[0].id;
    await db.inventory.create({ data: { warehouseId: warehouse.id, variantId, onHand: 8 } });
    const campaign = await createFestivalDraft(campaigns, {
      slug: product.slug,
      productSlug: product.slug,
      ownerId: user.id,
      budgetToman: 100_000,
      startsAt: new Date(+now - 60_000),
      endsAt: expiry,
    });
    await promotions.save(
      campaign.id,
      {
        kind: 'PERCENT',
        value: 500,
        minSubtotalToman: 0,
        maxDiscountToman: 10_000,
        maxDiscountBps: 2_000,
        priority: 10,
        bundleProductSlugs: [],
        expectedVersion: 0,
      },
      user.id,
    );
    await quotas.save(
      campaign.id,
      { slug: product.slug, limit: 6, manualSold: 0, expectedRevision: 0 },
      user.id,
    );
    const published = await publishFestival(campaigns, landings, campaign, product.slug);
    expect(published.status).toBe('ACTIVE');
    const eligibility = {
      allowCoupon: false,
      allowedCategoryIds: [],
      excludedCategoryIds: [],
      excludedProductIds: [],
    };
    const version = await db.rewardPolicyVersion.create({
      data: {
        requestId: randomUUID(),
        createdById: user.id,
        publishedById: user.id,
        effectiveAt: now,
        publishedAt: now,
        definition: {
          enabled: true,
          expiryDays: 30,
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
          grantEligibility: eligibility,
          redemptionEligibility: eligibility,
          redemptionBands: [
            {
              code: 'wallet',
              enabled: true,
              priority: 1,
              minimumToman: 1,
              rateBps: 10_000,
              capToman: 100_000,
            },
          ],
          budget: {
            rewardPerOrderToman: 100_000,
            rewardPerCustomerPeriodToman: 100_000,
            rewardPerPeriodToman: 100_000,
            incentivesPerOrderToman: 100_000,
            incentivesPerCustomerPeriodToman: 100_000,
            incentivesPerPeriodToman: 100_000,
          },
        },
      },
    });
    const origin = await db.order.create({
      data: {
        orderNumber: `wallet-${key.slice(0, 18)}`,
        userId: user.id,
        warehouseId: warehouse.id,
        status: 'PAID',
        createdAt: now,
        paidAt: now,
        merchandiseTotalToman: 100_000,
        grandTotalToman: 100_000,
        reservationExpiresAt: expiry,
        payment: { create: { status: 'PAID', paidAt: now, amountToman: 100_000 } },
      },
    });
    const grant = await ledger.grant({
      userId: user.id,
      orderId: origin.id,
      source: 'PURCHASE',
      sourceKey: origin.id,
      policyVersion: version.version,
      expiresAt: expiry,
      amountToman: 50_000,
      idempotencyKey: randomUUID(),
    });
    await ledger.activate({
      userId: user.id,
      lotId: grant.movements[0].lotId,
      idempotencyKey: randomUUID(),
    });

    const body: CreateOrderDto = {
      useWalletCredit: true,
      items: [{ variantId, quantity: 2 }],
      shippingAddress: {
        recipientName: 'کاربر آزمایش',
        phone: '09121234567',
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
    };
    await db.growthCreditIssuanceControl.update({ where: { id: 1 }, data: { mode: 'LIVE' } });
    await expect(
      orders.estimateCheckoutPurchaseReward(user.id, { ...body, useWalletCredit: false }),
    ).resolves.toEqual({ estimatedRewardToman: 3_800 });
    expect(await db.order.count({ where: { userId: user.id } })).toBe(1);
    const freshQuote = () => orders.quotePrice(user.id, body);
    const create = (quoteToken: string) => orders.createOrder(user.id, { ...body, quoteToken });
    const [firstQuote, secondQuote] = await Promise.all([freshQuote(), freshQuote()]);
    expect(firstQuote).toMatchObject({
      payableToman: 10_000,
      discountTotalToman: 2_000,
      walletAppliedToman: 28_000,
      walletMaximumToman: 28_000,
      walletRedemptionBaseToman: 38_000,
      walletUnavailableReason: null,
    });
    const partial = await orders.quotePrice(user.id, { ...body, walletRequestedToman: 9_000 });
    expect(partial).toMatchObject({
      walletAppliedToman: 9_000,
      walletMaximumToman: 28_000,
      payableToman: 29_000,
    });
    await expect(create(partial.quoteToken)).rejects.toMatchObject({
      code: 'ORDER_PRICE_QUOTE_CHANGED',
    });
    await expect(orders.estimateWallet(user.id, body.items)).resolves.toMatchObject({
      walletAppliedToman: expect.any(Number),
      walletUnavailableReason: null,
    });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 50_000,
      reservedToman: 0,
    });
    const submissions = await Promise.allSettled([
      create(firstQuote.quoteToken),
      create(secondQuote.quoteToken),
    ]);
    expect(submissions.map(({ status }) => status).sort()).toEqual(['fulfilled', 'rejected']);
    const accepted = submissions[0].status === 'fulfilled' ? submissions[0] : submissions[1];
    if (accepted.status !== 'fulfilled') throw new Error('Expected a successful order');
    const order = accepted.value;
    expect(order).toMatchObject({ grandTotalToman: 10_000, walletAppliedToman: 28_000 });
    await expect(
      db.orderPriceQuote.findUniqueOrThrow({ where: { orderId: order.id } }),
    ).resolves.toMatchObject({
      campaignId: campaign.id,
      merchandiseDiscountToman: 2_000,
      snapshot: {
        payableToman: 10_000,
        walletAppliedToman: 28_000,
        walletPolicyVersion: version.version,
        items: [{ unitSalePriceToman: 20_000, walletAppliedToman: 28_000 }],
      },
    });
    await expect(
      create(
        submissions[0].status === 'fulfilled' ? firstQuote.quoteToken : secondQuote.quoteToken,
      ),
    ).resolves.toMatchObject({ id: order.id });
    await expect(db.inventory.findFirst({ where: { variantId } })).resolves.toMatchObject({
      reserved: 2,
    });
    await expect(quotas.get(campaign.id, product.slug)).resolves.toMatchObject({
      reserved: 2,
      siteSold: 0,
    });
    config.set('CAMPAIGN_PROMOTIONS_ENABLED', false);
    config.set('WALLET_CHECKOUT_ENABLED', false);
    await expect(promotions.catalogPromotions(db)).resolves.toEqual([]);
    await expect(campaigns.publicActivity()).resolves.toEqual({ activeIds: [] });
    await expect(landings.publicLanding(product.slug, 1)).resolves.toMatchObject({
      slug: product.slug,
      seoMode: 'TEMPORARY',
      active: true,
    });
    await expect(freshQuote()).resolves.toMatchObject({
      payableToman: 40_000,
      discountTotalToman: 0,
      walletAppliedToman: 0,
      walletUnavailableReason: 'POLICY_DISABLED',
    });

    const initiate = (id: string) =>
      payments.initiateOrderPayment(user.id, id, { idempotencyKey: randomUUID() });
    const attempt = await initiate(order.id);
    await expect(
      payments.verifyCallback(attempt.attemptId, attempt.authority!),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
    await expect(expiration.expireOrder(order.id, new Date(+now + 60 * 60 * 1000))).resolves.toBe(
      false,
    );
    await expect(orders.cancelMyOrder(user.id, order.id, {})).rejects.toMatchObject({
      code: 'ORDER_CANNOT_CANCEL',
    });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 22_000,
      reservedToman: 28_000,
    });
    failureCode = '-51';
    await expect(
      payments.verifyCallback(attempt.attemptId, attempt.authority!),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 50_000,
      reservedToman: 0,
    });

    const receipt = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const cardNumber = phoneSuffix.padStart(16, '0');
    await db.cardToCardAccount.create({
      data: {
        cardNumber,
        ibanNumber: cardNumber.padStart(24, '0'),
        holderName: 'Wallet checkout test',
        bankName: 'Test',
        isActive: true,
      },
    });
    const uploadReceipt = () =>
      payments.submitCardToCardReceipt(user.id, order.id, randomUUID(), {
        buffer: receipt,
        mimetype: 'image/png',
        originalname: 'receipt.png',
        size: receipt.length,
      });
    const rejected = await uploadReceipt();
    await payments.rejectCardToCardReceipt(
      rejected.attemptId,
      user.id,
      'Receipt rejected for test',
    );
    await expect(
      payments.rejectCardToCardReceipt(rejected.attemptId, user.id, 'Receipt rejected for test'),
    ).resolves.toMatchObject({ alreadyRejected: true });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 50_000,
      reservedToman: 0,
    });
    const approved = await uploadReceipt();
    await expect(expiration.expireOrder(order.id, new Date(+now + 60 * 60 * 1000))).resolves.toBe(
      false,
    );
    await expect(ledger.balance(user.id)).resolves.toMatchObject({ reservedToman: 28_000 });
    await payments.confirmCardToCardReceipt(approved.attemptId, user.id);
    await expect(
      payments.confirmCardToCardReceipt(approved.attemptId, user.id),
    ).resolves.toMatchObject({ success: true });
    await expect(
      db.orderFinanceSnapshot.findUnique({ where: { orderId: order.id } }),
    ).resolves.toMatchObject({
      netSalesToman: 38_000,
      walletAppliedToman: 28_000,
      customerTotalToman: 10_000,
    });
    await ledger.grant({
      userId: user.id,
      orderId: order.id,
      source: 'PURCHASE',
      sourceKey: order.id,
      policyVersion: version.version,
      expiresAt: expiry,
      amountToman: 1_000,
      idempotencyKey: randomUUID(),
    });

    const shipped = await db.order.update({
      where: { id: order.id },
      data: { status: 'SHIPPED' },
      include: { items: true },
    });
    for (const balance of [36_000, 50_000]) {
      const returned = await returns.create(order.id, user.id, {
        reason: 'Wallet return test',
        items: [{ orderItemId: shipped.items[0].id, quantity: 1 }],
      });
      const received = {
        items: [{ returnItemId: returned.items[0].id, disposition: 'RESTOCK' as const }],
      };
      await returns.receive(returned.id, user.id, received);
      await returns.receive(returned.id, user.id, received);
      const operations = await db.walletOperation.findMany({
        where: { userId: user.id, idempotencyKey: `checkout:return:${returned.id}` },
        include: { entries: { include: { lot: true } } },
      });
      expect(operations).toHaveLength(1);
      expect(operations[0]).toMatchObject({
        kind: 'REVERSE_CAPTURE',
        actorUserId: user.id,
        reason: 'بازگشت سهم اعتبار پس از دریافت مرجوعی',
        entries: [
          expect.objectContaining({
            amountToman: 14_000,
            lot: expect.objectContaining({ expiresAt: expiry }),
          }),
        ],
      });
      await expect(ledger.balance(user.id)).resolves.toMatchObject({
        availableToman: balance,
        reservedToman: 0,
        pendingToman: balance === 36_000 ? 500 : 0,
      });
    }
    await expect(quotas.get(campaign.id, product.slug)).resolves.toMatchObject({
      reserved: 0,
      siteSold: 2,
    });

    config.set('CAMPAIGN_PROMOTIONS_ENABLED', true);
    config.set('WALLET_CHECKOUT_ENABLED', true);
    const anotherOrder = await create((await freshQuote()).quoteToken);
    const online = await initiate(anotherOrder.id);
    failureCode = null;
    await payments.verifyCallback(online.attemptId, online.authority!);
    await expect(
      payments.verifyCallback(online.attemptId, online.authority!),
    ).resolves.toMatchObject({ alreadyVerified: true });
    const refund = await refunds.create(user.id, {
      orderId: anotherOrder.id,
      amountToman: 10_000,
      idempotencyKey: randomUUID(),
    });
    const confirmation = { externalReference: randomUUID() };
    await refunds.confirm(refund.id, user.id, confirmation);
    await refunds.confirm(refund.id, user.id, confirmation);
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 50_000,
      reservedToman: 0,
    });

    const lateOrder = await create((await freshQuote()).quoteToken);
    const lateAttempt = await initiate(lateOrder.id);
    failureCode = '-51';
    await expect(
      payments.verifyCallback(lateAttempt.attemptId, lateAttempt.authority!),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
    const expiresAt = (
      await db.order.findUniqueOrThrow({
        where: { id: lateOrder.id },
        select: { reservationExpiresAt: true },
      })
    ).reservationExpiresAt;
    await expect(expiration.expireOrder(lateOrder.id, expiresAt)).resolves.toBe(true);
    const quotaAfterRelease = await quotas.get(campaign.id, product.slug);
    const balanceAfterRelease = await ledger.balance(user.id);
    const inventoryAfterRelease = await db.inventory.findFirstOrThrow({ where: { variantId } });
    expect(balanceAfterRelease).toMatchObject({ availableToman: 50_000, reservedToman: 0 });
    expect(quotaAfterRelease).toMatchObject({ reserved: 0 });
    expect(inventoryAfterRelease.reserved).toBe(0);

    failureCode = null;
    const lateResults = await Promise.all(
      [0, 1].map(() => payments.verifyCallback(lateAttempt.attemptId, lateAttempt.authority!)),
    );
    for (const result of lateResults)
      expect(result).toMatchObject({
        success: true,
        orderId: lateOrder.id,
        reconciliationRequired: true,
      });
    await expect(
      db.paymentReconciliation.findMany({ where: { paymentAttemptId: lateAttempt.attemptId } }),
    ).resolves.toMatchObject([{ status: 'OPEN', detectedOrderStatus: 'EXPIRED' }]);
    await expect(db.order.findUnique({ where: { id: lateOrder.id } })).resolves.toMatchObject({
      status: 'EXPIRED',
      paidAt: null,
    });
    await expect(
      db.payment.findUnique({ where: { orderId: lateOrder.id } }),
    ).resolves.toMatchObject({
      status: 'RECONCILIATION_REQUIRED',
    });
    await expect(ledger.balance(user.id)).resolves.toEqual(balanceAfterRelease);
    await expect(quotas.get(campaign.id, product.slug)).resolves.toEqual(quotaAfterRelease);
    await expect(db.inventory.findFirst({ where: { variantId } })).resolves.toEqual(
      inventoryAfterRelease,
    );
    await expect(
      db.orderFinanceSnapshot.findUnique({ where: { orderId: lateOrder.id } }),
    ).resolves.toBeNull();

    const cancelledOrder = await create((await freshQuote()).quoteToken);
    const checkout = await initiate(cancelledOrder.id);
    await payments.verifyCallback(checkout.attemptId, checkout.authority!);
    const beforeCancellation = await db.inventory.findFirstOrThrow({ where: { variantId } });
    const reason = { reason: 'لغو پیش از ارسال' };
    await orders.cancelOrder(cancelledOrder.id, reason, user.id);
    await orders.cancelOrder(cancelledOrder.id, reason, user.id);
    const queued = await db.paymentRefund.findFirstOrThrow({
      where: { payment: { orderId: cancelledOrder.id } },
    });
    expect(queued).toMatchObject({ amountToman: 10_000, status: 'PENDING' });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({
      availableToman: 50_000,
      reservedToman: 0,
    });
    await expect(db.inventory.findFirst({ where: { variantId } })).resolves.toMatchObject({
      onHand: beforeCancellation.onHand + 2,
      reserved: beforeCancellation.reserved,
    });
    await refunds.confirm(queued.id, user.id, { externalReference: randomUUID() });
    await expect(ledger.balance(user.id)).resolves.toMatchObject({ availableToman: 50_000 });

    config.set('CAMPAIGN_PROMOTIONS_ENABLED', false);
    const secondVariant = await db.productVariant.create({
      data: { productId: product.id, sku: `${key}-ordinary` },
    });
    await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: secondVariant.id, onHand: 5 },
    });
    const editable = {
      ...body,
      walletRequestedToman: 20_000,
      items: [
        { variantId, quantity: 1 },
        { variantId: secondVariant.id, quantity: 1 },
      ],
    };
    for (const captured of [false, true]) {
      const offer = await orders.quotePrice(user.id, editable);
      const edited = await orders.createOrder(user.id, {
        ...editable,
        quoteToken: offer.quoteToken,
      });
      if (captured) {
        const attempt = await initiate(edited.id);
        await payments.verifyCallback(attempt.attemptId, attempt.authority!);
      }
      const removed = await db.orderItem.findFirstOrThrow({
        where: { orderId: edited.id, variantId },
      });
      const dto = { requestId: randomUUID(), reason: 'حذف سهم قلم از سفارش' };
      await orders.removeOrderItem(edited.id, removed.id, user.id, dto);
      await orders.removeOrderItem(edited.id, removed.id, user.id, dto);
      expect(await db.order.findUniqueOrThrow({ where: { id: edited.id } })).toMatchObject({
        walletAppliedToman: 10_000,
        grandTotalToman: 10_000,
      });
      expect(
        await db.orderItem.findFirstOrThrow({
          where: { orderId: edited.id, removedAt: null },
        }),
      ).toMatchObject({ variantId: secondVariant.id, walletAppliedToman: 10_000 });
      expect(await ledger.balance(user.id)).toMatchObject({
        availableToman: 40_000,
        reservedToman: captured ? 0 : 10_000,
      });
      if (captured) {
        expect(
          await db.paymentRefund.findUniqueOrThrow({
            where: { idempotencyKey: `removal:${dto.requestId}` },
          }),
        ).toMatchObject({ amountToman: 10_000, status: 'PENDING' });
      }
      await orders.cancelOrder(edited.id, reason, user.id);
      expect(await ledger.balance(user.id)).toMatchObject({
        availableToman: 50_000,
        reservedToman: 0,
      });
    }
  } finally {
    await close();
  }
}, 240_000);
