import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { ROLE_CODES } from '../src/modules/authorization/rbac.constants';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { AdminOrderNotificationOutboxService } from '../src/modules/notifications/admin-order-notification-outbox.service';
import { NotificationOutboxService } from '../src/modules/notifications/notification-outbox.service';
import type { CreateOrderDto } from '../src/modules/orders/dto/create-order.dto';
import { OrderExpirationService } from '../src/modules/orders/order-expiration.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PaymentReconciliationService } from '../src/modules/payments/payment-reconciliation.service';
import { PaymentGatewayInquiryWorker } from '../src/modules/payments/payment-gateway-inquiry.worker';
import type {
  PaymentGateway,
  VerifyGatewayPaymentResult,
} from '../src/modules/payments/payment-gateway.port';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { PromotionsService } from '../src/modules/promotions/promotions.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('retries uncertain payment, serializes inquiry claims and preserves stock and notification invariants', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({
    OTP_PEPPER: 'pfx-test',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 0,
  });
  const verify = jest.fn(
    async ({ authority }: { authority: string }): Promise<VerifyGatewayPaymentResult> => ({
      success: true,
      referenceId: `test-reference-${authority}`,
    }),
  );
  const initiate = jest.fn(async ({ attemptId }: { attemptId: string }) => ({
    authority: attemptId,
    paymentUrl: 'https://payments.example.test/stub',
  }));
  const gateway: PaymentGateway = {
    providerCode: 'irandargah',
    initiate,
    verify,
    readVerification: verify,
  };
  const outbox = new NotificationOutboxService();
  const adminOutbox = new AdminOrderNotificationOutboxService();
  const payments = new PaymentsService(
    db,
    config,
    gateway,
    outbox,
    new OrderFinanceService(db),
    undefined,
    adminOutbox,
  );
  const orders = new OrdersService(
    db,
    undefined,
    config,
    undefined,
    undefined,
    undefined,
    new PromotionsService(db, config),
  );
  const expiration = new OrderExpirationService(db);
  const reconciliations = new PaymentReconciliationService(db);
  const worker = new PaymentGatewayInquiryWorker(db, payments);
  const otherWorker = new PaymentGatewayInquiryWorker(db, payments);

  try {
    const role = await db.role.upsert({
      where: { code: ROLE_CODES.ADMIN },
      create: { code: ROLE_CODES.ADMIN, name: 'PFX admin' },
      update: {},
    });
    const administrator = await db.user.create({
      data: { phone: '+08000000000', roles: { create: { roleId: role.id } } },
    });
    await db.adminMessageRecipient.create({
      data: { userId: administrator.id, telegramChatId: '111111' },
    });
    const warehouse = await db.warehouse.create({
      data: { name: 'PFX stock', code: 'PFX', isDefault: true },
    });

    async function place(number: number, stock = 1) {
      const user = await db.user.create({ data: { phone: `+0800000000${number}` } });
      const product = await db.product.create({
        data: {
          name: 'کالای آزمایشی',
          slug: `pfx-item-${number}`,
          status: 'ACTIVE',
          salePriceToman: 50_000,
          variants: { create: { sku: `pfx-item-${number}` } },
        },
        include: { variants: true },
      });
      const variantId = product.variants[0].id;
      const inventory = await db.inventory.create({
        data: { warehouseId: warehouse.id, variantId, onHand: stock },
      });
      const body: CreateOrderDto = {
        items: [{ variantId, quantity: 1 }],
        shippingAddress: {
          recipientName: 'کاربر آزمایشی',
          phone: '09120000000',
          province: 'تهران',
          city: 'تهران',
          addressLine: 'نشانی ساختگی آزمون',
          postalCode: '1234567890',
        },
      };
      const quote = await orders.quotePrice(user.id, body);
      const order = await orders.createOrder(user.id, { ...body, quoteToken: quote.quoteToken });
      const init = (idempotencyKey = randomUUID()) =>
        payments.initiateOrderPayment(user.id, order.id, { idempotencyKey });
      const attempt = await init();
      return { user, order, inventory, attempt, init };
    }

    async function expectStock(id: string, onHand: number, reserved: number) {
      await expect(db.inventory.findUniqueOrThrow({ where: { id } })).resolves.toMatchObject({
        onHand,
        reserved,
      });
    }

    const ordinary = await place(1);
    verify.mockImplementationOnce(async () => ({
      success: false,
      code: 'IRANDARGAH_UNCONFIRMED',
    }));
    await expect(
      payments.verifyCallback(ordinary.attempt.attemptId, ordinary.attempt.attemptId),
    ).rejects.toMatchObject({ status: 503 });
    await expect(
      db.paymentAttempt.findUniqueOrThrow({ where: { id: ordinary.attempt.attemptId } }),
    ).resolves.toMatchObject({ status: 'REDIRECTED' });

    const enqueue = jest.spyOn(outbox, 'enqueueOrderEvent').mockImplementationOnce(() => {
      throw new Error('test-only write failure');
    });
    const firstInquiry = new Date(Date.now() + 4 * 60_000);
    await Promise.all([worker.processDue(firstInquiry), otherWorker.processDue(firstInquiry)]);
    expect(verify).toHaveBeenCalledTimes(2);
    await expect(
      db.order.findUniqueOrThrow({ where: { id: ordinary.order.id } }),
    ).resolves.toMatchObject({ status: 'PENDING_PAYMENT' });
    await expectStock(ordinary.inventory.id, 1, 1);
    enqueue.mockRestore();

    await worker.processDue(new Date(+firstInquiry + 6 * 60_000));
    await expect(
      db.paymentGatewayInquiry.findMany({
        where: { paymentAttemptId: ordinary.attempt.attemptId },
        orderBy: { sequence: 'asc' },
        select: { outcome: true },
      }),
    ).resolves.toEqual([{ outcome: 'ERROR' }, { outcome: 'CONFIRMED' }]);
    await expectStock(ordinary.inventory.id, 0, 0);
    await expect(
      payments.verifyCallback(ordinary.attempt.attemptId, 'wrong-authority'),
    ).rejects.toMatchObject({ code: 'PAYMENT_CALLBACK_INVALID' });

    const late = await place(2);
    await expect(
      expiration.expireOrder(late.order.id, new Date(Date.now() + 60 * 60_000)),
    ).resolves.toBe(true);
    const completed = await Promise.all([
      payments.verifyCallback(late.attempt.attemptId, late.attempt.attemptId),
      payments.verifyCallback(late.attempt.attemptId, late.attempt.attemptId),
    ]);
    expect(
      completed.map((result) => 'alreadyVerified' in result && result.alreadyVerified).sort(),
    ).toEqual([false, true]);
    await expectStock(late.inventory.id, 0, 0);
    await expect(
      db.inventoryMovement.count({
        where: { referenceId: late.order.id, type: 'SALE' },
      }),
    ).resolves.toBe(1);
    await expect(
      db.adminOrderNotificationDelivery.count({
        where: { orderId: late.order.id, eventKey: 'ORDER_RECEIVED' },
      }),
    ).resolves.toBe(1);

    const unavailable = await place(3);
    await expect(
      expiration.expireOrder(unavailable.order.id, new Date(Date.now() + 60 * 60_000)),
    ).resolves.toBe(true);
    await db.inventory.update({ where: { id: unavailable.inventory.id }, data: { reserved: 1 } });
    await expect(
      payments.verifyCallback(unavailable.attempt.attemptId, unavailable.attempt.attemptId),
    ).resolves.toMatchObject({ reconciliationRequired: true });
    await expectStock(unavailable.inventory.id, 1, 1);
    await expect(
      db.order.findUniqueOrThrow({ where: { id: unavailable.order.id } }),
    ).resolves.toMatchObject({ status: 'EXPIRED' });

    const duplicate = await place(4);
    const extra = await duplicate.init();
    expect(extra.attemptId).not.toBe(duplicate.attempt.attemptId);
    await payments.verifyCallback(duplicate.attempt.attemptId, duplicate.attempt.attemptId);
    await expect(payments.verifyCallback(extra.attemptId, extra.attemptId)).resolves.toMatchObject({
      reconciliationRequired: true,
    });
    await expect(payments.verifyCallback(extra.attemptId, extra.attemptId)).resolves.toMatchObject({
      reconciliationRequired: true,
    });
    await expect(
      db.payment.findUniqueOrThrow({ where: { orderId: duplicate.order.id } }),
    ).resolves.toMatchObject({ status: 'PAID' });
    await expectStock(duplicate.inventory.id, 0, 0);
    await expect(
      db.adminOrderNotificationDelivery.findMany({
        where: { orderId: duplicate.order.id },
        orderBy: { eventKey: 'asc' },
        select: { eventKey: true },
      }),
    ).resolves.toEqual([
      { eventKey: 'ORDER_RECEIVED' },
      { eventKey: `payment-reconciliation:${extra.attemptId}` },
    ]);

    const retried = await place(5);
    verify.mockImplementationOnce(async () => ({
      success: false,
      code: 'IRANDARGAH_CANCELLED',
      definitiveFailure: true,
    }));
    await expect(
      payments.verifyCallback(retried.attempt.attemptId, retried.attempt.attemptId),
    ).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
    const retry = await retried.init();
    await expect(payments.verifyCallback(retry.attemptId, retry.attemptId)).resolves.toMatchObject({
      success: true,
      alreadyVerified: false,
    });
    await expect(
      db.paymentAttempt.findUniqueOrThrow({ where: { id: retried.attempt.attemptId } }),
    ).resolves.toMatchObject({ status: 'FAILED', failureCode: 'IRANDARGAH_CANCELLED' });
    await expectStock(retried.inventory.id, 0, 0);

    const racing = await place(6);
    await Promise.all([
      expiration.expireOrder(racing.order.id, new Date(Date.now() + 60 * 60_000)),
      payments.verifyCallback(racing.attempt.attemptId, racing.attempt.attemptId),
    ]);
    await expect(
      db.order.findUniqueOrThrow({ where: { id: racing.order.id } }),
    ).resolves.toMatchObject({ status: 'PAID' });
    await expect(
      db.inventoryMovement.count({
        where: { referenceId: racing.order.id, type: 'SALE' },
      }),
    ).resolves.toBe(1);
    await expectStock(racing.inventory.id, 0, 0);

    const historical = await place(7, 4);
    await db.paymentAttempt.update({
      where: { id: historical.attempt.attemptId },
      data: { nextGatewayInquiryAt: null },
    });
    await expiration.expireOrder(historical.order.id, new Date(Date.now() + 60 * 60_000));
    await expect(
      payments.verifyCallback(historical.attempt.attemptId, historical.attempt.attemptId),
    ).resolves.toMatchObject({ reconciliationRequired: true });
    const reconciliation = await db.paymentReconciliation.findUniqueOrThrow({
      where: { paymentAttemptId: historical.attempt.attemptId },
      include: { paymentAttempt: true },
    });
    await expect(
      reconciliations.list({ orderId: historical.order.id, status: 'OPEN' }),
    ).resolves.toMatchObject([{ id: reconciliation.id }]);
    await expect(reconciliations.list({ orderId: racing.order.id })).resolves.toEqual([]);
    const target = {
      expectedAttemptId: historical.attempt.attemptId,
      expectedOrderNumber: historical.order.orderNumber,
      expectedAmountToman: historical.order.grandTotalToman,
    };
    const apply = {
      ...target,
      dryRun: false,
      noExternalRefundConfirmed: true,
      resolutionNote: 'Test-only provider evidence and inventory review.',
    };
    await expect(
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, {
        ...apply,
        noExternalRefundConfirmed: false,
      }),
    ).rejects.toMatchObject({ status: 400 });
    verify.mockImplementationOnce(async () => ({
      success: true,
      referenceId: 'different-reference',
    }));
    await expect(
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, {
        ...target,
        dryRun: true,
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, {
        ...target,
        dryRun: true,
      }),
    ).resolves.toMatchObject({
      dryRun: true,
      currentOrderStatus: 'EXPIRED',
      currentPaymentStatus: 'RECONCILIATION_REQUIRED',
      stock: [{ required: 1, available: 4 }],
    });
    await expectStock(historical.inventory.id, 4, 0);
    await expect(
      db.paymentReconciliation.findUniqueOrThrow({ where: { id: reconciliation.id } }),
    ).resolves.toMatchObject({ status: 'OPEN', resolvedAt: null });

    await db.inventory.update({ where: { id: historical.inventory.id }, data: { reserved: 4 } });
    await expect(
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, apply),
    ).rejects.toMatchObject({ status: 409 });
    await expect(
      db.order.findUniqueOrThrow({ where: { id: historical.order.id } }),
    ).resolves.toMatchObject({ status: 'EXPIRED', paidAt: null });
    await expectStock(historical.inventory.id, 4, 4);
    await db.inventory.update({ where: { id: historical.inventory.id }, data: { reserved: 0 } });

    const repeated = await Promise.all([
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, apply),
      payments.recoverReconciledOrder(reconciliation.id, administrator.id, apply),
    ]);
    expect(
      repeated.map((result) => 'alreadyVerified' in result && result.alreadyVerified).sort(),
    ).toEqual([false, true]);
    await expectStock(historical.inventory.id, 3, 0);
    await expect(
      db.order.findUniqueOrThrow({ where: { id: historical.order.id } }),
    ).resolves.toMatchObject({ status: 'PAID', paidAt: reconciliation.paymentAttempt.verifiedAt });
    await expect(
      db.paymentReconciliation.findUniqueOrThrow({ where: { id: reconciliation.id } }),
    ).resolves.toMatchObject({
      status: 'RESOLVED',
      resolution: 'ORDER_RECOVERED',
      resolvedByUserId: administrator.id,
      externalReference: null,
    });
    await expect(
      reconciliations.list({ orderId: historical.order.id, status: 'OPEN' }),
    ).resolves.toEqual([]);
    await expect(reconciliations.list({ orderId: historical.order.id })).resolves.toMatchObject([
      { id: reconciliation.id, status: 'RESOLVED', resolutionNote: apply.resolutionNote },
    ]);
    await expect(
      db.inventoryMovement.count({
        where: { referenceId: historical.order.id, type: 'SALE', actorUserId: administrator.id },
      }),
    ).resolves.toBe(1);
    await expect(
      db.adminOrderNotificationDelivery.count({
        where: { orderId: historical.order.id, eventKey: 'ORDER_RECEIVED' },
      }),
    ).resolves.toBe(1);
    const renewing = await place(8);
    const baseTime = new Date();
    expect(+new Date(renewing.order.reservationExpiresAt) - +baseTime).toBeGreaterThan(24 * 60_000);
    const oldDeadline = new Date(+baseTime + 48_000);
    await db.order.update({
      where: { id: renewing.order.id },
      data: { reservationExpiresAt: oldDeadline },
    });
    initiate.mockRejectedValueOnce(new Error('test gateway creation rejected'));
    await expect(renewing.init()).rejects.toThrow('test gateway creation rejected');
    let order = await db.order.findUniqueOrThrow({ where: { id: renewing.order.id } });
    expect(order.reservationExpiresAt).toEqual(oldDeadline);

    const key = randomUUID();
    const freshAttempt = await renewing.init(key);
    order = await db.order.findUniqueOrThrow({ where: { id: renewing.order.id } });
    const renewedDeadline = order.reservationExpiresAt;
    expect(+renewedDeadline - +baseTime).toBeGreaterThanOrEqual(22 * 60_000);
    await expect(renewing.init(key)).resolves.toEqual(freshAttempt);
    await expect(db.order.findUniqueOrThrow({ where: { id: order.id } })).resolves.toMatchObject({
      reservationExpiresAt: renewedDeadline,
    });
    await expect(expiration.expireOrder(order.id, oldDeadline)).resolves.toBe(false);
    await expectStock(renewing.inventory.id, 1, 1);
    await payments.verifyCallback(freshAttempt.attemptId, freshAttempt.attemptId);
    await expectStock(renewing.inventory.id, 0, 0);

    const capped = await place(9);
    await db.order.update({
      where: { id: capped.order.id },
      data: { createdAt: new Date(Date.now() - 29 * 60_000) },
    });
    const calls = initiate.mock.calls.length;
    await expect(capped.init()).rejects.toMatchObject({ code: 'PAYMENT_FAILED' });
    expect(initiate).toHaveBeenCalledTimes(calls);

    const expiresDuringRequest = await place(10);
    initiate.mockImplementationOnce(async ({ attemptId }) => {
      await expiration.expireOrder(
        expiresDuringRequest.order.id,
        new Date(Date.now() + 60 * 60_000),
      );
      return { authority: attemptId, paymentUrl: 'https://payments.example.test/stub' };
    });
    const lateKey = randomUUID();
    await expect(expiresDuringRequest.init(lateKey)).rejects.toMatchObject({
      code: 'PAYMENT_FAILED',
    });
    await expect(
      db.paymentAttempt.findUniqueOrThrow({ where: { idempotencyKey: lateKey } }),
    ).resolves.toMatchObject({
      authority: expect.any(String),
      status: 'FAILED',
      failureCode: 'ORDER_RESERVATION_UNAVAILABLE',
      nextGatewayInquiryAt: expect.any(Date),
    });
    await expectStock(expiresDuringRequest.inventory.id, 1, 0);
  } finally {
    await close();
  }
});
