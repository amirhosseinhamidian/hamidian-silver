import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { PrismaService } from '../src/infrastructure/database/prisma.service';
import { AuthService } from '../src/modules/auth/auth.service';
import { normalizeIranianMobile } from '../src/modules/auth/phone-normalizer';
import type { OtpService } from '../src/modules/auth/otp.service';
import type {
  AuthenticatedPrincipal,
  RequestWithAuth,
} from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { FinanceAccountsService } from '../src/modules/finance/finance-accounts.service';
import { FinanceOpeningService } from '../src/modules/finance/finance-opening.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { growthRevenueEvents } from '../src/modules/growth-attribution/growth-revenue-events';
import { NotificationOutboxService } from '../src/modules/notifications/notification-outbox.service';
import { NotificationOutboxWorker } from '../src/modules/notifications/notification-outbox.worker';
import { OrdersController } from '../src/modules/orders/orders.controller';
import { OrdersService } from '../src/modules/orders/orders.service';
import type { CreateSocialOrderDto } from '../src/modules/orders/dto/social-order.dto';
import { CardToCardAccountsService } from '../src/modules/payments/card-to-card-accounts.service';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { PaymentsController } from '../src/modules/payments/payments.controller';
import { PaymentsService } from '../src/modules/payments/payments.service';
import {
  findPriorReferralPurchase,
  findQualifyingReferralPurchase,
} from '../src/modules/referrals/referral-eligibility';
import { ShippingCarriersService } from '../src/modules/shipping/shipping-carriers.service';
import { rewardablePurchasesAt } from '../src/modules/wallet/purchase-reward-calculation';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

