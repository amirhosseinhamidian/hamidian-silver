import { OrderCostsService } from '../src/modules/finance/order-costs.service';
import { PlatingFulfillmentService } from '../src/modules/plating/plating-fulfillment.service';
import { PeriodAccountingService } from '../src/modules/finance/period-accounting.service';
import { OrderReturnsService } from '../src/modules/orders/order-returns.service';
import { PaymentRefundsService } from '../src/modules/finance/payment-refunds.service';
import { jest } from '@jest/globals';
import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import PDFDocument from 'pdfkit';
import { Prisma } from '../src/generated/prisma/client';
import request, { type Test as HttpTest } from 'supertest';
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
import { FinanceOpeningTransitionService } from '../src/modules/finance/finance-opening-transition.service';
import { FinanceJournalService } from '../src/modules/finance/finance-journal.service';
import { FinanceDocumentsService } from '../src/modules/finance/finance-documents.service';
import { FundMovementsService } from '../src/modules/finance/funds/fund-movements.service';
import { SupplierTransfersService } from '../src/modules/finance/supplier-transfers.service';
import { SaleRecognitionService } from '../src/modules/finance/sale-recognition.service';
import { OrderFinanceService } from '../src/modules/finance/order-finance.service';
import { growthRevenueEvents } from '../src/modules/growth-attribution/growth-revenue-events';
import { NotificationOutboxService } from '../src/modules/notifications/notification-outbox.service';
import { NotificationOutboxWorker } from '../src/modules/notifications/notification-outbox.worker';
import type { AdminMessageSender } from '../src/modules/notifications/admin-message.sender';
import { AdminOrderNotificationOutboxService } from '../src/modules/notifications/admin-order-notification-outbox.service';
import { DailyPurchaseDigestWorker } from '../src/modules/notifications/daily-purchase-digest.worker';
import { OrdersController } from '../src/modules/orders/orders.controller';
import { OrdersService } from '../src/modules/orders/orders.service';
import { OrderCompletionController } from '../src/modules/orders/order-completion.controller';
import { OrderCompletionService } from '../src/modules/orders/order-completion.service';
import { DailyPurchaseListController } from '../src/modules/orders/daily-purchase-list.controller';
import { DailyPurchaseListService } from '../src/modules/orders/daily-purchase-list.service';
import { readCatalogSilverFineness } from '../src/modules/catalog/catalog-silver-fineness';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { ShipmentTrackingViewController } from '../src/modules/shipping/shipment-tracking-view.controller';
import { ShipmentTrackingViewService } from '../src/modules/shipping/shipment-tracking-view.service';
import { ShippingController } from '../src/modules/shipping/shipping.controller';
import { ShippingPricingService } from '../src/modules/shipping/shipping-pricing.service';
import { OrderPlanningController } from '../src/modules/orders/order-planning.controller';
import { OrderPlanningService } from '../src/modules/orders/order-planning.service';
import { asTehranDay, civilDay, dateForDay } from '../src/modules/orders/order-planning-calendar';
import type { CreateSocialOrderDto } from '../src/modules/orders/dto/social-order.dto';
import { CardToCardAccountsService } from '../src/modules/payments/card-to-card-accounts.service';
import { PaymentAccountingService } from '../src/modules/payments/payment-accounting.service';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { SocialOrderIntakeService } from '../src/modules/payments/social-order-intake.service';
import { SocialOrderIntakeController } from '../src/modules/payments/social-order-intake.controller';
import { OrderExpirationService } from '../src/modules/orders/order-expiration.service';
import { PaymentsController } from '../src/modules/payments/payments.controller';
import { PaymentsService } from '../src/modules/payments/payments.service';
import {
  findPriorReferralPurchase,
  findQualifyingReferralPurchase,
} from '../src/modules/referrals/referral-eligibility';
import { ShippingCarriersService } from '../src/modules/shipping/shipping-carriers.service';
import { ShippingService } from '../src/modules/shipping/shipping.service';
import { rewardablePurchasesAt } from '../src/modules/wallet/purchase-reward-calculation';
import { createIsolatedTestDatabase } from './support/isolated-test-database';
import { AuditService } from '../src/modules/audit/audit.service';
import { StoreMaintenanceController } from '../src/modules/site-settings/store-maintenance.controller';
import { StoreMaintenanceService } from '../src/modules/site-settings/store-maintenance.service';