describe('shared social and site orders', () => {
  let db: PrismaService;
  let close: (() => Promise<void>) | undefined;
  let app: INestApplication<App> | undefined;
  let actorId: string;
  let outsiderId: string;
  let supplierId: string;
  let carrierId: string;
  let variantId: string;
  let inventoryId: string;
  let bankId: string;
  let auth: AuthService;
  let orders: OrdersService;
  let payments: PaymentsService;
  const mobile = '+989122001400';
  const config = new ConfigService({
    AUTH_SESSION_TTL_DAYS: 1,
    OTP_PEPPER: 'local-social-order-test',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 0,
    KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE: 'verified-sample',
    KAVENEGAR_ORDER_PROCESSING_TEMPLATE: 'process-sample',
  });
  const base = '/api/v1';
  const api = () => request(app!.getHttpServer());
  const outbox = new NotificationOutboxService();

  beforeAll(async () => {
    ({ db, close } = await createIsolatedTestDatabase());
    ({ id: actorId } = await db.user.create({ data: { phone: '+989122001401' } }));
    ({ id: outsiderId } = await db.user.create({
      data: { phone: '+989122001402', phoneVerifiedAt: new Date() },
    }));
    const role = await db.role.upsert({
      where: { code: 'USER' },
      create: { code: 'USER', name: 'Customer fixture' },
      update: {},
    });
    expect(role.isActive).toBe(true);
    ({ id: supplierId } = await db.supplier.create({
      data: { code: 'SOF-014', name: 'تأمین‌کنندهٔ آزمایشی' },
    }));
    ({ id: carrierId } = await db.shippingCarrier.create({
      data: { name: 'ارسال آزمایشی', pricingMode: 'FIXED', baseCostToman: 10_000 },
    }));
    const warehouse = await db.warehouse.create({
      data: { code: 'SOF014', name: 'Test warehouse', isDefault: true },
    });
    const product = await db.product.create({
      data: {
        slug: 'sof014-site-variant',
        name: 'قلم کاتالوگی آزمایشی',
        salePriceToman: 50_000,
        status: 'ACTIVE',
        variants: { create: { sku: 'SOF014-A', weightGrams: '4.125' } },
      },
      include: { variants: true },
    });
    variantId = product.variants[0].id;
    ({ id: inventoryId } = await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId, onHand: 10 },
    }));
    const accounts = new FinanceAccountsService(db);
    const journal = new FinanceJournalService();
    ({ id: bankId } = await accounts.create(
      {
        kind: 'BANK',
        bankName: 'بانک آزمایشی',
        holderName: 'مسئول صندوق',
        accountNumber: '100014',
      },
      actorId,
    ));
    auth = new AuthService(
      db,
      {
        verifyCode: async (phone: string) => ({ phone: normalizeIranianMobile(phone) }),
      } as OtpService,
      config,
    );
    orders = new OrdersService(
      db,
      undefined,
      config,
      undefined,
      new ShippingCarriersService(db),
      outbox,
    );
    payments = new PaymentsService(
      db,
      config,
      {
        providerCode: 'irandargah',
        initiate: async ({ attemptId }) => ({
          authority: attemptId,
          paymentUrl: 'https://payments.example.test/stub',
        }),
        verify: async ({ authority }) => ({ success: true, referenceId: `site-test-${authority}` }),
      },
      outbox,
      new OrderFinanceService(db),
      undefined,
      undefined,
      undefined,
      new PaymentAccountingService(db, accounts, journal),
    );

    const module = await Test.createTestingModule({
      controllers: [OrdersController, PaymentsController],
      providers: [
        { provide: OrdersService, useValue: orders },
        { provide: PaymentsService, useValue: payments },
        { provide: CardToCardAccountsService, useValue: new CardToCardAccountsService(db) },
      ],
    }).compile();
    app = module.createNestApplication();
    app.use((req: Request, _res: Response, next: NextFunction) => {
      const fixture = req.get('x-test-actor');
      const token = req.get('authorization')?.replace(/^Bearer /, '');
      const authenticate = async (): Promise<AuthenticatedPrincipal | undefined> => {
        if (token) return auth.authenticateAccessToken(token);
        if (!fixture) return undefined;
        const permissions: AuthenticatedPrincipal['permissionCodes'] =
          fixture === 'operator'
            ? ['orders.read', 'orders.social.write']
            : fixture === 'approver'
              ? ['orders.status.write']
              : fixture === 'reader'
                ? ['orders.read']
                : [];
        return {
          userId:
            fixture === 'outsider'
              ? outsiderId
              : fixture === 'operator' || fixture === 'reader' || fixture === 'approver'
                ? actorId
                : fixture,
          sessionId: randomUUID(),
          roleCodes: ['ADMIN'],
          phone: '+989122001401',
          permissionCodes: [...permissions],
        };
      };
      void authenticate().then((principal) => {
        (req as RequestWithAuth).auth = principal;
        next();
      }, next);
    });
    configureApiRouting(app);
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalGuards(new PermissionsGuard(app.get(Reflector)));
    await app.init();
    const opening = new FinanceOpeningService(db, accounts, journal);
    const preview = await opening.preview(
      { startDay: '2025-01-01', accounts: [], positions: [] },
      actorId,
    );
    await opening.confirm(preview.token, actorId);
  });

  afterAll(async () => {
    await app?.close();
    await close?.();
  });

  const address = {
    recipientName: 'گیرنده آزمایشی',
    phone: '09122001400',
    province: 'تهران',
    city: 'تهران',
    addressLine: 'خیابان ساختگی، پلاک ۱۴',
    postalCode: '1234567890',
  };
  function payload(
    channel: CreateSocialOrderDto['channel'],
    values: Partial<CreateSocialOrderDto> = {},
  ): CreateSocialOrderDto {
    return {
      requestId: randomUUID(),
      channel,
      customer: { firstName: 'نام آزمایشی', lastName: 'خریدار', phone: mobile },
      shippingAddress: address,
      shippingCarrierId: carrierId,
      items: [
        {
          source: 'MANUAL',
          name: 'دستبند سفارشی',
          supplierId,
          unitSalePriceToman: 70_000,
          unitWeightGrams: '2.125',
          quantity: 1,
        },
      ],
      ...values,
    };
  }
  const register = (data: object, actor = 'operator') =>
    api()
      .post(base + '/orders/social')
      .set('x-test-actor', actor)
      .send(data);

  it('creates one order per request and one canonical profile across all channels', async () => {
    await register(payload('INSTAGRAM'), 'reader').expect(403);
    await register({ ...payload('INSTAGRAM'), channel: 'WEBSITE' }).expect(400);
    await register({ ...payload('INSTAGRAM'), items: [{}] }).expect(400);
    await register({ ...payload('INSTAGRAM'), customer: [] }).expect(400);
    await register({ ...payload('INSTAGRAM'), walletAppliedToman: 100 }).expect(400);
    await register({ ...payload('INSTAGRAM'), customerSmsEnabled: 'false' }).expect(400);

    const data = payload('INSTAGRAM');
    const [one, repeat, telegram, whatsapp, bale] = await Promise.all([
      register(data),
      register({ ...data, customer: { ...data.customer, phone: '۰۹۱۲۲۰۰۱۴۰۰' } }),
      register(payload('TELEGRAM', { customer: { ...data.customer, phone: '۰۰۹۸۹۱۲۲۰۰۱۴۰۰' } })),
      register(payload('WHATSAPP')),
      register(payload('BALE')),
    ]);
    expect([one, repeat, telegram, whatsapp, bale].map(({ status }) => status)).toEqual([
      201, 201, 201, 201, 201,
    ]);
    expect(one.body).toEqual(repeat.body);
    expect(new Set([one, telegram, whatsapp, bale].map(({ body }) => body.id)).size).toBe(4);
    await register({ ...data, customerNote: 'changed request' }).expect(409);
    const customer = await db.user.findUniqueOrThrow({
      where: { phone: mobile },
      include: { sessions: true, orders: true },
    });
    expect(customer.phoneVerifiedAt).toBeNull();
    expect(customer.sessions).toHaveLength(0);
    expect(customer.orders).toHaveLength(4);
    for (const order of customer.orders)
      expect(order).toMatchObject({
        shippingPricingModeSnapshot: 'COLLECT',
        shippingTotalToman: 0,
        customerSmsEnabled: true,
      });
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: one.body.id, type: 'SOCIAL_ORDER_REGISTERED' },
      }),
    ).toBe(1);

    await api()
      .post(base + '/orders/social/customer-lookup')
      .send({ phone: '۰۹۱۲۲۰۰۱۴۰۰' })
      .set('x-test-actor', 'reader')
      .expect(403);
    const lookup = await api()
      .post(base + '/orders/social/customer-lookup')
      .send({ phone: '۰۹۱۲۲۰۰۱۴۰۰' })
      .set('x-test-actor', 'operator')
      .expect(200);
    expect(lookup.body).toEqual({
      phone: mobile,
      customer: {
        id: customer.id,
        firstName: data.customer.firstName,
        lastName: data.customer.lastName,
      },
    });
    const selected = await api()
      .get(base + '/orders')
      .query({ channel: 'BALE' })
      .set('x-test-actor', 'reader')
      .expect(200);
    expect(selected.body.map((order: { id: string }) => order.id)).toEqual([bale.body.id]);
    expect(selected.body[0]).not.toHaveProperty('socialRequestHash');
    const gotAll = await api()
      .get(base + '/orders')
      .query({ channel: 'SOCIAL' })
      .set('x-test-actor', 'reader')
      .expect(200);
    expect(gotAll.body).toHaveLength(4);
  });

  it('keeps order detail, receipts and cancellation behind ownership and mobile verification', async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { phone: mobile } });
    const order = await db.order.findFirstOrThrow({
      where: { userId: customer.id },
      orderBy: { id: 'asc' },
    });
    const location = base + '/orders/me/' + order.id;
    await api().get(location).set('x-test-actor', customer.id).expect(409);
    await api()
      .get(base + '/orders/me/count')
      .set('x-test-actor', customer.id)
      .expect(200, { count: 0 });
    await api()
      .post(location + '/cancel')
      .set('x-test-actor', customer.id)
      .send({})
      .expect(409);
    await api()
      .get(base + '/payments/orders/' + order.id)
      .set('x-test-actor', customer.id)
      .expect(409);
    await api().get(location).set('x-test-actor', 'outsider').expect(409);

    const login = await auth.verifyOtp('۰۹۱۲۲۰۰۱۴۰۰', '12345');
    expect(login.user.id).toBe(customer.id);
    const { body } = await api()
      .get(location)
      .auth(login.accessToken, { type: 'bearer' })
      .expect(200);
    expect(body.items[0]).toMatchObject({
      variantId: null,
      source: 'MANUAL',
      productNameSnapshot: 'دستبند سفارشی',
      unitSalePriceToman: 70_000,
    });
    expect(body).not.toHaveProperty('socialContact');
    expect(body.items[0]).not.toHaveProperty('supplierIdSnapshot');
    await api()
      .get(base + '/orders/me/count')
      .auth(login.accessToken, { type: 'bearer' })
      .expect(200, { count: 4 });
    await expect(
      payments.initiateOrderPayment(customer.id, order.id, { idempotencyKey: randomUUID() }),
    ).rejects.toMatchObject({ code: 'ORDER_NOT_FOUND' });
  });

  it('rejects inactive identity and rolls back a failed catalog reservation', async () => {
    await db.user.create({ data: { phone: '+989122001403', isActive: false } });
    await register(
      payload('BALE', {
        customer: { firstName: 'مشتری', lastName: 'آزمایشی', phone: '09122001403' },
      }),
    ).expect(409);
    const invalid = payload('WHATSAPP', {
      customer: { firstName: 'مشتری', lastName: 'جدید', phone: '09122001404' },
      items: [{ source: 'CATALOG', variantId, quantity: 99 }],
    });
    const result = await register(invalid);
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(await db.order.findUnique({ where: { socialRequestId: invalid.requestId } })).toBeNull();
    expect(await db.user.findUnique({ where: { phone: '+989122001404' } })).toBeNull();
  });

  it('skips queued and future disabled messages and only sends new events after re-enable', async () => {
    const first = await register(payload('WHATSAPP')).expect(201);
    const muted = await register(payload('BALE', { customerSmsEnabled: false })).expect(201);
    const change = (id: string, value: boolean, actor = 'operator') =>
      api()
        .patch(`${base}/orders/social/${id}/preferences`)
        .set('x-test-actor', actor)
        .send({ customerSmsEnabled: value });
    await change(first.body.id, false, 'reader').expect(403);
    await change(first.body.id, false).expect(200);
    const paymentEvent = (id: string) =>
      db.$transaction((tx) =>
        outbox.enqueueOrderEvent(tx, {
          orderId: id,
          type: 'PAYMENT_VERIFIED',
          deduplicationKey: `fixture:${id}:payment`,
        }),
      );
    await paymentEvent(first.body.id);
    await change(first.body.id, true).expect(200);
    await paymentEvent(muted.body.id);
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: { in: [first.body.id, muted.body.id] }, status: 'SKIPPED' },
      }),
    ).toBe(4);

    await db.$transaction((tx) =>
      outbox.enqueueOrderEvent(tx, {
        orderId: first.body.id,
        type: 'ORDER_PROCESSING',
        deduplicationKey: `fixture:${first.body.id}:process`,
      }),
    );
    const sent: string[] = [];
    const worker = new NotificationOutboxWorker(
      db,
      {
        sendOtp: async () => {},
        sendMessage: async (data) => {
          sent.push(data.text);
        },
        sendTemplate: async (data) => {
          sent.push(`${data.template} ${data.token}`);
        },
      },
      config,
    );
    await worker.dispatchPending();
    expect(sent.filter((text) => text.includes(first.body.orderNumber))).toEqual([
      `process-sample ${first.body.orderNumber}`,
    ]);
    expect(sent.some((text) => text.includes(muted.body.orderNumber))).toBe(false);
  });

  it('processes a mixed order through the shared approval and delivery cycle without issuing site rewards', async () => {
    const active = await db.user.findUniqueOrThrow({ where: { phone: mobile } });
    const ref = await db.referralAttribution.create({
      data: {
        referrerUserId: outsiderId,
        referredUserId: active.id,
        policySnapshot: {},
        claimedAt: new Date(Date.now() - 60_000),
        expiresAt: new Date(Date.now() + 60_000_000),
      },
    });
    const input = payload('TELEGRAM', {
      items: [...payload('TELEGRAM').items, { source: 'CATALOG', variantId, quantity: 2 }],
    });
    const created = await register(input).expect(201);
    const orderId = created.body.id;
    expect(created.body).toMatchObject({ grandTotalToman: 170_000 });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } })).toMatchObject({
      onHand: 10,
      reserved: 2,
    });

    const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xd9]);
    const attach = (path: string, actor: string, key: string) =>
      api()
        .post(path)
        .set('x-test-actor', actor)
        .field('idempotencyKey', key)
        .attach('file', jpeg, { filename: 'test.jpg', contentType: 'image/jpeg' });
    const receiptUrl = `${base}/payments/orders/${orderId}/social-receipt`;
    await attach(receiptUrl, 'reader', randomUUID()).expect(403);
    await attach(
      `${base}/payments/orders/${orderId}/card-to-card/receipt`,
      active.id,
      randomUUID(),
    ).expect(409);
    const key = randomUUID();
    const receipt = await attach(receiptUrl, 'operator', key).expect(201);
    const replay = await attach(receiptUrl, 'operator', key).expect(201);
    expect(replay.body.attemptId).toBe(receipt.body.attemptId);
    const approvalUrl = `${base}/payments/attempts/${receipt.body.attemptId}/receipt/confirm`;
    const evidence = {
      accountId: bankId,
      bankReference: 'SOF014-100',
      amountToman: 170_000,
      receivedAt: new Date(Date.now() - 1_000).toISOString(),
    };
    await api().post(approvalUrl).set('x-test-actor', 'operator').send(evidence).expect(403);
    const approvals = await Promise.all([
      api().post(approvalUrl).set('x-test-actor', 'approver').send(evidence),
      api().post(approvalUrl).set('x-test-actor', 'approver').send(evidence),
    ]);
    expect(approvals.map(({ status, body }) => ({ status, error: body.error }))).toEqual([
      { status: 201, error: undefined },
      { status: 201, error: undefined },
    ]);
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'PAID',
      channel: 'TELEGRAM',
    });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } })).toMatchObject({
      onHand: 8,
      reserved: 0,
    });
    expect(
      await db.inventoryMovement.count({ where: { referenceId: orderId, type: 'SALE' } }),
    ).toBe(1);
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: orderId, type: 'PAYMENT_VERIFIED' },
      }),
    ).toBe(1);
    expect(await db.purchaseRewardJob.findUnique({ where: { orderId } })).toBeNull();
    expect(await db.orderFinanceSnapshot.findUnique({ where: { orderId } })).toBeNull();
    expect(
      await db.financeJournalEvent.count({ where: { orderId, kind: 'CUSTOMER_RECEIPT' } }),
    ).toBe(1);
    expect(await db.referralAttribution.findUniqueOrThrow({ where: { id: ref.id } })).toMatchObject(
      { firstOrderId: null },
    );
    await expect(findQualifyingReferralPurchase(db, active.id, new Date())).resolves.toBeNull();

    await orders.updateStatus(orderId, { status: 'PROCESSING' }, actorId);
    const shipment = await db.shipment.create({
      data: {
        orderId,
        provider: 'manual',
        providerServiceCode: 'post',
        status: 'HANDED_OVER',
        shippingCostToman: 0,
        totalWeightGrams: '10.375',
        shippedAt: new Date(),
      },
    });
    await orders.updateStatus(orderId, { status: 'SHIPPED' }, actorId);
    await db.shipment.update({
      where: { id: shipment.id },
      data: { status: 'DELIVERED', deliveredAt: new Date() },
    });
    await orders.updateStatus(orderId, { status: 'DELIVERED' }, actorId);
    await expect(findQualifyingReferralPurchase(db, active.id, new Date())).resolves.toEqual({
      id: orderId,
    });
    await expect(findPriorReferralPurchase(db, active.id)).resolves.toBeNull();
    await expect(rewardablePurchasesAt(db, active.id, new Date())).resolves.toBe(0);
    const date = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      dateStyle: 'short',
    }).format(new Date());
    const growth = await db.$queryRaw<{ count: bigint }[]>`
      ${growthRevenueEvents({ from: date, to: date })}
      SELECT COUNT(*) AS count FROM attributed WHERE "orderId" = ${orderId}::uuid
    `;
    expect(growth).toEqual([{ count: 0n }]);

    const website = await orders.createOrder(active.id, {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    });
    const online = await payments.initiateOrderPayment(active.id, website.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(online.attemptId, online.attemptId);
    expect(website.channel).toBe('WEBSITE');
    expect(
      await db.purchaseRewardJob.findUnique({ where: { orderId: website.id } }),
    ).not.toBeNull();
    expect(await db.referralAttribution.findUniqueOrThrow({ where: { id: ref.id } })).toMatchObject(
      { firstOrderId: website.id },
    );
    await expect(rewardablePurchasesAt(db, active.id, new Date())).resolves.toBe(1);
  });

  it('confirms a site payment with unknown supplier cost and preserves the purchase snapshot', async () => {
    const product = await db.product.findFirstOrThrow({
      where: { variants: { some: { id: variantId } } },
    });
    const source = await db.supplier.create({
      data: { name: 'Unpriced source', code: 'SOF015-UNPRICED', preparationDays: 4 },
    });
    await db.productSupplier.create({
      data: {
        productId: product.id,
        supplierId: source.id,
        isPreferred: true,
        priceMode: 'ESTIMATED',
        supplierPriceToman: 555,
      },
    });
    const buyer = await db.user.create({
      data: { phone: '+989122001509', phoneVerifiedAt: new Date() },
    });
    const order = await orders.createOrder(buyer.id, {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    });
    await db.supplier.update({
      where: { id: source.id },
      data: { name: 'Renamed', preparationDays: 8 },
    });
    const { attemptId } = await payments.initiateOrderPayment(buyer.id, order.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(attemptId, attemptId);
    expect(await db.payment.findUniqueOrThrow({ where: { orderId: order.id } })).toMatchObject({
      status: 'PAID',
    });
    expect(await db.orderItem.findFirstOrThrow({ where: { orderId: order.id } })).toMatchObject({
      supplierIdSnapshot: source.id,
      supplierNameSnapshot: 'Unpriced source',
      supplierPreparationDaysSnapshot: 4,
      unitSupplierPriceToman: null,
    });
    expect(await db.supplierPayable.count({ where: { orderId: order.id } })).toBe(0);
    expect(await db.orderFinanceSnapshot.findUnique({ where: { orderId: order.id } })).toBeNull();

    const social = await register(
      payload('BALE', {
        items: [{ source: 'CATALOG', variantId, quantity: 1, supplierPreparationDays: 0 }],
      }),
    ).expect(201);
    expect(
      await db.orderItem.findFirstOrThrow({ where: { orderId: social.body.id } }),
    ).toMatchObject({
      supplierIdSnapshot: source.id,
      supplierPreparationDaysSnapshot: 0,
      unitSupplierPriceToman: null,
    });
  });
});