function readPdf(test: HttpTest) {
  return test.buffer(true).parse((response, done) => {
    const parts: Buffer[] = [];
    response.on('data', (chunk: Buffer) => parts.push(chunk));
    response.on('end', () => done(null, Buffer.concat(parts)));
    response.on('error', done);
  });
}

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
  let shipping: ShippingService;
  let journal: FinanceJournalService;
  let maintenance: StoreMaintenanceService;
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
    maintenance = new StoreMaintenanceService(db, new AuditService(db));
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
    journal = new FinanceJournalService();
    const saleRecognition = new SaleRecognitionService(journal);
    shipping = new ShippingService(
      db,
      {
        providerCode: 'fixture-tracking',
        quote: async () => [],
        createShipment: async () => ({ providerShipmentId: randomUUID() }),
        track: async () => ({ providerStatus: 'DELIVERED', normalizedStatus: 'DELIVERED' }),
      },
      outbox,
      undefined,
      undefined,
      undefined,
      saleRecognition,
    );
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
      undefined,
      undefined,
      undefined,
      saleRecognition,
      shipping,
      new PlatingFulfillmentService(db, new OrderCostsService(db)),
      maintenance,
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
      new AdminOrderNotificationOutboxService(),
      undefined,
      new PaymentAccountingService(db, accounts, journal),
      maintenance,
    );

    const module = await Test.createTestingModule({
      controllers: [
        OrdersController,
        PaymentsController,
        SocialOrderIntakeController,
        OrderPlanningController,
        OrderCompletionController,
        ShippingController,
        DailyPurchaseListController,
        ShipmentTrackingViewController,
        StoreMaintenanceController,
      ],
      providers: [
        SocialOrderIntakeService,
        OrderPlanningService,
        OrderCompletionService,
        DailyPurchaseListService,
        ShipmentTrackingViewService,
        {
          provide: PublicMediaUrlService,
          useValue: new PublicMediaUrlService(
            new ConfigService({ MEDIA_PUBLIC_BASE_URL: 'https://media.test' }),
          ),
        },
        { provide: ShippingService, useValue: shipping },
        { provide: ShippingPricingService, useValue: {} },
        { provide: OrdersService, useValue: orders },
        { provide: PrismaService, useValue: db },
        { provide: StoreMaintenanceService, useValue: maintenance },
        { provide: ShippingCarriersService, useValue: new ShippingCarriersService(db) },
        { provide: CatalogMediaService, useValue: {} },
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
        const permissions: AuthenticatedPrincipal['permissionCodes'] = [
          'maintenance-manager',
          'maintenance-admin',
        ].includes(fixture)
          ? ['settings.read', 'settings.write']
          : fixture === 'operator'
            ? ['orders.read', 'orders.social.write', 'finance.accounts.select']
            : fixture === 'stock-manager'
              ? ['orders.read', 'orders.status.write', 'inventory.write']
              : fixture === 'intake-manager'
                ? [
                    'orders.read',
                    'orders.social.write',
                    'orders.status.write',
                    'finance.accounts.select',
                    'settings.write',
                    'orders.tracking.write',
                    'orders.cancel',
                  ]
                : fixture === 'discount-manager'
                  ? ['orders.read', 'orders.social.write', 'orders.status.write', 'finance.read']
                  : fixture === 'supply-staff'
                    ? ['orders.read', 'orders.status.write']
                    : fixture === 'approver'
                      ? ['orders.status.write']
                      : fixture === 'finance'
                        ? ['orders.read', 'finance.read']
                        : fixture === 'reader'
                          ? ['orders.read']
                          : [];
        return {
          userId:
            fixture === 'outsider'
              ? outsiderId
              : [
                    'operator',
                    'reader',
                    'approver',
                    'intake-manager',
                    'finance',
                    'discount-manager',
                    'supply-staff',
                    'stock-manager',
                    'maintenance-manager',
                    'maintenance-admin',
                  ].includes(fixture)
                ? actorId
                : fixture,
          sessionId: randomUUID(),
          roleCodes: [fixture === 'maintenance-manager' ? 'MANAGER' : 'ADMIN'],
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
    await app.listen(0, '127.0.0.1');
    const opening = new FinanceOpeningService(
      db,
      accounts,
      journal,
      new FinanceOpeningTransitionService(
        new PaymentAccountingService(db, accounts, journal),
        saleRecognition,
      ),
    );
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

  it('allows only a manager to change maintenance with reliable revision and audit history', async () => {
    const url = base + '/site-settings/maintenance';
    const read = () => api().get(url).set('x-test-actor', 'maintenance-manager');
    const write = (value: object, actor = 'maintenance-manager') =>
      api().put(url).set('x-test-actor', actor).send(value);
    await api().get(url).set('x-test-actor', 'maintenance-admin').expect(403);
    const { body: start } = await read().expect(200);
    const values = {
      mode: 'NORMAL',
      websiteOrdersPaused: true,
      newPaymentsPaused: false,
      socialOrdersPaused: false,
      message: 'آزمون محلی',
      until: null,
      revision: start.revision,
    };
    await write(values, 'maintenance-admin').expect(403);
    await write({ ...values, newPaymentsPaused: 'false' }).expect(400);
    const results = await Promise.all([write(values), write(values)]);
    expect(results.map(({ status }) => status).sort()).toEqual([200, 409]);
    await api()
      .get(base + '/site-settings/public/maintenance')
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ websiteOrdersPaused: true, newPaymentsPaused: false });
        expect(body).not.toHaveProperty('openPaymentAttempts');
      });
    expect(await db.auditLog.count({ where: { action: 'PUT /site-settings/maintenance' } })).toBe(
      1,
    );
    await write({ ...values, revision: start.revision + 1, websiteOrdersPaused: false }).expect(
      200,
    );
  });

  it('blocks new transactions during drain and preserves a redirected payment and replay', async () => {
    const buyer = await db.user.create({
      data: { phone: '+989122001499', phoneVerifiedAt: new Date() },
    });
    const { variants } = await db.product.create({
      data: {
        slug: 'maintenance-stock-fixture',
        name: 'Maintenance fixture',
        status: 'ACTIVE',
        salePriceToman: 10_000,
        variants: { create: { sku: 'MAINTENANCE-T1', weightGrams: '4.125' } },
      },
      include: { variants: true },
    });
    const { warehouseId } = await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } });
    await db.inventory.create({ data: { warehouseId, variantId: variants[0].id, onHand: 3 } });
    const websiteInput = {
      items: [{ variantId: variants[0].id, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    };
    const createWebsite = () =>
      api()
        .post(base + '/orders')
        .set('x-test-actor', buyer.id)
        .send(websiteInput);
    const settingsUrl = base + '/site-settings/maintenance';
    const change = (values: object) =>
      api().put(settingsUrl).set('x-test-actor', 'maintenance-manager').send(values);
    const { body: before } = await api()
      .get(settingsUrl)
      .set('x-test-actor', 'maintenance-manager')
      .expect(200);
    const site = (await createWebsite().expect(201)).body;
    const pending = (await createWebsite().expect(201)).body;
    const startedKey = randomUUID();
    const initiate = (id: string, key: string) =>
      api()
        .post(`${base}/payments/orders/${id}/initiate`)
        .set('x-test-actor', buyer.id)
        .send({ idempotencyKey: key });
    const { body: attempt } = await initiate(site.id, startedKey).expect(201);
    const resume = () =>
      api()
        .post(`${base}/payments/orders/${site.id}/initiate`)
        .set('x-test-actor', buyer.id)
        .send({ idempotencyKey: randomUUID(), resumeExisting: true })
        .expect(201);
    const resumed = await Promise.all([resume(), resume()]);
    expect(resumed.map(({ body }) => body.attemptId)).toEqual([
      attempt.attemptId,
      attempt.attemptId,
    ]);
    expect(await db.paymentAttempt.count({ where: { payment: { orderId: site.id } } })).toBe(1);
    const until = new Date(Date.now() + 60_000).toISOString();
    const state = {
      revision: before.revision,
      mode: 'DRAIN',
      websiteOrdersPaused: false,
      newPaymentsPaused: false,
      socialOrdersPaused: false,
      message: null,
      until,
    };
    await change(state)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          openPaymentAttempts: 1,
          activeReservations: 2,
          canStopDatabase: false,
        });
      });
    try {
      await createWebsite()
        .expect(503)
        .expect('Retry-After', /^\d+$/)
        .expect(({ body }) => {
          expect(body.error.code).toBe('STORE_MAINTENANCE');
        });
      await register(payload('INSTAGRAM')).expect(503);
      await intake(payload('WHATSAPP'), 'intake-manager', {
        requestId: randomUUID(),
        accountId: bankId,
        amountToman: 70_000,
        receivedAt: new Date().toISOString(),
      }).expect(503);
      await initiate(pending.id, randomUUID()).expect(503);
      await initiate(site.id, startedKey)
        .expect(201)
        .expect(({ body }) => {
          expect(body.attemptId).toBe(attempt.attemptId);
        });
      const callback = () =>
        api()
          .get(`${base}/payments/callback/${attempt.attemptId}`)
          .query({ authority: attempt.attemptId });
      await callback().expect(200);
      await callback().expect(200);
      expect(
        await db.paymentAttempt.count({
          where: { payment: { orderId: site.id }, status: 'VERIFIED' },
        }),
      ).toBe(1);
      const afterReservation = new Date(Date.parse(pending.reservationExpiresAt) + 1);
      expect(await new OrderExpirationService(db).expireOrder(pending.id, afterReservation)).toBe(
        true,
      );
      await api()
        .get(settingsUrl)
        .set('x-test-actor', 'maintenance-manager')
        .expect(200)
        .expect(({ body }) => {
          expect(body).toMatchObject({
            openPaymentAttempts: 0,
            activeReservations: 0,
            canStopDatabase: true,
          });
        });
    } finally {
      await change({
        ...state,
        revision: before.revision + 1,
        mode: 'NORMAL',
        socialOrdersPaused: false,
        until: null,
      }).expect(200);
    }
  });

  it('changes maintenance only after a previously admitted transaction has committed', async () => {
    let release!: () => void;
    let admitted!: () => void;
    const ready = new Promise<void>((resolve) => {
      admitted = resolve;
    });
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const current = await maintenance.adminStatus();
    const earlier = db.$transaction(async (tx) => {
      const state = await maintenance.enter(tx);
      maintenance.requireAllowed(state, 'websiteOrdersPaused');
      admitted();
      await held;
    });
    await ready;
    const change = maintenance.update(
      {
        mode: 'DRAIN',
        websiteOrdersPaused: false,
        newPaymentsPaused: false,
        socialOrdersPaused: false,
        message: null,
        until: null,
        revision: current.revision,
      },
      actorId,
    );
    try {
      let blocked = false;
      for (let count = 0; count < 60 && !blocked; count++) {
        const [result] = await db.$queryRaw<{ blocked: boolean }[]>`
          SELECT EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory'
            AND classid = 413820 AND objid = 25 AND mode = 'ExclusiveLock' AND NOT granted) AS blocked
        `;
        blocked = result.blocked;
        if (!blocked) await new Promise((resolve) => setTimeout(resolve, 15));
      }
      expect(blocked).toBe(true);
    } finally {
      release();
      await earlier;
      const changed = await change;
      expect(await maintenance.publicStatus()).toMatchObject({
        mode: 'DRAIN',
        newPaymentsPaused: true,
      });
      await maintenance.update({ ...changed, mode: 'NORMAL' }, actorId);
    }
  });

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

    const query = { channel: 'SOCIAL', q: '۰۹۱۲۲۰۰۱۴۰۰', limit: 2 };
    const overview = () =>
      api()
        .get(base + '/orders/overview')
        .set('x-test-actor', 'reader');
    const firstPage = (await overview().query(query).expect(200)).body;
    const secondPage = (
      await overview()
        .query({ ...query, page: 2 })
        .expect(200)
    ).body;
    expect(firstPage).toMatchObject({
      page: 1,
      limit: 2,
      stats: { total: 4, processing: 0, shipped: 0, awaitingReview: 0 },
    });
    expect(secondPage).toMatchObject({ page: 2, stats: firstPage.stats });
    expect(new Set([...firstPage.orders, ...secondPage.orders].map(({ id }) => id)).size).toBe(4);
    expect(
      (await overview().query({ q: '۱۲۳۴۵۶۷۸۹۰', channel: 'BALE' }).expect(200)).body,
    ).toMatchObject({ stats: { total: 1 }, orders: [{ id: bale.body.id }] });
    const day = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Tehran',
      dateStyle: 'short',
    }).format(new Date());
    const onDay = await overview().query({ from: day, to: day, channel: 'BALE' }).expect(200);
    expect(onDay.body).toMatchObject({ stats: { total: 1 }, orders: [{ id: bale.body.id }] });
    expect((await overview().query({ to: '2020-01-01' }).expect(200)).body.stats.total).toBe(0);
    expect((await overview().query({ q: '%' }).expect(200)).body.stats.total).toBe(0);
    await overview().query({ from: '2026-12-21', to: '2026-12-20' }).expect(400);
    await api()
      .get(base + '/orders/overview')
      .set('x-test-actor', 'outsider')
      .expect(403);
  });

  it('keeps order detail, receipts and cancellation behind ownership and mobile verification', async () => {
    const customer = await db.user.findUniqueOrThrow({ where: { phone: mobile } });
    const order = await db.order.findFirstOrThrow({
      where: { userId: customer.id },
      orderBy: { id: 'asc' },
    });
    const location = base + '/orders/me/' + order.id;
    const customerInvoice = `${location}/invoice`;
    const adminInvoice = `${base}/orders/${order.id}/invoice`;
    await api().get(location).set('x-test-actor', customer.id).expect(409);
    await api().get(customerInvoice).set('x-test-actor', customer.id).expect(409);
    await api().get(customerInvoice).set('x-test-actor', 'outsider').expect(409);
    await api().get(adminInvoice).set('x-test-actor', 'reader').expect(403);
    await api()
      .get(base + '/orders/me/count')
      .set('x-test-actor', customer.id)
      .expect(200, { count: 0, activeCount: 0, latestActive: null });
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
    for (const invoice of [
      () => api().get(customerInvoice).auth(login.accessToken, { type: 'bearer' }),
      () => api().get(adminInvoice).set('x-test-actor', 'finance'),
    ]) {
      const { body: pdf } = await readPdf(invoice())
        .expect(200)
        .expect('Content-Type', /application\/pdf/)
        .expect('Cache-Control', 'private, no-store')
        .expect('Content-Disposition', `inline; filename="invoice-${order.orderNumber}.pdf"`);
      expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    }
    await api()
      .get(base + '/orders/me/count')
      .auth(login.accessToken, { type: 'bearer' })
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({
          count: 4,
          activeCount: 4,
          latestActive: { id: expect.any(String), status: expect.any(String) },
        });
      });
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
    const receiptPath = `${base}/payments/attempts/${receipt.body.attemptId}/receipt`;
    await api().get(receiptPath).set('x-test-actor', 'reader').expect(403);
    await api().get(receiptPath).set('x-test-actor', 'intake-manager').expect(200);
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
    const read = (role: string) =>
      api()
        .get(base + '/orders')
        .set('x-test-actor', role)
        .query({ orderId });
    expect((await read('reader').expect(200)).body).toMatchObject([
      {
        payment: {
          amountToman: null,
          refundedAmountToman: null,
          verifiedReceivedToman: null,
          attempts: [],
        },
        items: [{ unitSupplierPriceToman: null }, { unitSupplierPriceToman: null }],
      },
    ]);
    expect((await read('finance').expect(200)).body).toMatchObject([
      {
        payment: { amountToman: 170_000, attempts: [{ provider: 'card_to_card' }] },
      },
    ]);
    await api().get(receiptPath).set('x-test-actor', 'intake-manager').expect(404);
    await api().get(receiptPath).set('x-test-actor', 'finance').expect(200);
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
    expect(
      await db.financeJournalEvent.count({ where: { orderId, kind: 'SALE_RECOGNITION' } }),
    ).toBe(0);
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
    const actualDelivery = new Date();
    await db.shipment.update({
      where: { id: shipment.id },
      data: { status: 'DELIVERED', deliveredAt: actualDelivery },
    });
    const delivery = () => orders.updateStatus(orderId, { status: 'DELIVERED' }, actorId);
    const competing = await Promise.allSettled([delivery(), delivery()]);
    expect(competing.some((result) => result.status === 'fulfilled')).toBe(true);
    await delivery();
    const sale = await db.financeJournalEvent.findMany({
      where: { orderId, kind: 'SALE_RECOGNITION' },
      include: { postings: true },
    });
    expect(sale).toMatchObject([
      {
        effectiveAt: actualDelivery,
        evidenceRef: `shipment:${shipment.id}`,
        totalToman: 170_000n,
        postings: [
          { accountRef: 'customer:advances', side: 'DEBIT', amountToman: 170_000n },
          { accountRef: 'revenue:sales', side: 'CREDIT', amountToman: 170_000n },
        ],
      },
    ]);
    expect(await db.order.findUniqueOrThrow({ where: { id: orderId } })).toMatchObject({
      status: 'DELIVERED',
      deliveredAt: actualDelivery,
    });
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
    const { body: pdf } = await readPdf(
      api().get(`${base}/orders/me/${website.id}/invoice`).set('x-test-actor', active.id),
    )
      .expect(200)
      .expect('Content-Type', /application\/pdf/);
    expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
    expect(
      await db.purchaseRewardJob.findUnique({ where: { orderId: website.id } }),
    ).not.toBeNull();
    expect(await db.referralAttribution.findUniqueOrThrow({ where: { id: ref.id } })).toMatchObject(
      { firstOrderId: website.id },
    );
    await expect(rewardablePurchasesAt(db, active.id, new Date())).resolves.toBe(1);

    const siteShipment = await db.shipment.create({
      data: {
        orderId: website.id,
        provider: 'manual',
        providerServiceCode: 'post',
        providerShipmentId: randomUUID(),
        providerCreationState: 'CREATED',
        status: 'IN_TRANSIT',
        shippingCostToman: 0,
        totalWeightGrams: '1',
        shippedAt: new Date(),
      },
    });
    await shipping.updateStatus(website.id, { status: 'DELIVERED' }, actorId);
    await shipping.updateStatus(website.id, { status: 'DELIVERED' }, actorId);
    expect(
      await db.financeJournalEvent.findMany({
        where: { orderId: website.id, kind: 'SALE_RECOGNITION' },
      }),
    ).toMatchObject([
      {
        evidenceRef: `shipment:${siteShipment.id}`,
        totalToman: BigInt(website.grandTotalToman),
      },
    ]);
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

  const receiptImage = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 1, 0xff, 0xd9]);

  function intake(
    order: object,
    actor: string,
    receipt?: {
      requestId: string;
      accountId: string;
      amountToman: number;
      bankReference?: string;
      receivedAt?: string;
    },
    reason?: string,
    includeFile = true,
    image?: Buffer,
  ) {
    const call = api()
      .post(base + '/orders/social/intake')
      .set('x-test-actor', actor)
      .field('input', JSON.stringify({ order, receipt, duplicateReason: reason }));
    return receipt && includeFile
      ? call.attach(
          'receipt',
          image ?? Buffer.concat([receiptImage, Buffer.from(receipt.requestId)]),
          {
            filename: 'local-receipt.jpg',
            contentType: 'image/jpeg',
          },
        )
      : call;
  }

  it('builds a read-only daily purchase list and follows actual website and social shipments', async () => {
    const purchase = base + '/operations/orders/purchase-list';
    const tracking = base + '/shipping/tracking';
    const read = (path: string, query: object = {}, actor = 'reader') =>
      api().get(path).set('x-test-actor', actor).query(query);
    const today = asTehranDay(new Date());
    const day = (offset: number) => civilDay(new Date(+dateForDay(today) + offset * 86_400_000));
    const from = day(-5);
    const source = await db.supplier.create({
      data: { code: 'SOF023-A', name: 'تأمین‌کننده فهرست خرید' },
    });
    const image = await db.media.create({
      data: { storageKey: 'test/sof023.jpg', sizeBytes: 128, mimeType: 'image/jpeg' },
    });
    const product = await db.product.create({
      data: {
        slug: 'sof023-purchase',
        name: 'انگشتر نمونه خرید۲۳',
        status: 'ACTIVE',
        salePriceToman: 32_000,
        variants: { create: { sku: 'SOF023-CAT', weightGrams: '3' } },
        media: { create: { mediaId: image.id, isPrimary: true } },
        suppliers: { create: { supplierId: source.id, isPreferred: true } },
      },
      include: { variants: true },
    });
    const variantId = product.variants[0].id;
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    await db.inventory.create({ data: { warehouseId: warehouse.id, variantId, onHand: 20 } });
    const buyer = await db.user.create({
      data: { phone: '+989122002301', phoneVerifiedAt: new Date() },
    });
    const website = await orders.createOrder(buyer.id, {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    });
    const { attemptId } = await payments.initiateOrderPayment(buyer.id, website.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(attemptId, attemptId);
    const create = async (
      phone: string,
      items: CreateSocialOrderDto['items'],
      amountToman: number,
    ) => {
      const { body } = await intake(
        payload('BALE', {
          customer: { firstName: 'مشتری', lastName: 'خصوصی', phone },
          items,
        }),
        'intake-manager',
        {
          requestId: randomUUID(),
          accountId: bankId,
          amountToman,
          bankReference: 'SOF023-' + phone,
          receivedAt: new Date(Date.now() - 1500).toISOString(),
        },
      ).expect(201);
      return body;
    };
    const social = await create(
      '09122002302',
      [{ source: 'CATALOG', variantId, quantity: 2 }],
      64_000,
    );
    const legacyProduct = await db.product.create({
      data: {
        slug: 'sof023-unassigned',
        name: 'نمونه خرید۲۳ بدون تأمین‌کننده',
        status: 'ACTIVE',
        salePriceToman: 25_000,
        variants: { create: { sku: 'SOF023-UNASSIGNED', weightGrams: '2' } },
      },
      include: { variants: true },
    });
    const legacyVariantId = legacyProduct.variants[0].id;
    await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: legacyVariantId, onHand: 3 },
    });
    const manual = await create(
      '09122002303',
      [
        {
          source: 'MANUAL',
          name: 'نمونه خرید۲۳ دست‌ساز',
          sizeLabel: '۶۲',
          supplierId: source.id,
          unitWeightGrams: '2',
          unitSalePriceToman: 20_000,
          quantity: 1,
        },
        {
          source: 'MANUAL',
          name: 'نمونه خرید۲۳ دست‌ساز',
          sizeLabel: '۶۲',
          supplierId: source.id,
          unitWeightGrams: '2',
          unitSalePriceToman: 20_000,
          quantity: 1,
        },
        { source: 'CATALOG', variantId: legacyVariantId, quantity: 1 },
      ],
      65_000,
    );
    const deposit = await create(
      '09122002304',
      [{ source: 'CATALOG', variantId, quantity: 1 }],
      9_000,
    );
    await db.orderFulfillmentPlan.createMany({
      data: [website.id, social.id, manual.id, deposit.id].map((orderId) => ({
        orderId,
        revision: 1,
        supplyDay: dateForDay(today),
        dispatchOwnerId: actorId,
      })),
    });
    await read(purchase, { day: today }, 'outsider').expect(403);
    await read(purchase, { day: '2026-02-29' }).expect(400);
    const result = (await read(purchase, { day: today, q: 'نمونه' }).expect(200)).body;
    expect(result).toMatchObject({ supplierCount: 1, itemCount: 4, quantity: 6 });
    expect(result.groups[0].key).toBe(source.id);
    expect(result.groups[0].items).toHaveLength(3);
    expect(result.groups[0].items).toMatchObject(
      expect.arrayContaining([
        expect.objectContaining({
          quantity: 3,
          imageUrl: 'https://media.test/test/sof023.jpg',
          orders: expect.arrayContaining([
            {
              orderId: website.id,
              orderNumber: website.orderNumber,
              quantity: 1,
              dueDay: today,
              urgent: false,
            },
            {
              orderId: social.id,
              orderNumber: social.orderNumber,
              quantity: 2,
              dueDay: today,
              urgent: false,
            },
          ]),
        }),
        expect.objectContaining({ size: '۶۲', quantity: 1 }),
      ]),
    );
    expect(result.groups[1]).toMatchObject({ key: 'unassigned', items: [{ quantity: 1 }] });

    const chatId = '-1001234567890';
    const manager = await db.role.upsert({
      where: { code: 'MANAGER' },
      create: { code: 'MANAGER', name: 'Manager fixture' },
      update: {},
    });
    await db.userRole.create({ data: { roleId: manager.id, userId: actorId } });
    await db.adminMessageRecipient.create({
      data: { telegramChatId: chatId, baleChatId: '-987654321', userId: actorId },
    });
    const send = jest.fn<AdminMessageSender['send']>().mockResolvedValue(undefined);
    const sender = { send } as unknown as AdminMessageSender;
    const digestConfig = new ConfigService({
      ADMIN_DAILY_PURCHASE_TELEGRAM_CHAT_ID: chatId,
      ADMIN_APP_ORIGIN: 'https://admin.example.test',
    });
    const reportTime = new Date(`${today}T04:30:00Z`);
    const worker = new DailyPurchaseDigestWorker(db, digestConfig, sender);
    await Promise.all([
      worker.sendDailyReport(reportTime),
      new DailyPurchaseDigestWorker(db, digestConfig, sender).sendDailyReport(reportTime),
    ]);
    await worker.sendDailyReport(reportTime);
    expect(send).toHaveBeenCalledTimes(1);
    const [channel, destination, message] = send.mock.calls[0];
    expect([channel, destination]).toEqual(['TELEGRAM', chatId]);
    expect(message).toContain('تعداد کل اقلام: ۶');
    expect(message).toContain(address.addressLine);
    for (const included of [website, social, manual])
      expect(message).toContain(`https://admin.example.test/orders/${included.id}`);
    expect(message).not.toContain(deposit.id);
    expect(
      await db.dailyPurchaseDigestDelivery.findFirst({ where: { day: dateForDay(today) } }),
    ).toMatchObject({ status: 'SENT', message: null });
    expect((await read(purchase, { day: today, q: 'دست‌ساز 62' }).expect(200)).body.quantity).toBe(
      2,
    );
    expect(JSON.stringify(result)).not.toContain('خصوصی');
    expect(JSON.stringify(result)).not.toContain('unitSalePriceToman');
    expect(
      (await read(purchase, { day: today, q: 'SOF023-CAT', supplier: source.id }).expect(200)).body
        .quantity,
    ).toBe(3);
    expect(
      (await read(purchase, { day: day(1), window: 'before', q: 'SOF023-CAT' }).expect(200)).body
        .quantity,
    ).toBe(3);
    expect((await read(purchase, { day: day(1), q: 'SOF023-CAT' }).expect(200)).body.quantity).toBe(
      0,
    );

    await api()
      .patch(base + '/operations/orders/completion/supply')
      .set('x-test-actor', 'intake-manager')
      .send({ entries: [website.id, social.id].map((orderId) => ({ orderId, revision: 0 })) })
      .expect(200, { changed: 2 });
    expect((await read(purchase, { day: today, q: 'SOF023-CAT' }).expect(200)).body.quantity).toBe(
      0,
    );
    await shipping.createManualShipment(
      website.id,
      { serviceName: 'پست آزمایشی', estimatedDeliveryDays: 2 },
      actorId,
    );
    await shipping.recordOrderDispatch(
      website.id,
      { revision: 1, trackingCode: 'SOF023-1234' },
      actorId,
    );
    await db.shipment.update({
      where: { orderId: website.id },
      data: { shippedAt: new Date(day(-6) + 'T21:00:00Z'), deliveryTypeSnapshot: 'POST' },
    });
    await shipping.recordOrderDispatch(social.id, { revision: 1 }, actorId);
    await db.shipment.update({
      where: { orderId: social.id },
      data: { shippedAt: new Date(day(-4) + 'T21:00:00Z'), deliveryTypeSnapshot: 'COURIER' },
    });
    const code = 'SOF023-۱۲۳۴';
    await read(tracking, { q: code }, 'outsider').expect(403);
    await read(tracking, { from: today, to: from }).expect(400);
    const late = (
      await read(tracking, {
        q: code,
        state: 'late',
        from,
        to: from,
        owner: actorId,
        method: 'POST',
      }).expect(200)
    ).body;
    expect(late).toMatchObject({
      total: 1,
      stats: { inTransit: 1, followUp: 1, late: 1, delivered: 0 },
      shipments: [
        {
          orderId: website.id,
          channel: 'WEBSITE',
          expectedDay: day(-3),
          late: true,
          trackingCode: 'SOF023-1234',
        },
      ],
    });
    expect(late.shipments[0]).not.toHaveProperty('providerShipmentId');
    expect(late.shipments[0]).not.toHaveProperty('shippingAddress');
    expect(
      (await read(tracking, { q: code, from: day(-6), to: day(-6) }).expect(200)).body.total,
    ).toBe(0);
    const direct = (
      await read(tracking, {
        q: social.orderNumber,
        state: 'active',
        channel: 'BALE',
        method: 'COURIER',
      }).expect(200)
    ).body;
    expect(direct.shipments).toMatchObject([
      { trackingCode: null, expectedDay: null, needsFollowUp: false },
    ]);
    await shipping.updateStatus(website.id, { status: 'DELIVERED' }, actorId);
    expect((await read(tracking, { q: code }).expect(200)).body.total).toBe(0);
    expect((await read(tracking, { q: code, state: 'history' }).expect(200)).body).toMatchObject({
      total: 1,
      stats: { inTransit: 0, followUp: 0, late: 0, delivered: 1 },
      shipments: [{ orderId: website.id, late: false, status: 'DELIVERED' }],
    });
    expect(
      await db.shipmentStatusHistory.count({ where: { shipment: { orderId: website.id } } }),
    ).toBe(3);
  });

  it('passes the operations gate for the website and all four social channels', async () => {
    const planning = base + '/operations/orders/planning';
    const completion = base + '/operations/orders/completion';
    const purchase = base + '/operations/orders/purchase-list';
    const tracking = base + '/shipping/tracking';
    const read = (path: string, query: object) =>
      api().get(path).set('x-test-actor', 'reader').query(query);
    const change = (path: string, body: object) =>
      api().patch(path).set('x-test-actor', 'intake-manager').send(body);
    const today = asTehranDay(new Date());
    const tomorrow = civilDay(new Date(+dateForDay(today) + 86_400_000));
    const buyer = await db.user.create({
      data: { phone: '+989122002501', phoneVerifiedAt: new Date() },
    });
    const website = await orders.createOrder(buyer.id, {
      items: [{ variantId, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    });
    const { attemptId } = await payments.initiateOrderPayment(buyer.id, website.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(attemptId, attemptId);
    const fixtures = [
      { id: website.id, channel: 'WEBSITE', orderNumber: website.orderNumber, code: 'SOF025-100' },
    ];
    for (const [index, channel] of (
      ['INSTAGRAM', 'TELEGRAM', 'WHATSAPP', 'BALE'] as const
    ).entries()) {
      const phone = '0912200250' + (index + 2);
      const code = 'SOF025-' + (101 + index);
      const order = payload(channel, {
        customer: { firstName: 'خریدار', lastName: 'دروازه عملیات', phone },
        shippingPriority: channel === 'BALE' ? 'URGENT' : 'NORMAL',
        customerSmsEnabled: channel !== 'WHATSAPP',
        items: [{ ...payload(channel).items[0], name: 'قلم دروازه عملیات' }],
      });
      const { body } = await intake(order, 'intake-manager', {
        requestId: randomUUID(),
        accountId: bankId,
        amountToman: 70_000,
        bankReference: code,
        receivedAt: new Date(Date.now() - 1500).toISOString(),
      }).expect(201);
      fixtures.push({ id: body.id, channel, orderNumber: body.orderNumber, code });
    }
    const plan = { supplyDay: tomorrow, dispatchDay: tomorrow };
    await change(planning, {
      mode: 'MANUAL',
      entries: fixtures.map(({ id }) => ({ orderId: id, revision: 0, ...plan })),
    }).expect(200, { changed: 5 });
    for (const fixture of fixtures) {
      const adminRead = await read(base + '/orders', { orderId: fixture.id }).expect(200);
      expect(adminRead.body).toMatchObject([{ id: fixture.id, channel: fixture.channel }]);
      expect((await read(planning, { orderId: fixture.id }).expect(200)).body.orders).toMatchObject(
        [{ plan: { revision: 1, ...plan }, channel: fixture.channel }],
      );
      expect(
        (await read(purchase, { day: tomorrow, q: fixture.orderNumber }).expect(200)).body.quantity,
      ).toBe(1);
    }

    await change(completion + '/supply', {
      entries: fixtures.map(({ id }) => ({ orderId: id, revision: 0 })),
      note: '  اقلام با فهرست خرید تطبیق داده شد.  ',
    }).expect(200, { changed: 5 });
    for (const fixture of fixtures) {
      const queue = (await read(completion, { view: 'dispatch', orderId: fixture.id }).expect(200))
        .body;
      expect(queue.orders).toMatchObject([
        {
          orderId: fixture.id,
          channel: fixture.channel,
          funding: 'settled',
          dispatch: 'manual',
          itemCount: 1,
          items: [{ quantity: 1 }],
          customerSmsEnabled: fixture.channel !== 'WHATSAPP',
        },
      ]);
      expect(queue.history).toMatchObject([
        { action: 'ORDER_SUPPLIED', reason: 'اقلام با فهرست خرید تطبیق داده شد.' },
      ]);
      expect(
        (await read(purchase, { day: tomorrow, q: fixture.orderNumber }).expect(200)).body.quantity,
      ).toBe(0);

      const route = base + '/shipping/orders/' + fixture.id;
      const status = base + '/orders/' + fixture.id + '/status';
      const start = {
        status: 'PROCESSING',
        ...(fixture.channel === 'INSTAGRAM' && { sendCustomerSms: false }),
      };
      await change(status, start).expect(200);
      await change(status, start).expect(200);
      const dispatch = () =>
        api()
          .post(route + '/dispatch')
          .set('x-test-actor', 'intake-manager')
          .send({
            revision: 1,
            trackingCode: fixture.code,
            note: '  بسته تحویل حامل شد.  ',
            ...(fixture.channel === 'TELEGRAM' && { sendCustomerSms: false }),
          });
      await dispatch().expect(200, { changed: 1 });
      await dispatch().expect(200, { changed: 0 });
      const shipment = await db.shipment.findUniqueOrThrow({
        where: { orderId: fixture.id },
        include: { statusHistory: { where: { toStatus: 'HANDED_OVER' } } },
      });
      expect(shipment.statusHistory).toMatchObject([{ reason: 'بسته تحویل حامل شد.' }]);
      expect(
        (await read(tracking, { q: fixture.code, channel: fixture.channel }).expect(200)).body
          .shipments,
      ).toMatchObject([
        {
          orderId: fixture.id,
          channel: fixture.channel,
          status: 'HANDED_OVER',
          trackingCode: fixture.code,
        },
      ]);
      await change(route + '/status', { status: 'DELIVERED' }).expect(200);
      await change(route + '/status', { status: 'DELIVERED', sendCustomerSms: true }).expect(200);
      expect(
        (await read(tracking, { state: 'history', q: fixture.code }).expect(200)).body.shipments,
      ).toMatchObject([{ orderId: fixture.id, status: 'DELIVERED', late: false }]);
      expect((await read(tracking, { q: fixture.code }).expect(200)).body.total).toBe(0);
      expect(
        await db.payment.findUnique({ where: { orderId: fixture.id }, select: { status: true } }),
      ).toEqual({ status: 'PAID' });
      const notifications = await db.notificationOutboxEvent.findMany({
        where: {
          aggregateId: fixture.id,
          type: {
            in: [
              'ORDER_PROCESSING',
              'ORDER_SHIPPED',
              'ORDER_DELIVERED',
              'SHIPMENT_TRACKING_AVAILABLE',
            ],
          },
        },
        select: { type: true, status: true },
      });
      const expectedStatus = fixture.channel === 'WHATSAPP' ? 'SKIPPED' : 'PENDING';
      const expected = [
        ...(fixture.channel === 'WEBSITE' ? ['ORDER_PROCESSING'] : []),
        ...(fixture.channel === 'TELEGRAM' ? [] : ['ORDER_SHIPPED', 'SHIPMENT_TRACKING_AVAILABLE']),
        'ORDER_DELIVERED',
      ];
      expect(notifications).toHaveLength(expected.length);
      expect(notifications).toEqual(
        expect.arrayContaining(expected.map((type) => ({ type, status: expectedStatus }))),
      );
    }
    expect(
      await db.orderPlatingFulfillment.count({
        where: { orderId: { in: fixtures.map(({ id }) => id) } },
      }),
    ).toBe(0);
  });

  it('moves completely supplied orders to dispatch and keeps partial payment, cancellations and retries independent', async () => {
    const work = base + '/operations/orders/completion';
    const list = (query: object) => api().get(work).set('x-test-actor', 'reader').query(query);
    const supply = (body: object, actor = 'intake-manager') =>
      api()
        .patch(work + '/supply')
        .set('x-test-actor', actor)
        .send(body);
    const issue = (body: object) =>
      api()
        .patch(work + '/issue')
        .set('x-test-actor', 'intake-manager')
        .send(body);
    const dispatch = (id: string, body: object, actor = 'intake-manager') =>
      api()
        .post(base + '/shipping/orders/' + id + '/dispatch')
        .set('x-test-actor', actor)
        .send(body);
    const day = asTehranDay(new Date());
    const yesterday = civilDay(new Date(+dateForDay(day) - 86_400_000));
    const customer = (phone: string) => ({ firstName: 'عملیات', lastName: 'صف تکمیل', phone });
    const create = async (
      channel: CreateSocialOrderDto['channel'],
      phone: string,
      amountToman: number,
    ) => {
      const order = payload(channel, {
        customer: customer(phone),
        shippingPriority: channel === 'BALE' ? 'URGENT' : 'NORMAL',
      });
      const { body } = await intake(order, 'intake-manager', {
        requestId: randomUUID(),
        accountId: bankId,
        amountToman,
        bankReference: 'SOF022-' + phone,
        receivedAt: new Date(Date.now() - 1500).toISOString(),
      }).expect(201);
      return body.id as string;
    };
    const paid = await create('WHATSAPP', '09122002201', 70_000);
    const second = await create('TELEGRAM', '09122002202', 70_000);
    const partial = await create('BALE', '09122002203', 20_000);
    const toCancel = await create('INSTAGRAM', '09122002204', 70_000);
    const { body: unpaid } = await register(
      payload('INSTAGRAM', { customer: customer('09122002205') }),
    ).expect(201);
    await db.orderFulfillmentPlan.create({
      data: { orderId: paid, supplyDay: dateForDay(yesterday), revision: 1 },
    });
    await db.orderFulfillmentPlan.create({
      data: { orderId: second, supplyDay: dateForDay(day), revision: 1 },
    });

    const queue = (await list({ view: 'supply', q: 'صف تکمیل' }).expect(200)).body;
    expect(queue.orders.map((row: { orderId: string }) => row.orderId)).toEqual([
      paid,
      partial,
      second,
      toCancel,
    ]);
    expect(queue.stats).toEqual({ supplyToday: 1, late: 1, urgent: 1, ready: 0 });
    expect(
      (await list({ view: 'supply', state: 'unplanned', q: 'صف تکمیل' }).expect(200)).body.total,
    ).toBe(2);
    expect((await list({ orderId: unpaid.id }).expect(200)).body.orders).toHaveLength(0);
    const entry = (orderId: string, revision = 0) => ({ orderId, revision });
    const one = { entries: [entry(paid)] };
    await supply(one, 'reader').expect(403);
    await supply({ ...one, note: 'ا'.repeat(501) }).expect(400);
    await supply({ entries: [entry(paid), entry(unpaid.id)] }).expect(409);
    expect(
      (await db.order.findUniqueOrThrow({ where: { id: paid } })).supplyCompletedAt,
    ).toBeNull();
    await dispatch(paid, { revision: 0 }).expect(409);
    await issue({ ...entry(paid), reason: ' کم ', followUpDay: day }).expect(400);
    const disruption = { ...entry(paid), reason: 'تأخیر تأمین‌کننده', followUpDay: day };
    await issue(disruption).expect(200, { changed: 1 });
    await issue(disruption).expect(200, { changed: 0 });
    expect((await list({ orderId: paid }).expect(200)).body.history).toMatchObject([
      { action: 'ORDER_SUPPLY_ISSUE', reason: disruption.reason, followUpDay: day },
    ]);
    await supply(one).expect(409);
    const batch = { entries: [entry(paid, 1), entry(second)] };
    const retried = await Promise.all([supply(batch).expect(200), supply(batch).expect(200)]);
    expect(retried.map(({ body }) => body.changed).sort()).toEqual([0, 2]);
    const supplied = (await list({ view: 'dispatch', orderId: paid }).expect(200)).body;
    expect(supplied.orders).toMatchObject([
      {
        orderId: paid,
        status: 'PROCESSING',
        funding: 'settled',
        issueReason: null,
        dispatch: 'manual',
      },
    ]);
    expect(supplied.history).toMatchObject([
      { action: 'ORDER_SUPPLIED' },
      { action: 'ORDER_SUPPLY_ISSUE' },
    ]);

    await supply({ entries: [entry(partial)] }).expect(400);
    const deposit = { entries: [entry(partial)], approveDeposit: true };
    await supply(deposit, 'supply-staff').expect(403);
    await supply(deposit).expect(200, { changed: 1 });
    expect(
      (await list({ view: 'dispatch', orderId: partial }).expect(200)).body.orders,
    ).toMatchObject([{ status: 'PENDING_PAYMENT', funding: 'deposit', dispatch: 'blocked' }]);
    await dispatch(partial, { revision: 1 }).expect(409);

    const request = { revision: 2, trackingCode: 'SOF022-DIRECT' };
    await dispatch(paid, request, 'supply-staff').expect(403);
    await dispatch(paid, { ...request, note: 'ا'.repeat(501) }).expect(400);
    const [left, right] = await Promise.all([
      dispatch(paid, request).expect(200),
      dispatch(paid, request).expect(200),
    ]);
    expect([left.body.changed, right.body.changed].sort()).toEqual([0, 1]);
    await dispatch(paid, { ...request, trackingCode: 'SOF022-SECOND' }).expect(409);
    expect(await db.shipment.count({ where: { orderId: paid } })).toBe(1);
    const shipment = await db.shipment.findUniqueOrThrow({
      where: { orderId: paid },
      include: {
        statusHistory: { orderBy: { createdAt: 'asc' } },
        order: { include: { payment: true } },
      },
    });
    expect(shipment).toMatchObject({
      status: 'HANDED_OVER',
      trackingCode: request.trackingCode,
      order: { status: 'SHIPPED', payment: { status: 'PAID' } },
    });
    expect(shipment.statusHistory).toHaveLength(2);
    expect(shipment.statusHistory.at(-1)).toMatchObject({
      toStatus: 'HANDED_OVER',
      actorUserId: actorId,
    });
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: paid, type: 'ORDER_SHIPPED' },
      }),
    ).toBe(1);
    expect((await list({ orderId: paid, view: 'dispatch' }).expect(200)).body.orders).toHaveLength(
      0,
    );
    expect((await list({ orderId: paid, state: 'history' }).expect(200)).body.orders).toMatchObject(
      [{ status: 'SHIPPED' }],
    );

    const ready = await shipping.createManualShipment(
      second,
      { serviceName: 'ارسال نمونه' },
      actorId,
    );
    expect((await list({ orderId: second, state: 'ready' }).expect(200)).body.orders).toMatchObject(
      [{ dispatch: 'ready' }],
    );
    await dispatch(second, { revision: 1, sendCustomerSms: false }).expect(200, { changed: 1 });
    expect(await db.shipment.findUniqueOrThrow({ where: { orderId: second } })).toMatchObject({
      id: ready.id,
      status: 'HANDED_OVER',
    });
    await api()
      .post(`${base}/orders/${second}/cancel`)
      .set('x-test-actor', 'intake-manager')
      .send({ reason: 'درخواست مشتری پس از تحویل به حامل' })
      .expect(409);
    expect(
      await db.notificationOutboxEvent.count({
        where: { aggregateId: second, type: 'ORDER_SHIPPED' },
      }),
    ).toBe(0);

    await orders.cancelOrder(toCancel, { reason: 'لغو آزمایشی سفارش' }, actorId);
    await supply({ entries: [entry(toCancel)] }).expect(409);
    expect(
      (await list({ orderId: toCancel, state: 'history' }).expect(200)).body.orders,
    ).toMatchObject([{ status: 'CANCELLED' }]);
  });

  it('projects planning and completion card identity and active item snapshots through the existing read permission', async () => {
    const planning = base + '/operations/orders/planning';
    const completion = base + '/operations/orders/completion';
    const createdAt = new Date('2026-09-07T12:00:00.000Z');
    const buyer = await db.user.create({ data: { phone: '+989122700027' } });
    const { warehouseId } = await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } });
    const image = (storageKey: string) => ({ storageKey, mimeType: 'image/png', sizeBytes: 120 });
    const snapshot = await db.media.create({ data: image('orders/hg027-snapshot.png') });
    const { variants } = await db.product.create({
      data: {
        slug: 'hg027-card-fixture',
        name: 'نام فعلی کاتالوگ',
        status: 'ACTIVE',
        salePriceToman: 10_000,
        variants: { create: { sku: 'HG027-CATALOG', weightGrams: '4.125' } },
        media: { create: { isPrimary: true, media: { create: image('products/hg027.png') } } },
      },
      include: { variants: true },
    });
    const line = {
      quantity: 1,
      skuSnapshot: 'HG027-CATALOG',
      unitSalePriceToman: 10_000,
      lineTotalToman: 10_000,
    };
    const manual = {
      ...line,
      source: 'MANUAL' as const,
      skuSnapshot: '',
      supplierIdSnapshot: supplierId,
      supplierNameSnapshot: 'تأمین‌کنندهٔ آزمایشی',
      unitWeightGrams: '4.125',
    };
    const recorded = await db.order.create({
      data: {
        orderNumber: 'HG027-001',
        userId: buyer.id,
        warehouseId,
        channel: 'INSTAGRAM',
        socialRequestId: randomUUID(),
        socialRequestHash: 'a'.repeat(64),
        socialCustomerName: ' ',
        status: 'PAID',
        paidAt: createdAt,
        merchandiseTotalToman: 40_000,
        shippingTotalToman: 0,
        shippingPricingModeSnapshot: 'COLLECT',
        grandTotalToman: 40_000,
        reservationExpiresAt: createdAt,
        createdAt,
        shippingAddress: { create: address },
        payment: { create: { status: 'PAID', amountToman: 40_000, paidAt: createdAt } },
        items: {
          create: [
            {
              ...manual,
              imageMediaId: snapshot.id,
              productNameSnapshot: 'نام ثبت‌شده',
              sizeLabelSnapshot: '۵۲',
              variantNameSnapshot: 'نقره‌ای',
              quantity: 2,
              lineTotalToman: 20_000,
            },
            { ...line, variantId: variants[0].id, productNameSnapshot: 'قلم با تصویر کاتالوگ' },
            { ...manual, productNameSnapshot: 'قلم سفارشی' },
            { ...manual, productNameSnapshot: 'قلم حذف‌شده', removedAt: createdAt },
          ],
        },
      },
    });
    await api().get(planning).set('x-test-actor', 'approver').expect(403);
    const { body } = await api()
      .get(planning)
      .set('x-test-actor', 'reader')
      .query({ q: recorded.orderNumber, channel: 'INSTAGRAM', page: 5 })
      .expect(200)
      .expect('Cache-Control', 'private, no-store');
    expect(body).toMatchObject({
      page: 1,
      pageSize: 20,
      total: 1,
      orders: [
        {
          id: recorded.id,
          orderNumber: recorded.orderNumber,
          channel: 'INSTAGRAM',
          customer: null,
          recipientName: address.recipientName,
          customerPhone: buyer.phone,
          createdAt: createdAt.toISOString(),
        },
      ],
    });
    expect(body.orders[0].items).toHaveLength(3);
    expect(body.orders[0].items).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          productName: 'نام ثبت‌شده',
          quantity: 2,
          sizeLabel: '۵۲',
          variantName: 'نقره‌ای',
          imageUrl: 'https://media.test/orders/hg027-snapshot.png',
        }),
        expect.objectContaining({
          productName: 'قلم با تصویر کاتالوگ',
          imageUrl: 'https://media.test/products/hg027.png',
        }),
        expect.objectContaining({ productName: 'قلم سفارشی', imageUrl: null }),
      ]),
    );
    expect(body.orders[0]).not.toHaveProperty('shippingAddress');
    expect(body.orders[0].items[0]).not.toHaveProperty('unitSalePriceToman');

    await api().get(completion).set('x-test-actor', 'approver').expect(403);
    for (const query of [{ view: 'supply' }, { view: 'all' }]) {
      const { body: queue } = await api()
        .get(completion)
        .set('x-test-actor', 'reader')
        .query({ ...query, q: recorded.orderNumber, channel: 'SOCIAL', page: 5 })
        .expect(200)
        .expect('Cache-Control', 'private, no-store');
      expect(queue).toMatchObject({
        page: 1,
        pageSize: 20,
        total: 1,
        orders: [
          {
            orderId: recorded.id,
            orderNumber: recorded.orderNumber,
            customer: null,
            recipientName: address.recipientName,
            customerPhone: buyer.phone,
            itemCount: 4,
          },
        ],
      });
      expect(queue.orders[0].items).toEqual(body.orders[0].items);
      expect(queue.orders[0]).not.toHaveProperty('shippingAddress');
    }
  });

  it('plans funded orders atomically and retains the original dates across edits and retries', async () => {
    const planning = base + '/operations/orders/planning';
    const read = (orderId: string, state?: string) =>
      api().get(planning).query({ orderId, state }).set('x-test-actor', 'reader');
    const save = (body: object, actor = 'intake-manager') =>
      api().patch(planning).set('x-test-actor', actor).send(body);
    const calendar = (body: object, actor = 'intake-manager') =>
      api()
        .patch(planning + '/calendar')
        .set('x-test-actor', actor)
        .send(body);
    const create = async (channel: CreateSocialOrderDto['channel'], phone: string) => {
      const order = payload(channel, {
        customer: { firstName: 'آزمایش', lastName: 'برنامه', phone },
        shippingPriority: channel === 'BALE' ? 'URGENT' : 'NORMAL',
      });
      const { body } = await intake(order, 'intake-manager', {
        requestId: randomUUID(),
        accountId: bankId,
        amountToman: 20_000,
        bankReference: 'SOF021-' + phone,
        receivedAt: new Date(Date.now() - 1500).toISOString(),
      }).expect(201);
      return body.id as string;
    };
    const whatsapp = await create('WHATSAPP', '09122002101');
    const bale = await create('BALE', '09122002102');
    const { body: unpaid } = await register(
      payload('INSTAGRAM', {
        customer: { firstName: 'آزمایش', lastName: 'بدون پرداخت', phone: '09122002103' },
      }),
    ).expect(201);
    const unknown = await read(whatsapp, 'unplanned').expect(200);
    expect(unknown.body.orders).toMatchObject([
      {
        id: whatsapp,
        customer: 'آزمایش برنامه',
        customerPhone: '+989122002101',
        recipientName: address.recipientName,
        items: [expect.objectContaining({ imageUrl: null })],
        plan: null,
        proposal: null,
      },
    ]);
    expect((await read(unpaid.id).expect(200)).body.orders).toHaveLength(0);
    expect((await read(bale, 'urgent').expect(200)).body.orders).toMatchObject([
      { priority: 'URGENT' },
    ]);
    const day = (offset: number) =>
      civilDay(new Date(+dateForDay(unknown.body.today) + offset * 86_400_000));
    const today = asTehranDay(new Date());
    const settings = {
      revision: 0,
      workingDays: [1, 2, 3, 4, 5, 6, 7],
      holidays: [today],
      defaultSupplyDays: 0,
      dispatchDays: 1,
    };
    await calendar(settings, 'reader').expect(403);
    await calendar(settings).expect(200);
    await calendar(settings).expect(409);
    const proposal = { supplyDay: day(1), dispatchDay: day(2) };
    expect((await read(whatsapp).expect(200)).body.orders).toMatchObject([
      { proposal, plan: null },
    ]);
    const first = { orderId: whatsapp, revision: 0, ...proposal };
    const second = { orderId: bale, revision: 0, ...proposal };
    await save({ mode: 'SUGGESTED', entries: [first] }, 'reader').expect(403);
    await save({ mode: 'SUGGESTED', entries: [first] }, 'approver').expect(403);
    await save({ mode: 'SUGGESTED', entries: [first, { ...second, dispatchDay: day(3) }] }).expect(
      409,
    );
    await save({ mode: 'MANUAL', entries: [first, { ...second, dispatchDay: day(0) }] }).expect(
      400,
    );
    await save({ mode: 'MANUAL', entries: [first, { ...second, orderId: unpaid.id }] }).expect(409);
    expect(
      await db.orderFulfillmentPlan.count({ where: { orderId: { in: [whatsapp, bale] } } }),
    ).toBe(0);

    const batch = { mode: 'SUGGESTED', entries: [first, second] };
    const concurrent = await Promise.all([
      save(batch).expect(200),
      save({ ...batch, entries: [second, first] }).expect(200),
    ]);
    expect(concurrent.map(({ body }) => body.changed).sort()).toEqual([0, 2]);
    const before = { ...first, revision: 1, dispatchDay: day(3) };
    const after = { ...second, revision: 1, dispatchDay: day(3) };
    await save({ mode: 'MANUAL', entries: [before, after] }).expect(400);
    const revision = { mode: 'MANUAL', reason: 'تغییر زمان ارسال', entries: [before, after] };
    const competing = await Promise.all([
      save(revision),
      save({
        ...revision,
        entries: [
          { ...before, dispatchDay: day(4) },
          { ...after, dispatchDay: day(4) },
        ],
      }),
    ]);
    expect(competing.map((response) => response.status).sort()).toEqual([200, 409]);
    const planned = await read(whatsapp, 'planned').expect(200);
    expect(planned.body.orders).toMatchObject([
      { plan: { revision: 2, supplyDay: day(1) }, proposal: null, status: 'PENDING_PAYMENT' },
    ]);
    expect(planned.body.planHistory).toMatchObject([
      { revision: 2, actorId, reason: 'تغییر زمان ارسال', before: { revision: 1, ...proposal } },
      { revision: 1, reason: null, before: null, after: proposal },
    ]);
    expect((await read(whatsapp, 'unplanned').expect(200)).body.orders).toHaveLength(0);
    await db.orderFulfillmentPlan.update({
      where: { orderId: bale },
      data: { supplyDay: dateForDay(day(-1)) },
    });
    expect((await read(bale, 'late').expect(200)).body.orders).toMatchObject([{ late: true }]);
    expect(await db.shipment.count({ where: { orderId: { in: [whatsapp, bale] } } })).toBe(0);
  });

  it('accepts yesterday, a measured catalog weight, and an optional postal code on an admin-only carrier', async () => {
    const carriers = new ShippingCarriersService(db);
    const measuredProduct = await db.product.create({
      data: {
        slug: 'social-measured-fixture',
        name: 'قلم وزن‌شدهٔ آزمایشی',
        status: 'ACTIVE',
        salePriceToman: 50_000,
        variants: { create: { sku: 'SOCIAL-MEASURED-FIXTURE', weightGrams: '4.125' } },
      },
      include: { variants: true },
    });
    const measuredVariantId = measuredProduct.variants[0].id;
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: measuredVariantId, onHand: 2 },
    });
    const carrier = await db.shippingCarrier.create({
      data: {
        name: 'حامل خصوصی آزمایشی',
        serviceArea: 'NATIONWIDE',
        pricingMode: 'COLLECT',
        storefrontEnabled: false,
      },
    });
    const yesterday = asTehranDay(new Date(Date.now() - 86_400_000));
    const order = payload('INSTAGRAM', {
      socialOrderDate: yesterday,
      customer: { firstName: 'مشتری', lastName: 'آزمایشی', phone: '09122009973' },
      shippingAddress: { ...address, province: 'اصفهان', city: 'کاشان', postalCode: undefined },
      shippingCarrierId: carrier.id,
      items: [
        {
          source: 'CATALOG',
          variantId: measuredVariantId,
          unitWeightGrams: '4.279',
          unitSalePriceToman: 50_000,
          quantity: 1,
        },
      ],
    });
    expect((await carriers.listActive()).some(({ id }) => id === carrier.id)).toBe(true);
    expect((await carriers.listPublicOptions()).some(({ id }) => id === carrier.id)).toBe(false);
    await expect(
      carriers.quoteForCheckout(carrier.id, 50_000, order.shippingAddress),
    ).rejects.toThrow('not active');
    const receipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 50_000,
      receivedAt: `${yesterday}T12:10:00+03:30`,
    };
    await intake(order, 'intake-manager').expect(400);
    const invalid = await intake(
      { ...order, shippingAddress: { ...order.shippingAddress, postalCode: '123' } },
      'intake-manager',
      receipt,
    ).expect(400);
    expect(invalid.body.error.details.fields).toHaveProperty(['order.shippingAddress.postalCode']);
    const { body } = await intake(order, 'intake-manager', receipt).expect(201);
    expect(body).toMatchObject({
      status: 'PROCESSING',
      receivedToman: 50_000,
      balanceToman: 0,
      receiptStatus: 'VERIFIED',
    });
    const stored = await db.order.findUniqueOrThrow({
      where: { id: body.id },
      include: { shippingAddress: true, items: true },
    });
    expect(stored.socialOrderDate).toEqual(dateForDay(yesterday));
    expect(asTehranDay(stored.createdAt)).toBe(asTehranDay(new Date()));
    expect(stored.shippingAddress?.postalCode).toBeNull();
    expect(stored.items[0].unitWeightGrams?.toString()).toBe('4.279');
    expect(stored.shippingPricingModeSnapshot).toBe('COLLECT');
    expect(stored.shippingTotalToman).toBe(0);
    expect(stored.grandTotalToman).toBe(50_000);
    const proof = await db.paymentReceiptProof.findFirstOrThrow({
      where: { attempt: { idempotencyKey: receipt.requestId } },
    });
    expect(proof).toMatchObject({
      issuer: 'social-intake:image',
      accountId: bankId,
      effectiveAt: new Date(receipt.receivedAt),
      journaled: true,
      amountToman: 50_000,
    });
    expect(
      await db.financeJournalEvent.findFirstOrThrow({
        where: { sourceNamespace: 'payment.receipt', sourceId: proof.attemptId },
      }),
    ).toMatchObject({ effectiveAt: new Date(receipt.receivedAt) });
    expect(await db.notificationOutboxEvent.count({ where: { aggregateId: stored.id } })).toBe(0);
    const overview = (day: string) =>
      api()
        .get(base + '/orders/overview')
        .set('x-test-actor', 'reader')
        .query({ q: stored.orderNumber, from: day, to: day });
    expect((await overview(yesterday).expect(200)).body.stats.total).toBe(1);
    expect((await overview(asTehranDay(stored.createdAt)).expect(200)).body.stats.total).toBe(0);
    await db.shippingCarrier.update({
      where: { id: carrier.id },
      data: { storefrontEnabled: true },
    });
    await expect(
      carriers.quoteForCheckout(carrier.id, 50_000, order.shippingAddress),
    ).resolves.toMatchObject({
      costToman: 0,
      snapshot: { shippingPricingModeSnapshot: 'COLLECT' },
    });
  });

  it('applies a fixed invoice discount before comparing the receipt and prints it on the PDF', async () => {
    const order = payload('INSTAGRAM', {
      customer: { firstName: 'مشتری', lastName: 'تخفیف', phone: '09122001621' },
      discountToman: 10_000,
    });
    const receipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 60_000,
      receivedAt: new Date(Date.now() - 1500).toISOString(),
    };
    await intake({ ...order, discountToman: 70_000 }, 'intake-manager', receipt).expect(400);
    await intake(order, 'intake-manager', { ...receipt, amountToman: 70_000 }).expect(400);
    expect(await db.order.findUnique({ where: { socialRequestId: order.requestId } })).toBeNull();
    const { body } = await intake(order, 'intake-manager', receipt).expect(201);
    expect(body).toMatchObject({ status: 'PROCESSING', grandTotalToman: 60_000, balanceToman: 0 });
    const stored = await db.order.findUniqueOrThrow({
      where: { id: body.id },
      include: { items: true, payment: true },
    });
    expect(stored).toMatchObject({
      merchandiseTotalToman: 70_000,
      discountTotalToman: 10_000,
      grandTotalToman: 60_000,
      items: [{ unitSalePriceToman: 70_000, lineTotalToman: 70_000 }],
      payment: { status: 'PAID', amountToman: 60_000, verifiedReceivedToman: 60_000 },
    });
    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      await readPdf(api().get(`${base}/orders/${body.id}/invoice`).set('x-test-actor', 'finance'))
        .expect(200)
        .expect('Content-Type', /application\/pdf/);
      const printed = printText.mock.calls.map(([text]) => text).join('');
      expect(printed).toContain('تخفیف');
      expect(printed).toContain('۱۰,۰۰۰');
    } finally {
      printText.mockRestore();
    }
  });

  it('corrects the balance of an existing social order and settles it once using the original receipt', async () => {
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const product = await db.product.create({
      data: {
        slug: 'discount-correction-fixture',
        name: 'قلم آزمایشی اصلاح تخفیف',
        status: 'ACTIVE',
        salePriceToman: 80_000,
        variants: { create: { sku: 'SOF-DISCOUNT-SKU' } },
      },
      include: { variants: true },
    });
    const lineVariant = product.variants[0].id;
    const inventory = await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: lineVariant, onHand: 2 },
    });
    const order = payload('TELEGRAM', {
      customer: { firstName: 'مشتری', lastName: 'اصلاح تخفیف', phone: '09122001622' },
      items: [
        {
          source: 'CATALOG',
          variantId: lineVariant,
          quantity: 1,
          supplierId,
          unitSupplierPriceToman: 45_000,
        },
      ],
    });
    const receipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 65_000,
      receivedAt: new Date(Date.now() - 1500).toISOString(),
    };
    const { body: created } = await intake(order, 'intake-manager', receipt).expect(201);
    expect(created).toMatchObject({ status: 'PENDING_PAYMENT', balanceToman: 15_000 });
    const patch = (data: object, actor = 'discount-manager') =>
      api()
        .patch(`${base}/orders/social/${created.id}/discount`)
        .set('x-test-actor', actor)
        .send(data);
    const initial = {
      discountToman: 8_000,
      expectedGrandTotalToman: 80_000,
      expectedDiscountToman: 0,
      reason: 'اصلاح تخفیف توافق‌شده',
    };
    await patch(initial, 'operator').expect(403);
    await patch({ ...initial, discountToman: 16_000 }).expect(409);
    expect((await patch(initial).expect(200)).body).toMatchObject({
      status: 'PENDING_PAYMENT',
      grandTotalToman: 72_000,
      balanceToman: 7_000,
    });
    await patch({ ...initial, discountToman: 15_000 }).expect(409);
    const final = {
      ...initial,
      discountToman: 15_000,
      expectedGrandTotalToman: 72_000,
      expectedDiscountToman: 8_000,
    };
    const [changed, retried] = await Promise.all([
      patch(final).expect(200),
      patch(final).expect(200),
    ]);
    expect(changed.body).toEqual(retried.body);
    expect(changed.body).toMatchObject({
      status: 'PROCESSING',
      discountToman: 15_000,
      grandTotalToman: 65_000,
      receivedToman: 65_000,
      balanceToman: 0,
    });
    await patch({ ...final, discountToman: 14_000 }).expect(409);
    const details = await api()
      .get(base + '/orders')
      .set('x-test-actor', 'finance')
      .query({ orderId: created.id })
      .expect(200);
    expect(details.body).toMatchObject([
      {
        discountTotalToman: 15_000,
        payment: { status: 'PAID', receivedToman: 65_000, balanceToman: 0 },
      },
    ]);
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).toMatchObject({
      onHand: 1,
      reserved: 0,
    });
    expect(
      await db.inventoryMovement.count({ where: { referenceId: created.id, type: 'SALE' } }),
    ).toBe(1);
    expect(await db.paymentAttempt.count({ where: { payment: { orderId: created.id } } })).toBe(1);
    expect(
      await db.orderFinanceSnapshot.findUnique({ where: { orderId: created.id } }),
    ).toMatchObject({
      discountToman: 15_000,
      customerTotalToman: 65_000,
    });
    expect(await db.notificationOutboxEvent.count({ where: { aggregateId: created.id } })).toBe(0);
  });

  it('registers a mixed order and confirmed deposit atomically without an initial customer message', async () => {
    const order = payload('WHATSAPP', {
      customer: { firstName: 'آزمایشی', lastName: 'بیعانه', phone: '09122001512' },
      items: [...payload('WHATSAPP').items, { source: 'CATALOG', variantId, quantity: 1 }],
    });
    const receipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 20_000,
      bankReference: 'SOF016-DEPOSIT',
      receivedAt: new Date(Date.now() - 1500).toISOString(),
    };
    await intake(order, 'operator', receipt).expect(403);
    await intake(order, 'intake-manager', receipt, undefined, false).expect(400);
    expect(await db.order.findUnique({ where: { socialRequestId: order.requestId } })).toBeNull();

    const [first, retry] = await Promise.all([
      intake(order, 'intake-manager', receipt).expect(201),
      intake(order, 'intake-manager', receipt).expect(201),
    ]);
    expect(first.body).toEqual(retry.body);
    expect(
      await db.adminOrderNotificationDelivery.count({ where: { orderId: first.body.id } }),
    ).toBe(0);
    expect(first.body).toMatchObject({
      status: 'PENDING_PAYMENT',
      receivedToman: 20_000,
      balanceToman: 100_000,
      receiptStatus: 'VERIFIED',
    });
    expect(
      await db.paymentAttempt.count({
        where: { idempotencyKey: receipt.requestId, status: 'VERIFIED' },
      }),
    ).toBe(1);
    expect(
      await db.notificationOutboxEvent.findMany({
        where: { aggregateId: first.body.id },
        select: { type: true, payload: true },
      }),
    ).toEqual([]);
    expect(
      await new OrderExpirationService(db).expireOrder(
        first.body.id,
        new Date(Date.now() + 10 * 86_400_000),
      ),
    ).toBe(false);
    const customer = await db.order.findUniqueOrThrow({
      where: { id: first.body.id },
      select: { userId: true },
    });
    await db.user.update({ where: { id: customer.userId }, data: { phoneVerifiedAt: new Date() } });
    await expect(
      orders.cancelMyOrder(customer.userId, first.body.id, { reason: 'آزمون' }),
    ).rejects.toMatchObject({ status: 409 });

    const other = payload('BALE', {
      customer: { firstName: 'آزمایشی', lastName: 'دریافت تکراری', phone: '09122001513' },
    });
    await intake(
      other,
      'intake-manager',
      { ...receipt, requestId: randomUUID() },
      'ثبت سفارش مستقل',
    ).expect(409);
    expect(await db.order.findUnique({ where: { socialRequestId: other.requestId } })).toBeNull();
    expect(await db.user.findUnique({ where: { phone: '+989122001513' } })).toBeNull();
  });

  it('warns about a similar social order and requires an authorized reason', async () => {
    const first = payload('INSTAGRAM', {
      customer: { firstName: 'مشتری', lastName: 'آزمون شباهت', phone: '09122001514' },
      items: [
        {
          source: 'MANUAL',
          name: 'مهره نمونه',
          sizeLabel: 'متوسط',
          supplierId,
          unitSalePriceToman: 65_000,
          unitWeightGrams: '2',
          quantity: 1,
        },
      ],
    });
    const firstReceipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 65_000,
      receivedAt: new Date().toISOString(),
    };
    await intake(first, 'intake-manager', firstReceipt).expect(201);
    const second = { ...first, requestId: randomUUID(), channel: 'BALE' };
    const secondReceipt = { ...firstReceipt, requestId: randomUUID() };
    const warning = await intake(second, 'intake-manager', secondReceipt).expect(409);
    expect(warning.body.error.message).toMatch(/^سفارش مشابه/);
    await intake(second, 'operator', secondReceipt, 'سفارش مستقل مشتری').expect(403);
    const accepted = await intake(
      second,
      'intake-manager',
      secondReceipt,
      'سفارش مستقل مشتری',
    ).expect(201);
    expect(
      await db.orderStatusHistory.findFirstOrThrow({ where: { orderId: accepted.body.id } }),
    ).toMatchObject({
      reason: expect.stringContaining('سفارش مستقل مشتری'),
    });
  });

  it('accepts an optional bank reference, blocks reusing the same photo, and preserves the SMS preference', async () => {
    const paid = payload('BALE', {
      customer: { firstName: 'آزمایشی', lastName: 'پرداخت کامل', phone: '09122001516' },
    });
    const photo = Buffer.concat([receiptImage, Buffer.from('same-photo-across-orders')]);
    const receipt = {
      requestId: randomUUID(),
      accountId: bankId,
      amountToman: 70_000,
      bankReference: 'SOF016-PAID',
      receivedAt: new Date(Date.now() - 1500).toISOString(),
    };
    const other = payload('TELEGRAM', {
      customer: { firstName: 'آزمایشی', lastName: 'تصویر تکراری', phone: '09122001515' },
    });
    await intake(paid, 'operator', { ...receipt, bankReference: undefined }).expect(403);
    const first = intake(paid, 'intake-manager', receipt, undefined, true, photo);
    const second = intake(
      other,
      'intake-manager',
      { ...receipt, requestId: randomUUID(), bankReference: undefined },
      undefined,
      true,
      photo,
    );
    const concurrent = await Promise.all([first, second]);
    expect(concurrent.map(({ status }) => status).sort()).toEqual([201, 409]);
    const submitted = concurrent.find(({ status }) => status === 201)!;
    expect(submitted.body).toMatchObject({
      receivedToman: 70_000,
      status: 'PROCESSING',
      balanceToman: 0,
      receiptStatus: 'VERIFIED',
    });
    expect(
      await db.notificationOutboxEvent.count({ where: { aggregateId: submitted.body.id } }),
    ).toBe(0);
    const winningRequest = concurrent[0].status === 201 ? paid.requestId : other.requestId;
    const rejectedRequest = winningRequest === paid.requestId ? other.requestId : paid.requestId;
    expect(await db.order.findUnique({ where: { socialRequestId: rejectedRequest } })).toBeNull();
    expect(
      await db.order.findUniqueOrThrow({ where: { socialRequestId: winningRequest } }),
    ).toMatchObject({ customerSmsEnabled: true });
  });

  it('uses verified receipts for supplemental payments, overpayment and one cancellation refund', async () => {
    const order = payload('BALE', {
      customer: { firstName: 'آزمون', lastName: 'پرداخت تکمیلی', phone: '09122001518' },
    });
    const payment = {
      accountId: bankId,
      requestId: randomUUID(),
      amountToman: 20_000,
      receivedAt: new Date(Date.now() - 1_500).toISOString(),
      bankReference: 'SOF017-DEPOSIT',
    };
    const first = await intake(order, 'intake-manager', payment).expect(201);
    const receipt = await api()
      .post(base + '/payments/orders/' + first.body.id + '/social-receipt/supplemental')
      .set('x-test-actor', 'operator')
      .field('idempotencyKey', randomUUID())
      .field('accountId', bankId)
      .field('amountToman', '60000')
      .attach('file', receiptImage, { filename: 'test.jpg', contentType: 'image/jpeg' })
      .expect(201);
    await api()
      .post(base + '/payments/attempts/' + receipt.body.attemptId + '/receipt/confirm')
      .set('x-test-actor', 'approver')
      .send({
        accountId: bankId,
        amountToman: 60_000,
        receivedAt: new Date(Date.now() - 1_500).toISOString(),
        bankReference: 'SOF017-SUPPLEMENTAL',
      })
      .expect(201);
    const paid = await db.payment.findUniqueOrThrow({
      where: { orderId: first.body.id },
      include: { refunds: true },
    });
    expect(paid).toMatchObject({
      status: 'PAID',
      verifiedReceivedToman: 80_000,
      refundAllocatedToman: 10_000,
      refunds: [{ amountToman: 10_000, status: 'PENDING' }],
    });
    const refunds = new PaymentRefundsService(db);
    await refunds.confirm(paid.refunds[0].id, actorId, { externalReference: 'SOF017-EXCESS-OUT' });
    expect(await db.payment.findUniqueOrThrow({ where: { id: paid.id } })).toMatchObject({
      status: 'PAID',
      refundedAmountToman: 10_000,
    });

    const extra = await api()
      .post(base + '/payments/orders/' + first.body.id + '/social-receipt/supplemental')
      .set('x-test-actor', 'operator')
      .field('idempotencyKey', randomUUID())
      .field('accountId', bankId)
      .field('amountToman', '5000')
      .attach('file', receiptImage, { filename: 'extra.jpg', contentType: 'image/jpeg' })
      .expect(201);
    await expect(
      orders.cancelOrder(first.body.id, { reason: 'رسید هنوز بررسی نشده است' }, actorId),
    ).rejects.toMatchObject({ code: 'ORDER_CANNOT_CANCEL' });
    await api()
      .post(base + '/payments/attempts/' + extra.body.attemptId + '/receipt/confirm')
      .set('x-test-actor', 'approver')
      .send({
        accountId: bankId,
        amountToman: 5_000,
        receivedAt: new Date(Date.now() - 1_500).toISOString(),
        bankReference: 'SOF017-EXTRA-AFTER-SETTLEMENT',
      })
      .expect(201);
    expect(await db.payment.findUniqueOrThrow({ where: { id: paid.id } })).toMatchObject({
      status: 'PAID',
      verifiedReceivedToman: 85_000,
      refundAllocatedToman: 15_000,
    });

    await Promise.all(
      Array.from({ length: 2 }, () =>
        orders.cancelOrder(first.body.id, { reason: 'لغو آزمایشی مدیر' }, actorId),
      ),
    );
    expect(
      await db.paymentRefund.findMany({
        where: { paymentId: paid.id },
        orderBy: { amountToman: 'asc' },
      }),
    ).toMatchObject([
      { amountToman: 5_000, status: 'PENDING' },
      { amountToman: 10_000, status: 'CONFIRMED' },
      { amountToman: 70_000, status: 'PENDING' },
    ]);
  });

  it('cancels a paid order before handoff with an open supplier payable and a prepared shipment', async () => {
    const sale = payload('BALE', {
      customer: { firstName: 'آزمون', lastName: 'لغو قبل از ارسال', phone: '09122001535' },
    });
    sale.items[0].unitSupplierPriceToman = 24_000;
    const { body: order } = await intake(sale, 'intake-manager', {
      accountId: bankId,
      requestId: randomUUID(),
      amountToman: 70_000,
      receivedAt: new Date(Date.now() - 1500).toISOString(),
      bankReference: 'SOF017-EARLY-CANCEL',
    }).expect(201);

    await orders.updateStatus(order.id, { status: 'PROCESSING' }, actorId);
    const shipment = await shipping.createManualShipment(
      order.id,
      { serviceName: 'ارسال آزمایشی' },
      actorId,
    );
    await db.orderPlatingFulfillment.create({
      data: { orderId: order.id, status: 'IN_PROGRESS', startedAt: new Date() },
    });
    const path = `${base}/orders/${order.id}/cancel`;
    const reason = 'انصراف مشتری پیش از تحویل به حامل';
    await api().post(path).set('x-test-actor', 'operator').send({ reason }).expect(403);
    await api().post(path).set('x-test-actor', 'intake-manager').send({ reason: '  ' }).expect(400);
    const cancel = () => api().post(path).set('x-test-actor', 'intake-manager').send({ reason });
    await Promise.all([cancel().expect(201), cancel().expect(201)]);

    expect(await db.order.findUniqueOrThrow({ where: { id: order.id } })).toMatchObject({
      status: 'CANCELLED',
      cancelledAt: expect.any(Date),
    });
    expect(
      await db.shipment.findUniqueOrThrow({
        where: { id: shipment.id },
        include: { statusHistory: { where: { toStatus: 'CANCELLED' } } },
      }),
    ).toMatchObject({
      status: 'CANCELLED',
      shippedAt: null,
      statusHistory: [{ reason, actorUserId: actorId }],
    });
    expect(
      await db.orderPlatingFulfillment.findUniqueOrThrow({ where: { orderId: order.id } }),
    ).toMatchObject({
      status: 'CANCELLED',
      cancellationReason: reason,
      cancelledByUserId: actorId,
    });
    expect(await db.supplierPayable.findMany({ where: { orderId: order.id } })).toMatchObject([
      { status: 'OPEN', amountToman: 24_000 },
    ]);
    expect(
      await db.paymentRefund.findMany({ where: { payment: { orderId: order.id } } }),
    ).toMatchObject([{ amountToman: 70_000, status: 'PENDING', requestNote: reason }]);
    await expect(
      shipping.updateStatus(order.id, { status: 'HANDED_OVER' }, actorId),
    ).rejects.toMatchObject({ code: 'SHIPMENT_INVALID_STATUS' });
  });

  it('removes only the selected sold line once and queues the net excess after prior refunds', async () => {
    const sale = payload('WHATSAPP', {
      customer: { firstName: 'مدیر', lastName: 'حذف قلم', phone: '09122001530' },
      items: [
        { source: 'CATALOG', variantId, quantity: 1, unitSalePriceToman: 50_000 },
        { source: 'CATALOG', variantId, quantity: 2, unitSalePriceToman: 52_000 },
      ],
    });
    const before = await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } });
    const { body: order } = await intake(sale, 'intake-manager', {
      accountId: bankId,
      requestId: randomUUID(),
      amountToman: 154_000,
      receivedAt: new Date(Date.now() - 1500).toISOString(),
      bankReference: 'SOF017-REMOVE-SALE',
    }).expect(201);
    const { body: extra } = await api()
      .post(`${base}/payments/orders/${order.id}/social-receipt/supplemental`)
      .set('x-test-actor', 'operator')
      .field('idempotencyKey', randomUUID())
      .field('accountId', bankId)
      .field('amountToman', '6000')
      .attach('file', receiptImage, { filename: 'extra.jpg', contentType: 'image/jpeg' })
      .expect(201);
    await api()
      .post(`${base}/payments/attempts/${extra.attemptId}/receipt/confirm`)
      .set('x-test-actor', 'approver')
      .send({
        accountId: bankId,
        amountToman: 6_000,
        receivedAt: new Date(Date.now() - 1500).toISOString(),
        bankReference: 'SOF017-REMOVE-EXCESS',
      })
      .expect(201);
    const [old, kept] = await db.orderItem.findMany({
      where: { orderId: order.id },
      orderBy: { quantity: 'asc' },
    });
    const path = `${base}/orders/${order.id}/items/${old.id}/removal`;
    const dto = { requestId: randomUUID(), reason: 'درخواست مشتری قبل از ارسال' };
    await api().post(path).set('x-test-actor', 'operator').send(dto).expect(403);
    const changes = await Promise.all(
      Array.from({ length: 2 }, () =>
        api().post(path).set('x-test-actor', 'intake-manager').send(dto).expect(201),
      ),
    );
    expect(changes[0].body).toMatchObject({
      kind: 'REMOVAL',
      actorUserId: actorId,
      reason: dto.reason,
      totalBefore: 154_000,
      totalAfter: 104_000,
    });
    expect(changes[1].body).toEqual(changes[0].body);
    expect(await db.orderItem.findUniqueOrThrow({ where: { id: old.id } })).toMatchObject({
      removedAt: expect.any(Date),
    });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventoryId } })).toMatchObject({
      onHand: before.onHand - 2,
      reserved: before.reserved,
    });
    expect(
      await db.paymentRefund.findMany({
        where: { payment: { orderId: order.id } },
        orderBy: { amountToman: 'asc' },
      }),
    ).toMatchObject([{ amountToman: 6_000 }, { amountToman: 50_000 }]);
    const login = await auth.verifyOtp(sale.customer.phone, '12345');
    const customer = await api()
      .get(`${base}/orders/me/${order.id}`)
      .auth(login.accessToken, { type: 'bearer' })
      .expect(200);
    expect(customer.body).toMatchObject({
      grandTotalToman: 104_000,
      items: [{ id: kept.id, quantity: 2, unitSalePriceToman: 52_000 }],
    });
    await api()
      .post(`${base}/orders/${order.id}/items/${kept.id}/removal`)
      .set('x-test-actor', 'intake-manager')
      .send({ ...dto, requestId: randomUUID() })
      .expect(409);
  });

  it('holds a site replacement for the exact supplemental bank receipt and settles real cash once', async () => {
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const product = await db.product.create({
      data: {
        name: 'Site balance fixture',
        slug: 'sof017-site-balance',
        status: 'ACTIVE',
        salePriceToman: 50_000,
        variants: { create: { sku: 'SOF017-SITE-BALANCE', weightGrams: 4 } },
      },
      include: { variants: true },
    });
    const replacementVariantId = product.variants[0].id;
    const stock = await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: replacementVariantId, onHand: 5 },
    });
    const site = await orders.createOrder(outsiderId, {
      items: [{ variantId: replacementVariantId, quantity: 1 }],
      shippingAddress: address,
      shippingCarrierId: carrierId,
    });
    const online = await payments.initiateOrderPayment(outsiderId, site.id, {
      idempotencyKey: randomUUID(),
    });
    await payments.verifyCallback(online.attemptId, online.attemptId);
    const old = await db.orderItem.findFirstOrThrow({ where: { orderId: site.id } });
    await orders.replaceOrderItem(site.id, old.id, actorId, {
      requestId: randomUUID(),
      reason: 'تغییر مدل و مبلغ تأییدشده',
      item: {
        source: 'CATALOG',
        variantId: replacementVariantId,
        quantity: 2,
        unitSalePriceToman: 55_000,
      },
    });
    expect(await db.order.findUniqueOrThrow({ where: { id: site.id } })).toMatchObject({
      orderNumber: site.orderNumber,
      status: 'PENDING_PAYMENT',
      grandTotalToman: site.grandTotalToman + 60_000,
      manualBalanceRequired: true,
    });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: stock.id } })).toMatchObject({
      onHand: 5,
      reserved: 2,
    });
    await expect(
      payments.initiateOrderPayment(outsiderId, site.id, {
        idempotencyKey: randomUUID(),
      }),
    ).rejects.toMatchObject({ status: 409 });
    await expect(orders.cancelMyOrder(outsiderId, site.id, {})).rejects.toMatchObject({
      status: 409,
    });
    await expect(
      new OrderExpirationService(db).expireOrder(site.id, new Date(Date.now() + 30 * 86400_000)),
    ).resolves.toBe(false);
    const record = (amount: string, key = randomUUID()) =>
      api()
        .post(`${base}/payments/orders/${site.id}/social-receipt/supplemental`)
        .set('x-test-actor', 'operator')
        .field('idempotencyKey', key)
        .field('accountId', bankId)
        .field('amountToman', amount)
        .attach('file', receiptImage, { filename: 'site.jpg', contentType: 'image/jpeg' });
    await record('59000').expect(400);
    await record('61000').expect(400);
    const { body: rejected } = await record('60000').expect(201);
    await api()
      .post(`${base}/payments/attempts/${rejected.attemptId}/receipt/reject`)
      .set('x-test-actor', 'approver')
      .send({ reason: 'رسید برای این واریز نیست' })
      .expect(201);

    const receiptKey = randomUUID();
    const { body: receipt } = await record('60000', receiptKey).expect(201);
    const confirmation = {
      accountId: bankId,
      amountToman: 60_000,
      receivedAt: new Date(Date.now() - 1_500).toISOString(),
      bankReference: 'SOF017-WEBSITE-BALANCE',
    };
    const confirm = () =>
      api()
        .post(`${base}/payments/attempts/${receipt.attemptId}/receipt/confirm`)
        .set('x-test-actor', 'approver')
        .send(confirmation);
    await confirm().expect(201);
    await confirm().expect(201);
    await record('60000', receiptKey).expect(201);
    expect(
      await db.payment.findUniqueOrThrow({
        where: { orderId: site.id },
        include: { refunds: true, attempts: { where: { status: 'VERIFIED' } } },
      }),
    ).toMatchObject({
      status: 'PAID',
      verifiedReceivedToman: site.grandTotalToman + 60_000,
      refunds: [],
      attempts: expect.arrayContaining([
        expect.objectContaining({ id: online.attemptId, amountToman: site.grandTotalToman }),
        expect.objectContaining({ id: receipt.attemptId, amountToman: 60_000 }),
      ]),
    });
    expect(await db.order.findUniqueOrThrow({ where: { id: site.id } })).toMatchObject({
      status: 'PAID',
      manualBalanceRequired: false,
    });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: stock.id } })).toMatchObject({
      onHand: 3,
      reserved: 0,
    });
    expect(
      await db.financeJournalEvent.count({
        where: { orderId: site.id, kind: 'SALE_RECOGNITION' },
      }),
    ).toBe(0);
  });

  it('restores sold stock once and reopens the same order with a cheaper manual replacement', async () => {
    const product = await db.product.create({
      data: {
        name: 'Stock replacement fixture',
        slug: 'sof017-replacement',
        status: 'ACTIVE',
        salePriceToman: 90_000,
        variants: { create: { sku: 'SOF017-R', weightGrams: 3 } },
      },
      include: { variants: true },
    });
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const inventory = await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: product.variants[0].id, onHand: 2 },
    });
    const order = payload('INSTAGRAM', {
      customer: { firstName: 'آزمون', lastName: 'جایگزینی', phone: '09122001519' },
      items: [{ source: 'CATALOG', variantId: product.variants[0].id, quantity: 1 }],
    });
    const { body: created } = await intake(order, 'intake-manager', {
      accountId: bankId,
      requestId: randomUUID(),
      amountToman: 90_000,
      receivedAt: new Date(Date.now() - 1_500).toISOString(),
      bankReference: 'SOF017-REPLACE',
    }).expect(201);
    expect((await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).onHand).toBe(1);
    await orders.cancelOrder(created.id, { reason: 'لغو قلم قبلی' }, actorId);
    expect((await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).onHand).toBe(2);

    const line = await db.orderItem.findFirstOrThrow({ where: { orderId: created.id } });
    const dto = {
      requestId: randomUUID(),
      reason: 'جایگزین ارزان‌تر',
      item: payload('BALE').items[0],
    };
    const first = await orders.replaceOrderItem(created.id, line.id, actorId, dto);
    const replay = await orders.replaceOrderItem(created.id, line.id, actorId, dto);
    expect(first.id).toBe(replay.id);
    expect(await db.order.findUniqueOrThrow({ where: { id: created.id } })).toMatchObject({
      status: 'PAID',
      grandTotalToman: dto.item.unitSalePriceToman,
      orderNumber: created.orderNumber,
    });
    expect(
      await db.paymentRefund.findFirst({
        where: { idempotencyKey: `replacement:${dto.requestId}` },
      }),
    ).toMatchObject({ amountToman: 20_000, status: 'PENDING' });
    expect((await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).onHand).toBe(2);
    expect(
      await db.inventoryMovement.count({
        where: { inventoryId: inventory.id, type: 'CANCELLATION' },
      }),
    ).toBe(1);
    await orders.cancelOrder(created.id, { reason: 'لغو سفارش پس از جایگزینی' }, actorId);
    expect(
      await db.paymentRefund.findMany({
        where: { payment: { orderId: created.id } },
        orderBy: { amountToman: 'asc' },
      }),
    ).toMatchObject([
      { amountToman: 20_000, status: 'PENDING' },
      { amountToman: 70_000, status: 'PENDING' },
      { amountToman: 90_000, status: 'CANCELLED' },
    ]);
    expect((await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).onHand).toBe(2);
  });

  it('holds a more expensive replacement until a supplemental receipt and queues only a physically received return', async () => {
    const product = await db.product.create({
      data: {
        name: 'More expensive fixture',
        slug: 'sof017-expensive',
        status: 'ACTIVE',
        salePriceToman: 60_000,
        variants: { create: { sku: 'SOF017-HIGH', weightGrams: 4 } },
      },
      include: { variants: true },
    });
    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const inventory = await db.inventory.create({
      data: { warehouseId: warehouse.id, variantId: product.variants[0].id, onHand: 5 },
    });
    const original = payload('TELEGRAM', {
      customer: { firstName: 'آزمون', lastName: 'مرجوعی واقعی', phone: '09122001520' },
    });
    const { body } = await intake(original, 'intake-manager', {
      accountId: bankId,
      requestId: randomUUID(),
      amountToman: 70_000,
      receivedAt: new Date(Date.now() - 1_500).toISOString(),
      bankReference: 'SOF017-BEFORE-HIGH',
    }).expect(201);
    await api()
      .patch(base + '/operations/orders/completion/supply')
      .set('x-test-actor', 'intake-manager')
      .send({ entries: [{ orderId: body.id, revision: 0 }] })
      .expect(200, { changed: 1 });
    const line = await db.orderItem.findFirstOrThrow({ where: { orderId: body.id } });
    await orders.replaceOrderItem(body.id, line.id, actorId, {
      requestId: randomUUID(),
      reason: 'دو عدد کالای کاتالوگی',
      item: {
        source: 'CATALOG',
        variantId: product.variants[0].id,
        quantity: 2,
      },
    });
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).toMatchObject({
      onHand: 5,
      reserved: 2,
    });
    expect(await db.order.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({
      status: 'PENDING_PAYMENT',
      grandTotalToman: 120_000,
      supplyCompletedAt: null,
      supplyCompletedById: null,
      supplyRevision: 2,
    });
    const receipt = await api()
      .post(base + '/payments/orders/' + body.id + '/social-receipt/supplemental')
      .set('x-test-actor', 'operator')
      .field('idempotencyKey', randomUUID())
      .field('accountId', bankId)
      .field('amountToman', '50000')
      .attach('file', receiptImage, { filename: 'test.jpg', contentType: 'image/jpeg' })
      .expect(201);
    await api()
      .post(base + '/payments/attempts/' + receipt.body.attemptId + '/receipt/confirm')
      .set('x-test-actor', 'approver')
      .send({
        accountId: bankId,
        amountToman: 50_000,
        receivedAt: new Date(Date.now() - 1_500).toISOString(),
        bankReference: 'SOF017-AFTER-HIGH',
      })
      .expect(201);
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).toMatchObject({
      onHand: 3,
      reserved: 0,
    });

    const shipment = await db.shipment.create({
      data: {
        orderId: body.id,
        provider: 'fixture-tracking',
        providerServiceCode: 'post',
        providerShipmentId: randomUUID(),
        providerCreationState: 'CREATED',
        status: 'IN_TRANSIT',
        shippingCostToman: 0,
        totalWeightGrams: '8',
        shippedAt: new Date(),
      },
    });
    const failure = jest
      .spyOn(journal, 'post')
      .mockRejectedValueOnce(new Error('fixture posting failure'));
    try {
      await expect(shipping.syncTracking(body.id)).rejects.toThrow('fixture posting failure');
    } finally {
      failure.mockRestore();
    }
    expect(await db.shipment.findUniqueOrThrow({ where: { id: shipment.id } })).toMatchObject({
      status: 'IN_TRANSIT',
      deliveredAt: null,
    });
    expect(await db.order.findUniqueOrThrow({ where: { id: body.id } })).toMatchObject({
      status: 'PAID',
      deliveredAt: null,
    });
    expect(
      await db.financeJournalEvent.count({
        where: { orderId: body.id, kind: 'SALE_RECOGNITION' },
      }),
    ).toBe(0);
    const delivered = await shipping.syncTracking(body.id);
    await shipping.syncTracking(body.id);
    expect(
      await db.financeJournalEvent.findMany({
        where: { orderId: body.id, kind: 'SALE_RECOGNITION' },
      }),
    ).toMatchObject([
      {
        effectiveAt: delivered.deliveredAt,
        totalToman: 120_000n,
        actorId: null,
      },
    ]);
    const returns = new OrderReturnsService(db);
    const requested = await returns.create(body.id, actorId, {
      items: [{ orderItemId: line.id, quantity: 1 }],
    });
    expect(await db.paymentRefund.count({ where: { orderReturnId: requested.id } })).toBe(0);
    const data = {
      items: [{ returnItemId: requested.items[0].id, disposition: 'RESTOCK' as const }],
    };
    await Promise.all([
      returns.receive(requested.id, actorId, data),
      returns.receive(requested.id, actorId, data),
    ]);
    expect(
      await db.paymentRefund.findMany({ where: { orderReturnId: requested.id } }),
    ).toMatchObject([{ status: 'PENDING', amountToman: 60_000 }]);
    expect(await db.inventory.findUniqueOrThrow({ where: { id: inventory.id } })).toMatchObject({
      onHand: 4,
      reserved: 0,
    });
  });
  describe('SOF-045 dedicated stock through shared orders', () => {
    const originalGate = process.env.HAMIDIAN_SOF_DEDICATED_STOCK;
    beforeEach(() => {
      process.env.HAMIDIAN_SOF_DEDICATED_STOCK = 'true';
    });
    afterEach(() => {
      if (originalGate === undefined) delete process.env.HAMIDIAN_SOF_DEDICATED_STOCK;
      else process.env.HAMIDIAN_SOF_DEDICATED_STOCK = originalGate;
    });

    async function fixture(
      name: string,
      legacy: number,
      lots: Array<{
        quantity: number;
        cost: bigint | null;
        held?: boolean;
        purity?: number;
      }>,
    ) {
      const product = await db.product.create({
        data: {
          name,
          slug: name.toLowerCase(),
          status: 'ACTIVE',
          salePriceToman: 50_000,
          suppliers: { create: { supplierId, isPreferred: true } },
          variants: { create: { sku: name, weightGrams: '4', supplyPreference: 'DEDICATED' } },
        },
        include: { variants: true },
      });
      const { id } = product.variants[0];
      const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
      const physical = await db.inventory.create({
        data: { warehouseId: warehouse.id, variantId: id, onHand: legacy },
      });
      const created = [];
      for (const { quantity, cost, held, purity } of lots) {
        created.push(
          await db.inventoryDedicatedLot.create({
            data: {
              inventoryId: physical.id,
              id: randomUUID(),
              quantity,
              weightGrams: String(quantity * 4),
              purchaseCostToman: cost,
              purityPermille: purity ?? 925,
              disposition: held ? 'HELD' : 'AVAILABLE',
            },
          }),
        );
      }
      return { variantId: id, inventoryId: physical.id, lots: created };
    }

    const website = (v: string, quantity = 1) =>
      orders.createOrder(outsiderId, {
        items: [{ variantId: v, quantity }],
        shippingAddress: address,
        shippingCarrierId: carrierId,
      });
    const social = (v: string, channel: CreateSocialOrderDto['channel'], quantity = 1) =>
      payload(channel, {
        items: [{ source: 'CATALOG', variantId: v, quantity }],
      });
    const line = (orderId: string) => db.orderItem.findFirstOrThrow({ where: { orderId } });
    const confirmWebsite = async (orderId: string) => {
      const { attemptId } = await payments.initiateOrderPayment(outsiderId, orderId, {
        idempotencyKey: randomUUID(),
      });
      await payments.verifyCallback(attemptId, attemptId);
      return attemptId;
    };

    it('reserves the last ready unit once across site and social, preserves held stock, and uses the external fallback', async () => {
      const stock = await fixture('SOF045-RACE', 1, [
        { quantity: 1, cost: 300n },
        { quantity: 3, cost: null, held: true },
      ]);
      const [site, instagram] = await Promise.all([
        website(stock.variantId),
        orders.createSocialOrder(actorId, social(stock.variantId, 'INSTAGRAM')),
      ]);
      const lines = await Promise.all([line(site.id), line(instagram.id)]);
      expect(lines.map(({ stockSource }) => stockSource).sort()).toEqual(['DEDICATED', 'SUPPLIER']);
      const owned = lines.find(({ stockSource }) => stockSource === 'DEDICATED')!;
      expect(owned.supplierIdSnapshot).toBeNull();
      expect(lines.find(({ stockSource }) => stockSource === 'SUPPLIER')?.supplierIdSnapshot).toBe(
        supplierId,
      );
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
      ).toMatchObject({ quantity: 1, reserved: 1 });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[1].id } }),
      ).toMatchObject({ quantity: 3, reserved: 0 });
      await expect(website(stock.variantId)).rejects.toThrow('موجودی آزاد');
      const publicSite = await orders.getMyOrder(outsiderId, site.id);
      expect(publicSite.items[0]).not.toHaveProperty('stockSource');
      expect(publicSite.items[0]).not.toHaveProperty('stockSupplierSnapshot');
      await orders.cancelOrder(site.id, { reason: 'لغو آزمایشی سایت' }, actorId);
      await orders.cancelOrder(site.id, { reason: 'تکرار لغو آزمایشی سایت' }, actorId);
      const expire = new OrderExpirationService(db);
      const after = new Date(Date.now() + 86_400_000);
      expect(await expire.expireOrder(instagram.id, after)).toBe(true);
      expect(await expire.expireOrder(instagram.id, after)).toBe(false);
      expect(
        await db.inventory.findUniqueOrThrow({ where: { id: stock.inventoryId } }),
      ).toMatchObject({ onHand: 1, reserved: 0 });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
      ).toMatchObject({ quantity: 1, reserved: 0 });
      expect(
        await db.orderDedicatedStockAllocation.count({
          where: { orderItemId: owned.id, state: 'RELEASED' },
        }),
      ).toBe(1);
    });

    it('SOF-047 reconciles a dedicated sale and partial restock with fund metal and the actual supplier payment', async () => {
      const stock = await fixture('SOF045-WEIGHTED', 2, [
        { quantity: 2, cost: 2000n },
        { quantity: 2, cost: 6000n },
      ]);
      const day = asTehranDay(new Date());
      const accounting = new PeriodAccountingService(db, journal);
      const range = { from: day, to: day };
      const baseline = await accounting.report(range);
      const actor: AuthenticatedPrincipal = {
        userId: actorId,
        phone: '+989122001401',
        sessionId: randomUUID(),
        roleCodes: ['MANAGER'],
        permissionCodes: ['finance.record', 'finance.accounts.select'],
      };
      const fund = await db.financeFund.create({
        data: {
          id: randomUUID(),
          name: 'SOF-047 metal reserve',
          allocationMode: 'MANUAL',
          createdById: actorId,
        },
      });
      const deposit = {
        id: randomUUID(),
        day,
        kind: 'DEPOSIT' as const,
        asset: 'SILVER_925' as const,
        quantity: '8',
        purchaseToman: '12000',
        accountId: bankId,
      };
      const purchase = {
        id: randomUUID(),
        supplierId,
        paidDay: day,
        amountToman: '8000',
        nature: 'INVENTORY' as const,
        accountId: bankId,
      };
      const fundMovements = new FundMovementsService(db, journal, new FinanceDocumentsService(db));
      const supplierTransfers = new SupplierTransfersService(db, journal);
      const saveDeposit = () => fundMovements.record(fund.id, deposit, actor, []);
      const savePurchase = () => supplierTransfers.create(purchase, actor);
      const [postedDeposit, replayedDeposit] = await Promise.all([saveDeposit(), saveDeposit()]);
      expect(postedDeposit.journalId).toBeTruthy();
      expect(replayedDeposit.journalId).toBe(postedDeposit.journalId);
      await Promise.all([savePurchase(), savePurchase()]);

      const funded = await accounting.report(range);
      expect(funded.total).toEqual(baseline.total);
      expect(funded.allocations).toEqual(baseline.allocations);
      expect(BigInt(funded.cashOutToman) - BigInt(baseline.cashOutToman)).toBe(20000n);

      const order = await website(stock.variantId, 2);
      const item = await line(order.id);
      expect(
        (
          await db.orderDedicatedStockAllocation.aggregate({
            where: { orderItemId: item.id },
            _sum: { costToman: true },
          })
        )._sum.costToman,
      ).toBe(4000n);
      const attempt = await confirmWebsite(order.id);
      await payments.verifyCallback(attempt, attempt);
      expect(
        await db.inventory.findUniqueOrThrow({ where: { id: stock.inventoryId } }),
      ).toMatchObject({ onHand: 2, reserved: 0 });
      await db.shipment.create({
        data: {
          orderId: order.id,
          provider: 'fixture-tracking',
          providerServiceCode: 'post',
          providerShipmentId: randomUUID(),
          providerCreationState: 'CREATED',
          status: 'IN_TRANSIT',
          shippingCostToman: 0,
          totalWeightGrams: '8',
          shippedAt: new Date(),
        },
      });
      await shipping.syncTracking(order.id);
      await shipping.syncTracking(order.id);
      expect(
        await db.financeJournalEvent.findMany({
          where: { orderId: order.id, kind: 'COST_OF_SALES' },
        }),
      ).toMatchObject([{ totalToman: 4000n, sourceNamespace: 'order.dedicated-cost' }]);
      const returns = new OrderReturnsService(db, undefined, new SaleRecognitionService(journal));
      const requested = await returns.create(order.id, actorId, {
        items: [{ orderItemId: item.id, quantity: 1 }],
      });
      const receive = {
        items: [{ returnItemId: requested.items[0].id, disposition: 'RESTOCK' as const }],
      };
      await Promise.all([
        returns.receive(requested.id, actorId, receive),
        returns.receive(requested.id, actorId, receive),
      ]);
      expect(
        await db.financeJournalEvent.findMany({
          where: { orderId: order.id, sourceNamespace: 'order.dedicated-restock' },
        }),
      ).toMatchObject([{ totalToman: 2000n }]);
      const lots = await db.inventoryDedicatedLot.findMany({
        where: { inventoryId: stock.inventoryId },
      });
      expect(lots.reduce((sum, lot) => sum + lot.quantity, 0)).toBe(3);
      expect(lots.reduce((sum, lot) => sum + (lot.purchaseCostToman ?? 0n), 0n)).toBe(6000n);
      const report = await accounting.report(range);
      expect(report.allocations).toContainEqual(
        expect.objectContaining({
          source: 'DEDICATED_INVENTORY',
          channel: 'WEBSITE',
          amountToman: '2000',
        }),
      );
      const position = await db.financeFundPosition.findUniqueOrThrow({
        where: { fundId_asset: { fundId: fund.id, asset: 'SILVER_925' } },
      });
      expect(position.quantity.toFixed()).toBe('8');
      expect(position.costBasisToman).toBe(12000n);

      const events = await db.financeJournalEvent.findMany({
        where: {
          OR: [
            { sourceId: { in: [deposit.id, purchase.id] } },
            {
              orderId: order.id,
              sourceNamespace: { in: ['order.dedicated-cost', 'order.dedicated-restock'] },
            },
          ],
        },
        include: { postings: true },
      });
      expect(events).toHaveLength(4);
      const signed = ({ side, amountToman }: (typeof events)[number]['postings'][number]) =>
        side === 'DEBIT' ? amountToman : -amountToman;
      for (const { postings } of events) {
        expect(postings.reduce((total, posting) => total + signed(posting), 0n)).toBe(0n);
      }
      const net = (accountRef: string) =>
        events
          .flatMap(({ postings }) => postings)
          .filter((posting) => posting.accountRef === accountRef)
          .reduce((total, posting) => total + signed(posting), 0n);
      expect(net('supplier:inventory-clearing') + net('asset:dedicated-inventory')).toBe(6000n);
      expect(net('cost:dedicated-inventory')).toBe(2000n);
      expect(net(`asset:fund:${fund.id}:silver_925`)).toBe(12000n);
      expect(net(`finance-account:${bankId}`)).toBe(-20000n);
    });

    it('switches source only with permission, keeps history and only reserves the chosen replacement', async () => {
      const first = await fixture('SOF045-SWITCH', 4, [{ quantity: 2, cost: null }]);
      const second = await fixture('SOF045-REPLACE', 0, [{ quantity: 1, cost: 250n }]);
      const order = await orders.createSocialOrder(actorId, social(first.variantId, 'WHATSAPP'));
      const item = await line(order.id);
      const path = base + '/orders/' + order.id + '/items/' + item.id + '/stock-source';
      const change = {
        requestId: randomUUID(),
        expectedSource: 'DEDICATED',
        source: 'SUPPLIER',
        reason: 'تغییر منبع ثبت‌شده',
      };
      await api().post(path).set('x-test-actor', 'supply-staff').send(change).expect(403);
      await api()
        .post(path)
        .set('x-test-actor', 'stock-manager')
        .send(change)
        .expect(201, { source: 'SUPPLIER' });
      await api()
        .post(path)
        .set('x-test-actor', 'stock-manager')
        .send(change)
        .expect(201, { source: 'SUPPLIER' });
      expect(
        await db.orderItemReplacement.count({
          where: { id: change.requestId, kind: 'STOCK_SOURCE' },
        }),
      ).toBe(1);
      expect(await line(order.id)).toMatchObject({
        stockSource: 'SUPPLIER',
        supplierIdSnapshot: supplierId,
      });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: first.lots[0].id } }),
      ).toMatchObject({ reserved: 0 });
      await orders.replaceOrderItem(order.id, item.id, actorId, {
        requestId: randomUUID(),
        reason: 'تغییر تنوع طبق درخواست مشتری',
        item: { source: 'CATALOG', variantId: second.variantId, quantity: 1 },
      });
      expect(
        await db.inventory.findUniqueOrThrow({ where: { id: first.inventoryId } }),
      ).toMatchObject({ reserved: 0, onHand: 4 });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: second.lots[0].id } }),
      ).toMatchObject({ reserved: 1, quantity: 1 });
      expect(await line(order.id)).toMatchObject({
        stockSource: 'DEDICATED',
        variantId: second.variantId,
        supplierIdSnapshot: null,
      });
    });

    it.each(['TELEGRAM', 'BALE'] as const)(
      'keeps reservations through partial cash and consumes dedicated stock only at full payment on %s',
      async (channel) => {
        const stock = await fixture('SOF045-PAY-' + channel, 0, [{ quantity: 1, cost: null }]);
        const { body } = await intake(social(stock.variantId, channel), 'intake-manager', {
          accountId: bankId,
          requestId: randomUUID(),
          amountToman: 13_000,
          receivedAt: new Date(Date.now() - 1500).toISOString(),
          bankReference: 'SOF045-DEPOSIT-' + channel,
        }).expect(201);
        expect(body).toMatchObject({ status: 'PENDING_PAYMENT', balanceToman: 37_000 });
        expect(
          await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
        ).toMatchObject({ reserved: 1, quantity: 1 });
        const payment = await api()
          .post(base + '/payments/orders/' + body.id + '/social-receipt/supplemental')
          .set('x-test-actor', 'operator')
          .field('idempotencyKey', randomUUID())
          .field('accountId', bankId)
          .field('amountToman', '37000')
          .attach('file', receiptImage, { filename: 'fixture.jpg', contentType: 'image/jpeg' })
          .expect(201);
        const receivedAt = new Date(Date.now() - 1500).toISOString();
        const confirm = () =>
          api()
            .post(base + '/payments/attempts/' + payment.body.attemptId + '/receipt/confirm')
            .set('x-test-actor', 'approver')
            .send({
              accountId: bankId,
              amountToman: 37000,
              receivedAt,
              bankReference: 'SOF045-COMPLETE-' + channel,
            });
        await confirm().expect(201);
        await confirm().expect(201);
        expect(
          await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
        ).toMatchObject({ reserved: 0, quantity: 0 });
        expect(await db.supplierPayable.count({ where: { orderId: body.id } })).toBe(0);
        expect(
          await db.inventoryMovement.count({
            where: { referenceId: body.id, referenceType: 'DEDICATED_ORDER', type: 'SALE' },
          }),
        ).toBe(1);
      },
    );

    it('recovers an expired site payment from the originally released lot only while it is free', async () => {
      const stock = await fixture('SOF045-LATE', 0, [{ quantity: 1, cost: 430n }]);
      const expirer = new OrderExpirationService(db);
      const expires = new Date(Date.now() + 86_400_000);
      const older = await website(stock.variantId);
      const start = await payments.initiateOrderPayment(outsiderId, older.id, {
        idempotencyKey: randomUUID(),
      });
      expect(await expirer.expireOrder(older.id, expires)).toBe(true);
      const rival = await orders.createSocialOrder(actorId, social(stock.variantId, 'BALE'));
      const outcome = await payments.verifyCallback(start.attemptId, start.attemptId);
      expect(outcome).toMatchObject({ success: true, reconciliationRequired: true });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
      ).toMatchObject({ quantity: 1, reserved: 1 });
      await orders.cancelOrder(rival.id, { reason: 'لغو رزرو آزمایشی رقیب' }, actorId);

      const next = await website(stock.variantId);
      const nextPayment = await payments.initiateOrderPayment(outsiderId, next.id, {
        idempotencyKey: randomUUID(),
      });
      expect(await expirer.expireOrder(next.id, expires)).toBe(true);
      const recovered = await payments.verifyCallback(nextPayment.attemptId, nextPayment.attemptId);
      expect(recovered).toMatchObject({ success: true });
      expect(await db.order.findUniqueOrThrow({ where: { id: next.id } })).toMatchObject({
        status: 'PAID',
      });
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
      ).toMatchObject({ quantity: 0, reserved: 0 });
    });

    it('restores a paid order once even after the rollout setting is switched off', async () => {
      const stock = await fixture('SOF045-PAID-CANCEL', 0, [{ quantity: 1, cost: 900n }]);
      const order = await website(stock.variantId);
      await confirmWebsite(order.id);
      process.env.HAMIDIAN_SOF_DEDICATED_STOCK = 'false';
      await orders.cancelOrder(order.id, { reason: 'لغو سفارش تسویه‌شده' }, actorId);
      await orders.cancelOrder(order.id, { reason: 'بازپخش لغو سفارش' }, actorId);
      expect(
        await db.inventoryDedicatedLot.findUniqueOrThrow({ where: { id: stock.lots[0].id } }),
      ).toMatchObject({ quantity: 1, reserved: 0, purchaseCostToman: 900n });
      expect(
        await db.inventoryMovement.count({
          where: { referenceId: order.id, type: 'CANCELLATION' },
        }),
      ).toBe(1);
    });
  });

  it('uses the latest eligible catalog revision for old invoices and freezes fineness for new and replaced lines', async () => {
    const attributeCode = 'silver-fineness';
    const silver = await db.category.create({
      data: { name: 'نقره آزمایشی', slug: 'hg026-silver' },
    });
    const child = await db.category.create({
      data: { name: 'فرزند دسته نقره', slug: 'hg026-silver-child', parentId: silver.id },
    });
    const excluded = await db.category.create({
      data: { name: 'دستهٔ مستثنی', slug: 'hg026-excluded', parentId: silver.id },
    });
    await db.catalogAttributeVersion.create({
      data: {
        attributeCode,
        version: 2,
        label: 'عیار نقره',
        kind: 'NUMBER',
        unit: 'PER_MILLE',
        source: 'MANUAL',
        categoryIds: [silver.id],
        excludedCategoryIds: [excluded.id],
        options: [],
        legacyMappings: [],
      },
    });
    await db.catalogAttributeDefinition.update({
      where: { code: attributeCode },
      data: { currentVersion: 2 },
    });

    async function productFixture(
      name: string,
      categoryId?: string,
      kind: 'JEWELRY' | 'WATCH' = 'JEWELRY',
    ) {
      return db.product.create({
        data: {
          name,
          slug: name,
          kind,
          status: 'ACTIVE',
          salePriceToman: 50_000,
          categories: categoryId ? { create: { categoryId } } : undefined,
          variants: { create: { sku: name, weightGrams: '5' } },
        },
        include: { variants: true },
      });
    }
    const [main, noFineness, wrongUnit, wrongValue, cleared, nonSilver, watch] = await Promise.all([
      productFixture('hg026-main', child.id),
      productFixture('hg026-unknown', child.id),
      productFixture('hg026-unit', child.id),
      productFixture('hg026-value', child.id),
      productFixture('hg026-cleared', child.id),
      productFixture('hg026-non-silver', excluded.id),
      productFixture('hg026-watch', child.id, 'WATCH'),
    ]);
    const unitValue = (number: number, unit = 'PER_MILLE') => ({ number, unit });
    const revision = (
      productId: string,
      revision: number,
      value: Prisma.InputJsonValue | typeof Prisma.DbNull,
      definitionVersion = 2,
    ) => ({ productId, revision, attributeCode, definitionVersion, value });
    await db.catalogProductAttributeValue.createMany({
      data: [
        revision(main.id, 1, unitValue(950), 1),
        revision(wrongUnit.id, 1, unitValue(925)),
        revision(wrongUnit.id, 2, unitValue(925, 'GRAM')),
        revision(wrongValue.id, 1, unitValue(925)),
        revision(wrongValue.id, 2, unitValue(1001)),
        revision(cleared.id, 1, unitValue(925)),
        revision(cleared.id, 2, Prisma.DbNull),
        revision(nonSilver.id, 1, unitValue(925)),
        revision(watch.id, 1, unitValue(925)),
      ],
    });
    const ids = [main, noFineness, wrongUnit, wrongValue, cleared, nonSilver, watch].map(
      ({ id }) => id,
    );
    expect(await readCatalogSilverFineness(db, ids)).toEqual(new Map([[main.id, 950]]));

    const warehouse = await db.warehouse.findFirstOrThrow({ where: { isDefault: true } });
    const mainVariantId = main.variants[0].id;
    const unknownVariantId = noFineness.variants[0].id;
    await db.inventory.createMany({
      data: [mainVariantId, unknownVariantId].map((id) => ({
        warehouseId: warehouse.id,
        variantId: id,
        onHand: 20,
      })),
    });
    const website = (id: string) =>
      orders.createOrder(outsiderId, {
        items: [{ variantId: id, quantity: 2 }],
        shippingAddress: address,
        shippingCarrierId: carrierId,
      });
    const site = await website(mainVariantId);
    const old = await website(mainVariantId);
    const unknown = await website(unknownVariantId);
    const social = await orders.createSocialOrder(
      actorId,
      payload('WHATSAPP', {
        items: [
          { source: 'CATALOG', variantId: mainVariantId, quantity: 2 },
          ...payload('WHATSAPP').items,
        ],
      }),
    );
    const item = (orderId: string, source: 'CATALOG' | 'MANUAL' = 'CATALOG') =>
      db.orderItem.findFirstOrThrow({ where: { orderId, source } });

    expect(await item(site.id)).toMatchObject({
      silverFinenessCaptured: true,
      silverFinenessPermilleSnapshot: 950,
    });
    expect(await item(social.id)).toMatchObject({
      silverFinenessCaptured: true,
      silverFinenessPermilleSnapshot: 950,
    });
    expect(await item(social.id, 'MANUAL')).toMatchObject({
      silverFinenessCaptured: true,
      silverFinenessPermilleSnapshot: null,
      variantId: null,
    });
    expect(await item(unknown.id)).toMatchObject({
      silverFinenessCaptured: true,
      silverFinenessPermilleSnapshot: null,
    });

    // Simulate the column defaults on a line placed before the migration.
    const oldLine = await item(old.id);
    await db.orderItem.update({
      where: { id: oldLine.id },
      data: { silverFinenessCaptured: false, silverFinenessPermilleSnapshot: null },
    });
    await db.catalogProductAttributeValue.createMany({
      data: [revision(main.id, 2, unitValue(999)), revision(noFineness.id, 1, unitValue(925))],
    });
    expect(await readCatalogSilverFineness(db, ids)).toEqual(
      new Map([
        [main.id, 999],
        [noFineness.id, 925],
      ]),
    );

    const printText = jest.spyOn(PDFDocument.prototype, 'text');
    try {
      const printed = async (test: HttpTest) => {
        printText.mockClear();
        const { body: pdf } = await readPdf(test)
          .expect(200)
          .expect('Content-Type', /application\/pdf/);
        expect(pdf.subarray(0, 5).toString()).toBe('%PDF-');
        return printText.mock.calls.map(([text]) => text).join('');
      };
      const adminInvoice = (id: string) =>
        api().get(`${base}/orders/${id}/invoice`).set('x-test-actor', 'finance');
      expect(
        await printed(
          api().get(`${base}/orders/me/${site.id}/invoice`).set('x-test-actor', outsiderId),
        ),
      ).toContain('۱۰.۲۷');
      expect(await printed(adminInvoice(social.id))).toContain('۱۰.۲۷');
      expect(await printed(adminInvoice(old.id))).toContain('۱۰.۸');
      expect(await printed(adminInvoice(unknown.id))).not.toContain('۹۲۵');

      const before = await item(site.id);
      await orders.replaceOrderItem(site.id, before.id, actorId, {
        requestId: randomUUID(),
        reason: 'ثبت تنوع جایگزین در آزمون عیار',
        item: {
          source: 'CATALOG',
          variantId: mainVariantId,
          quantity: 2,
          unitSalePriceToman: 50_000,
        },
      });
      expect(await item(site.id)).toMatchObject({
        silverFinenessCaptured: true,
        silverFinenessPermilleSnapshot: 999,
      });
      expect(await printed(adminInvoice(site.id))).toContain('۱۰.۸');

      await db.catalogProductAttributeValue.create({ data: revision(main.id, 3, Prisma.DbNull) });
      expect(await printed(adminInvoice(old.id))).not.toContain('۹۹۹');
      expect(await printed(adminInvoice(site.id))).toContain('۱۰.۸');
      expect(await item(old.id)).toMatchObject({
        silverFinenessCaptured: false,
        silverFinenessPermilleSnapshot: null,
        lineTotalToman: oldLine.lineTotalToman,
      });
    } finally {
      printText.mockRestore();
    }
  });
});
