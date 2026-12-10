import { ConfigService } from '@nestjs/config';
import { setTimeout as delay } from 'node:timers/promises';
import type { PrismaService } from '../src/infrastructure/database/prisma.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import type { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import {
  applyWatchSunset,
  previewWatchSunset,
  readWatchSunsetPreflight,
  type WatchSunsetManifest,
} from '../src/modules/catalog/watch-sunset-operation';
import { resolveVariantInventoryRequirements } from '../src/modules/inventory/variant-inventory-requirements';
import { NotificationOutboxWorker } from '../src/modules/notifications/notification-outbox.worker';
import { StockNotificationsService } from '../src/modules/notifications/stock-notifications.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { PaymentInitiationRecoveryResolution } from '../src/modules/payments/dto/resolve-payment-initiation-recovery.dto';
import { PaymentInitiationRecoveryPolicy } from '../src/modules/payments/payment-initiation-recovery-policy';
import { PaymentInitiationRecoveryService } from '../src/modules/payments/payment-initiation-recovery.service';
import { PaymentsService } from '../src/modules/payments/payments.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

const rehearsal = process.env.WATCH_SUNSET_REHEARSAL === '1' ? describe : describe.skip;

async function seed(db: PrismaService) {
  const now = new Date();
  const user = await db.user.create({ data: { phone: '+989120404004' } });
  const warehouse = await db.warehouse.create({ data: { code: 'WCS04', name: 'Rehearsal' } });
  const category = await db.category.create({ data: { name: 'ساعت', slug: 'watch' } });
  const silverCategory = await db.category.create({ data: { name: 'نقره', slug: 'silver' } });
  const brand = await db.brand.create({ data: { name: 'Casio', slug: 'casio' } });
  const silverBrand = await db.brand.create({ data: { name: 'Silver', slug: 'silver' } });
  const watch = await db.product.create({
    data: {
      name: 'ساعت',
      status: 'ACTIVE',
      slug: 'watch-with-taxonomy',
      brandId: brand.id,
      primaryCategoryId: category.id,
      variants: { create: { sku: 'WCS-WATCH' } },
    },
    include: { variants: true },
  });
  const watchWithoutTaxonomy = await db.product.create({
    data: {
      name: 'ساعت بدون دسته و برند',
      status: 'ACTIVE',
      slug: 'watch-without-taxonomy',
      variants: { create: { sku: 'WCS-IMPORTED-ONLY' } },
    },
    include: { variants: true },
  });
  const silver = await db.product.create({
    data: {
      name: 'آویز نقره طرح ساعت',
      status: 'ACTIVE',
      kind: 'JEWELRY',
      slug: 'silver-clock-pendant',
      brandId: silverBrand.id,
      primaryCategoryId: silverCategory.id,
      variants: { create: { sku: 'WCS-PENDANT' } },
    },
    include: { variants: true },
  });
  const watchVariant = watch.variants[0]!;
  const watchWithoutTaxonomyVariant = watchWithoutTaxonomy.variants[0]!;
  const silverVariant = silver.variants[0]!;

  async function sourceFixture(hostname: string, adapterKey: string, productId: string) {
    const supplier = await db.supplier.create({ data: { code: adapterKey, name: hostname } });
    const source = await db.supplierSource.create({
      data: {
        supplierId: supplier.id,
        hostname,
        name: hostname,
        adapterKey,
        baseUrl: `https://${hostname}/`,
        crawlerType: 'CUSTOM_ADAPTER',
      },
    });
    const categoryRecord = await db.supplierSourceCategory.create({
      data: {
        supplierSourceId: source.id,
        externalKey: '01',
        name: hostname,
        url: source.baseUrl,
        lastSeenAt: now,
        catalogCategoryId: hostname === 'saatyek.com' ? category.id : silverCategory.id,
      },
    });
    const completed = await db.supplierCrawlRun.create({
      data: {
        supplierSourceId: source.id,
        scope: 'CATALOG',
        status: 'SUCCEEDED',
        targetUrl: source.baseUrl,
      },
    });
    const schedule = await db.supplierCrawlSchedule.create({
      data: {
        supplierSourceId: source.id,
        categoryIds: [categoryRecord.id],
        isEnabled: true,
        nextRunAt: now,
      },
    });
    const queued = await db.supplierCrawlRun.create({
      data: {
        supplierSourceId: source.id,
        scheduleId: schedule.id,
        scope: 'CATALOG',
        targetUrl: source.baseUrl,
      },
    });
    function draftData(key: string) {
      return {
        supplierSourceId: source.id,
        crawlRunId: completed.id,
        sourceCategoryId: categoryRecord.id,
        sourceProductKey: key,
        sourceUrl: source.baseUrl + key,
        title: 'عنوان پیش‌نویس',
        attributes: [],
        imageUrls: [],
        rawPayload: {},
        lastCrawledAt: now,
      };
    }
    const imported = await db.supplierProductImportDraft.create({
      data: { ...draftData('first'), productId, status: 'IMPORTED', importedAt: now },
    });
    const pending = await db.supplierProductImportDraft.create({ data: draftData('pending') });
    return {
      supplier,
      source,
      categoryRecord,
      completed,
      queued,
      schedule,
      imported,
      pending,
      draftData,
    };
  }

  const saatyek = await sourceFixture('saatyek.com', 'saatyek-watch', watch.id);
  const bsj = await sourceFixture('bsjsilver.com', 'bsj-silver', silver.id);
  const secondImport = await db.supplierProductImportDraft.create({
    data: {
      ...saatyek.draftData('second'),
      productId: watchWithoutTaxonomy.id,
      status: 'IMPORTED',
      importedAt: now,
    },
  });
  const sourceChange = await db.supplierProductSourceChange.create({
    data: {
      draftId: saatyek.imported.id,
      crawlRunId: saatyek.completed.id,
      type: 'PRICE',
      newValue: '123',
    },
  });
  const site = await db.siteSettings.create({
    data: {
      headerCategoryIds: [category.id, silverCategory.id],
      announcementMessage: 'پیام فروشگاه',
    },
  });
  const silverPlacements = {
    category: await db.homepageFeaturedCategory.create({
      data: { categoryId: silverCategory.id, priority: 2 },
    }),
    brand: await db.homepageFeaturedBrand.create({
      data: { brandId: silverBrand.id, priority: 2 },
    }),
    product: await db.homepagePopularProduct.create({
      data: { productId: silver.id, priority: 2 },
    }),
  };
  await db.homepageFeaturedCategory.create({ data: { categoryId: category.id, priority: 1 } });
  await db.homepageFeaturedBrand.create({ data: { brandId: brand.id, priority: 1 } });
  await db.homepagePopularProduct.create({ data: { productId: watch.id, priority: 1 } });
  const redirect = await db.seoRedirect.create({
    data: {
      sourcePath: '/products/old-watch',
      destinationPath: '/products/watch-with-taxonomy',
      entityType: 'PRODUCT',
      entityId: watch.id,
    },
  });
  const watchNotice = await db.stockNotificationSubscription.create({
    data: { userId: user.id, productId: watch.id, variantId: watchVariant.id },
  });
  const waitingNotice = await db.stockNotificationSubscription.create({
    data: { userId: user.id, productId: watchWithoutTaxonomy.id },
  });
  const silverNotice = await db.stockNotificationSubscription.create({
    data: { userId: user.id, productId: silver.id },
  });
  const inventory = await db.inventory.create({
    data: { warehouseId: warehouse.id, variantId: watchVariant.id, onHand: 3 },
  });
  const watchEvent = await db.notificationOutboxEvent.findUniqueOrThrow({
    where: { deduplicationKey: `stock-available:${watchNotice.id}` },
  });
  const movement = await db.inventoryMovement.create({
    data: {
      inventoryId: inventory.id,
      type: 'ADJUSTMENT',
      onHandDelta: 3,
      onHandAfter: 3,
      reservedAfter: 0,
    },
  });
  const snapshot = {
    productNameSnapshot: 'نام قدیمی ساعت',
    skuSnapshot: 'WCS-WATCH',
    quantity: 1,
    unitSalePriceToman: 100_000,
    lineTotalToman: 100_000,
  };
  const order = await db.order.create({
    data: {
      orderNumber: 'WCS04-PAID',
      userId: user.id,
      warehouseId: warehouse.id,
      createdAt: new Date(now.getTime() - 1_000),
      status: 'PAID',
      paidAt: now,
      merchandiseTotalToman: 100_000,
      grandTotalToman: 100_000,
      reservationExpiresAt: now,
      payment: {
        create: {
          status: 'PAID',
          paidAt: now,
          amountToman: 100_000,
          attempts: {
            create: {
              idempotencyKey: 'wcs04-verified',
              provider: 'TEST',
              status: 'VERIFIED',
              amountToman: 100_000,
              authority: 'wcs04-test-authority',
              paymentUrl: 'https://gateway.example.test/verify',
              providerReference: 'wcs04-test-reference',
              verifiedAt: now,
              createdAt: new Date(now.getTime() - 500),
            },
          },
        },
      },
      items: { create: { variantId: watchVariant.id, ...snapshot } },
    },
    include: { items: true, payment: { include: { attempts: true } } },
  });
  const manifest = {
    sourceId: saatyek.source.id,
    productIds: [watch.id, watchWithoutTaxonomy.id],
    variantIds: [watchVariant.id, watchWithoutTaxonomyVariant.id],
    categoryIds: [category.id],
    brandIds: [brand.id],
    sourceCategoryIds: [saatyek.categoryRecord.id],
  } satisfies WatchSunsetManifest;
  return {
    manifest,
    saatyek,
    bsj,
    secondImport,
    sourceChange,
    site,
    silverPlacements,
    watch,
    watchWithoutTaxonomy,
    silver,
    watchVariant,
    silverVariant,
    category,
    brand,
    warehouse,
    user,
    inventory,
    movement,
    order,
    snapshot,
    redirect,
    watchNotice,
    waitingNotice,
    silverNotice,
    watchEvent,
  };
}

rehearsal('WCS-04 watch sunset rehearsal', () => {
  beforeAll(() => {
    const dbUrl = new URL(process.env.DATABASE_URL ?? '');
    if (!['127.0.0.1', '[::1]'].includes(dbUrl.hostname) || dbUrl.searchParams.has('host')) {
      throw new Error('Run this rehearsal on an isolated PostgreSQL instance bound to loopback.');
    }
  });

  it('applies the reviewed scope, keeps history, and runs again without writes', async () => {
    const { db, close } = await createIsolatedTestDatabase();
    try {
      const f = await seed(db);
      const incomingRedirect = await db.seoRedirect.create({
        data: {
          sourcePath: '/products/another-alias',
          destinationPath: f.redirect.destinationPath,
          entityType: 'PRODUCT',
          entityId: f.silver.id,
        },
      });
      const preview = await previewWatchSunset(db, f.manifest);
      expect(preview).toMatchObject({
        blockers: [],
        alreadyApplied: false,
        redirects: expect.arrayContaining([expect.objectContaining({ id: f.redirect.id })]),
      });
      const preflight = await readWatchSunsetPreflight(db, f.saatyek.source.id);
      expect(preflight).toMatchObject({
        manifest: {
          ...f.manifest,
          productIds: [...f.manifest.productIds].sort(),
          variantIds: [...f.manifest.variantIds].sort(),
        },
        fingerprint: preview.fingerprint,
        blockers: [],
        urls: expect.arrayContaining([
          expect.objectContaining({ path: '/products/watch-without-taxonomy', published: true }),
          expect.objectContaining({ path: '/categories/watch', published: true }),
          expect.objectContaining({ path: '/brands/casio', published: true }),
        ]),
        redirects: expect.arrayContaining([
          expect.objectContaining({ id: f.redirect.id }),
          expect.objectContaining({ id: incomingRedirect.id, entityId: f.silver.id }),
        ]),
        ordersByStatus: { PAID: 1 },
        inventory: { rows: 1, onHand: 3, reserved: 0, movements: 1 },
        bsjSources: [expect.objectContaining({ id: f.bsj.source.id, isActive: true })],
      });
      await expect(readWatchSunsetPreflight(db, f.bsj.source.id)).rejects.toThrow(
        'SOURCE_IDENTITY_MISMATCH',
      );
      expect(
        await previewWatchSunset(db, {
          ...f.manifest,
          productIds: [...f.manifest.productIds].reverse(),
        }),
      ).toEqual(preview);
      await expect(
        db.product.findUnique({ where: { id: f.watch.id }, include: { variants: true } }),
      ).resolves.toEqual(f.watch);

      await expect(applyWatchSunset(db, f.manifest, preview.fingerprint)).resolves.toEqual({
        outcome: 'applied',
        stockNotices: { cancelledSubscriptions: 2, skippedEvents: 1 },
      });
      const retiredSource = await db.supplierSource.findUniqueOrThrow({
        where: { id: f.saatyek.source.id },
      });
      expect(retiredSource).toMatchObject({ isActive: false, deletedAt: expect.any(Date) });
      await expect(
        db.supplier.findUnique({ where: { id: f.saatyek.supplier.id } }),
      ).resolves.toEqual(f.saatyek.supplier);
      await expect(
        db.supplierCrawlSchedule.findUnique({ where: { id: f.saatyek.schedule.id } }),
      ).resolves.toMatchObject({
        isEnabled: false,
        nextRunAt: null,
        categoryIds: f.saatyek.schedule.categoryIds,
      });
      await expect(
        db.supplierCrawlRun.findUnique({ where: { id: f.saatyek.queued.id } }),
      ).resolves.toMatchObject({ status: 'CANCELLED', finishedAt: expect.any(Date) });
      await expect(
        db.supplierCrawlRun.findUnique({ where: { id: f.saatyek.completed.id } }),
      ).resolves.toEqual(f.saatyek.completed);
      await expect(
        db.supplierSourceCategory.findUnique({ where: { id: f.saatyek.categoryRecord.id } }),
      ).resolves.toMatchObject({ isActive: false, catalogCategoryId: f.category.id });

      for (const product of [f.watch, f.watchWithoutTaxonomy]) {
        await expect(
          db.product.findUnique({ where: { id: product.id }, include: { variants: true } }),
        ).resolves.toMatchObject({
          status: 'ARCHIVED',
          kind: 'WATCH',
          deletedAt: null,
          variants: [{ id: product.variants[0]!.id, isActive: false, deletedAt: null }],
        });
      }
      await expect(db.category.findUnique({ where: { id: f.category.id } })).resolves.toMatchObject(
        { isActive: false },
      );
      await expect(db.brand.findUnique({ where: { id: f.brand.id } })).resolves.toMatchObject({
        isActive: false,
      });
      await expect(db.siteSettings.findUnique({ where: { id: 'site' } })).resolves.toMatchObject({
        headerCategoryIds: [f.silverPlacements.category.categoryId],
        announcementMessage: f.site.announcementMessage,
      });
      await expect(db.homepageFeaturedCategory.findMany()).resolves.toEqual([
        f.silverPlacements.category,
      ]);
      await expect(db.homepageFeaturedBrand.findMany()).resolves.toEqual([
        f.silverPlacements.brand,
      ]);
      await expect(db.homepagePopularProduct.findMany()).resolves.toEqual([
        f.silverPlacements.product,
      ]);

      await expect(
        db.supplierSource.findUnique({ where: { id: f.bsj.source.id } }),
      ).resolves.toEqual(f.bsj.source);
      await expect(
        db.supplierCrawlRun.findUnique({ where: { id: f.bsj.queued.id } }),
      ).resolves.toEqual(f.bsj.queued);
      await expect(
        db.supplierCrawlSchedule.findUnique({ where: { id: f.bsj.schedule.id } }),
      ).resolves.toEqual(f.bsj.schedule);
      await expect(
        db.supplierSourceCategory.findUnique({ where: { id: f.bsj.categoryRecord.id } }),
      ).resolves.toEqual(f.bsj.categoryRecord);
      for (const draft of [
        f.bsj.imported,
        f.bsj.pending,
        f.saatyek.imported,
        f.saatyek.pending,
        f.secondImport,
      ]) {
        await expect(
          db.supplierProductImportDraft.findUnique({ where: { id: draft.id } }),
        ).resolves.toEqual(draft);
      }
      await expect(
        db.supplierProductSourceChange.findUnique({ where: { id: f.sourceChange.id } }),
      ).resolves.toEqual(f.sourceChange);
      await expect(
        db.product.findUnique({ where: { id: f.silver.id }, include: { variants: true } }),
      ).resolves.toEqual(f.silver);
      await expect(db.inventory.findUnique({ where: { id: f.inventory.id } })).resolves.toEqual(
        f.inventory,
      );
      await expect(
        db.inventoryMovement.findUnique({ where: { id: f.movement.id } }),
      ).resolves.toEqual(f.movement);
      await expect(db.seoRedirect.findUnique({ where: { id: f.redirect.id } })).resolves.toEqual(
        f.redirect,
      );
      await expect(
        db.order.findUnique({
          where: { id: f.order.id },
          include: { items: true, payment: { include: { attempts: true } } },
        }),
      ).resolves.toEqual(f.order);

      await expect(previewWatchSunset(db, f.manifest)).resolves.toMatchObject({
        alreadyApplied: true,
        blockers: [],
      });
      await expect(applyWatchSunset(db, f.manifest, preview.fingerprint)).resolves.toEqual({
        outcome: 'already-applied',
      });
      await expect(
        db.supplierSource.findUnique({ where: { id: retiredSource.id } }),
      ).resolves.toEqual(retiredSource);

      const media = {} as PublicMediaUrlService;
      const catalog = new CatalogService(db, media);
      await expect(catalog.getPublicProduct(f.watch.slug)).rejects.toThrow('not found');
      await expect(catalog.getPublicProduct(f.silver.slug)).resolves.toMatchObject({
        id: f.silver.id,
      });
      const orders = new OrdersService(db, media);
      await expect(orders.getMyOrder(f.user.id, f.order.id)).resolves.toMatchObject({
        status: 'PAID',
        items: [{ ...f.snapshot, productSlug: '' }],
      });
      await expect(
        db.$transaction((tx) =>
          resolveVariantInventoryRequirements(tx, [{ variantId: f.watchVariant.id, quantity: 1 }], {
            requirePurchasable: true,
          }),
        ),
      ).rejects.toThrow('no longer available');

      for (const notice of [f.watchNotice, f.waitingNotice]) {
        await expect(
          db.stockNotificationSubscription.findUnique({ where: { id: notice.id } }),
        ).resolves.toMatchObject({ status: 'CANCELLED', notifiedAt: null });
      }
      await expect(
        db.notificationOutboxEvent.findUnique({ where: { id: f.watchEvent.id } }),
      ).resolves.toMatchObject({
        status: 'SKIPPED',
        processedAt: expect.any(Date),
        claimedAt: null,
        attempts: 0,
      });
      await expect(
        db.stockNotificationSubscription.findUnique({ where: { id: f.silverNotice.id } }),
      ).resolves.toEqual(f.silverNotice);

      const config = new ConfigService({
        STOCK_NOTIFICATIONS_ENABLED: true,
        KAVENEGAR_STOCK_AVAILABLE_TEMPLATE: 'test-stock',
      });
      const stock = new StockNotificationsService(db, config);
      await expect(stock.subscribe(f.user.id, { productId: f.watch.id })).rejects.toThrow(
        'not found',
      );

      // Seed a legacy active subscription directly to exercise the database trigger independently of signup.
      const legacyNotice = await db.stockNotificationSubscription.create({
        data: { userId: f.user.id, productId: f.watch.id },
      });
      await db.inventory.update({
        where: { id: f.inventory.id },
        data: { onHand: { increment: 1 } },
      });
      await expect(
        db.notificationOutboxEvent.count({ where: { aggregateId: legacyNotice.id } }),
      ).resolves.toBe(0);

      await db.stockNotificationSubscription.update({
        where: { id: legacyNotice.id },
        data: { status: 'QUEUED' },
      });
      const staleWatchEvent = await db.notificationOutboxEvent.create({
        data: {
          type: 'STOCK_AVAILABLE',
          aggregateType: 'STOCK_SUBSCRIPTION',
          aggregateId: legacyNotice.id,
          deduplicationKey: `stock-available:${legacyNotice.id}`,
          payload: {},
          nextAttemptAt: new Date(0),
        },
      });
      await db.inventory.create({
        data: { variantId: f.silverVariant.id, warehouseId: f.warehouse.id, onHand: 1 },
      });
      const queuedSilverEvent = await db.notificationOutboxEvent.findUniqueOrThrow({
        where: { deduplicationKey: `stock-available:${f.silverNotice.id}` },
      });
      expect(queuedSilverEvent.status).toBe('PENDING');
      await db.notificationOutboxEvent.update({
        where: { id: queuedSilverEvent.id },
        data: { nextAttemptAt: new Date(0) },
      });
      const sendTemplate = jest.fn().mockResolvedValue(undefined);
      const worker = new NotificationOutboxWorker(
        db,
        { sendOtp: async () => undefined, sendTemplate },
        config,
      );
      await worker.dispatchPending();
      await expect(
        db.notificationOutboxEvent.findUnique({ where: { id: staleWatchEvent.id } }),
      ).resolves.toMatchObject({ status: 'SKIPPED', lastError: 'STOCK_NOTICE_TARGET_UNAVAILABLE' });
      await expect(
        db.notificationOutboxEvent.findUnique({ where: { id: queuedSilverEvent.id } }),
      ).resolves.toMatchObject({ status: 'SENT' });
      expect(sendTemplate).toHaveBeenCalledTimes(1);
      expect(sendTemplate).toHaveBeenCalledWith(
        expect.objectContaining({ token: 'آویز‌نقره‌طرح‌ساعت' }),
      );
      await expect(
        db.stockNotificationSubscription.findUnique({ where: { id: f.silverNotice.id } }),
      ).resolves.toMatchObject({ status: 'NOTIFIED' });
    } finally {
      await close();
    }
  }, 90_000);

  it('clears the sunset payment blocker through scoped expiry recovery and preserves unrelated attempts', async () => {
    const { db, close } = await createIsolatedTestDatabase();
    try {
      const f = await seed(db);
      const cutoff = new Date(Date.now() - 3 * 60 * 1000);
      const actor = await db.user.create({ data: { phone: '+989120404005' } });
      async function seedExpired(variantId: string, orderNumber: string) {
        return db.order.create({
          data: {
            orderNumber,
            userId: f.user.id,
            warehouseId: f.warehouse.id,
            status: 'EXPIRED',
            createdAt: cutoff,
            reservationExpiresAt: cutoff,
            merchandiseTotalToman: 100_000,
            grandTotalToman: 100_000,
            items: { create: { variantId, ...f.snapshot } },
            payment: {
              create: {
                status: 'CANCELLED',
                amountToman: 100_000,
                attempts: {
                  create: {
                    idempotencyKey: orderNumber,
                    provider: 'irandargah',
                    authority: orderNumber,
                    paymentUrl: 'https://gateway.example.test/expired',
                    status: 'REDIRECTED',
                    amountToman: 100_000,
                    createdAt: cutoff,
                  },
                },
              },
            },
          },
          include: { payment: { include: { attempts: true } } },
        });
      }

      const watch = await seedExpired(f.watchVariant.id, 'WCS06-BLOCKED');
      const silver = await seedExpired(f.silverVariant.id, 'WCS06-UNRELATED');
      const target = watch.payment!.attempts[0]!;
      const unrelated = silver.payment!.attempts[0]!;
      const recovery = new PaymentInitiationRecoveryService(
        db,
        new PaymentInitiationRecoveryPolicy(new ConfigService()),
      );
      const dto = {
        resolution: PaymentInitiationRecoveryResolution.ABANDONED,
        note: 'ایران‌درگاه، تراکنش آزمایشی ۱۰۰۱ منقضی شد و پرداخت کامل نشد.',
      };

      await expect(previewWatchSunset(db, f.manifest)).resolves.toMatchObject({
        blockers: ['UNRESOLVED_PAYMENT'],
      });
      await expect(recovery.listCandidates()).resolves.toEqual([
        expect.objectContaining({ id: target.id }),
      ]);
      await expect(recovery.resolve(unrelated.id, actor.id, dto)).rejects.toThrow();
      await expect(
        recovery.resolve(target.id, actor.id, {
          resolution: PaymentInitiationRecoveryResolution.ABANDONED,
        }),
      ).rejects.toThrow('ایران‌درگاه');
      await expect(
        recovery.resolve(target.id, actor.id, {
          ...dto,
          resolution: PaymentInitiationRecoveryResolution.REDIRECTED,
        }),
      ).rejects.toThrow();
      const resolved = await recovery.resolve(target.id, actor.id, dto);
      expect(resolved).toMatchObject({
        status: 'FAILED',
        failureCode: 'IRANDARGAH_EXPIRY_RECORDED',
        authority: target.authority,
        paymentUrl: target.paymentUrl,
        initiationRecoveryResolution: 'GATEWAY_EXPIRED',
        initiationRecoveryNote: dto.note,
        initiationRecoveryResolvedByUserId: actor.id,
        initiationRecoveryResolvedAt: expect.any(Date),
        payment: { status: 'CANCELLED', order: { status: 'EXPIRED' } },
      });
      await expect(
        recovery.resolve(target.id, actor.id, { ...dto, note: 'یادداشت تکراری' }),
      ).resolves.toMatchObject({ initiationRecoveryNote: dto.note });
      await expect(db.paymentAttempt.findUnique({ where: { id: unrelated.id } })).resolves.toEqual(
        unrelated,
      );
      await expect(db.inventory.findUnique({ where: { id: f.inventory.id } })).resolves.toEqual(
        f.inventory,
      );
      await expect(readWatchSunsetPreflight(db, f.saatyek.source.id)).resolves.toMatchObject({
        blockers: [],
        alreadyApplied: false,
        ordersByStatus: { EXPIRED: 1, PAID: 1 },
      });

      const payments = new PaymentsService(db, new ConfigService(), {
        providerCode: 'irandargah',
        initiate: async () => {
          throw new Error('No gateway initiation expected');
        },
        verify: async () => ({ success: true, referenceId: 'wcs06-late-verification' }),
      });
      await expect(payments.verifyCallback(target.id, target.authority!)).resolves.toMatchObject({
        reconciliationRequired: true,
        orderId: watch.id,
      });
      await expect(
        db.paymentAttempt.findUnique({ where: { id: target.id } }),
      ).resolves.toMatchObject({
        status: 'RECONCILIATION_REQUIRED',
        initiationRecoveryResolution: 'GATEWAY_EXPIRED',
        initiationRecoveryNote: dto.note,
        initiationRecoveryResolvedByUserId: actor.id,
      });
      await expect(readWatchSunsetPreflight(db, f.saatyek.source.id)).resolves.toMatchObject({
        blockers: ['UNRESOLVED_PAYMENT'],
      });
    } finally {
      await close();
    }
  }, 90_000);

  it('stops for scope mismatch, a running crawl, an unpaid order, uncertain SMS, and a stale preview', async () => {
    const { db, close } = await createIsolatedTestDatabase();
    try {
      const f = await seed(db);
      const initial = await previewWatchSunset(db, f.manifest);
      const incomplete = {
        ...f.manifest,
        productIds: [f.watch.id],
        variantIds: [f.watchVariant.id],
      };
      await expect(previewWatchSunset(db, incomplete)).resolves.toMatchObject({
        blockers: ['PRODUCT_SCOPE_MISMATCH'],
      });
      await expect(applyWatchSunset(db, incomplete, initial.fingerprint)).rejects.toThrow(
        'PRODUCT_SCOPE_MISMATCH',
      );
      const wrongSource = { ...f.manifest, sourceId: f.bsj.source.id };
      await expect(applyWatchSunset(db, wrongSource, initial.fingerprint)).rejects.toThrow(
        'SOURCE_IDENTITY_MISMATCH',
      );

      await db.supplierCrawlRun.update({
        where: { id: f.saatyek.queued.id },
        data: { status: 'RUNNING' },
      });
      await db.order.update({
        where: { id: f.order.id },
        data: { status: 'PENDING_PAYMENT', paidAt: null },
      });
      for (const status of ['DISPATCHING', 'UNKNOWN'] as const) {
        await db.notificationOutboxEvent.update({
          where: { id: f.watchEvent.id },
          data: { status, claimedAt: status === 'DISPATCHING' ? new Date() : null },
        });
        await expect(previewWatchSunset(db, f.manifest)).resolves.toMatchObject({
          blockers: ['RUNNING_CRAWL', 'PENDING_PAYMENT', 'UNRESOLVED_STOCK_NOTICE'],
        });
        await expect(applyWatchSunset(db, f.manifest, initial.fingerprint)).rejects.toThrow(
          'UNRESOLVED_STOCK_NOTICE',
        );
      }
      await expect(
        db.supplierSource.findUnique({ where: { id: f.saatyek.source.id } }),
      ).resolves.toEqual(f.saatyek.source);
      await expect(
        db.product.findUnique({ where: { id: f.watch.id }, include: { variants: true } }),
      ).resolves.toEqual(f.watch);
      await db.supplierCrawlRun.update({
        where: { id: f.saatyek.queued.id },
        data: { status: 'QUEUED' },
      });
      await db.order.update({
        where: { id: f.order.id },
        data: { status: 'PAID', paidAt: f.order.paidAt },
      });
      await db.notificationOutboxEvent.update({
        where: { id: f.watchEvent.id },
        data: { status: 'PENDING' },
      });
      await db.siteSettings.update({
        where: { id: 'site' },
        data: { headerCategoryIds: [...f.site.headerCategoryIds].reverse() },
      });
      await expect(applyWatchSunset(db, f.manifest, initial.fingerprint)).rejects.toThrow(
        'STALE_WATCH_SUNSET_PREVIEW',
      );
    } finally {
      await close();
    }
  }, 90_000);

  it('rolls back catalog, source and placements when the final outbox update fails', async () => {
    const { db, close } = await createIsolatedTestDatabase();
    try {
      const f = await seed(db);
      const preview = await previewWatchSunset(db, f.manifest);
      await db.$executeRaw`
        ALTER TABLE "notification_outbox_events"
        ADD CONSTRAINT "rehearsal_simulated_write_failure"
        CHECK ("status" <> 'SKIPPED') NOT VALID
      `;
      await expect(applyWatchSunset(db, f.manifest, preview.fingerprint)).rejects.toThrow(
        'rehearsal_simulated_write_failure',
      );
      await expect(previewWatchSunset(db, f.manifest)).resolves.toEqual(preview);
      await expect(
        db.product.findUnique({ where: { id: f.watch.id }, include: { variants: true } }),
      ).resolves.toEqual(f.watch);
      await expect(
        db.supplierSource.findUnique({ where: { id: f.saatyek.source.id } }),
      ).resolves.toEqual(f.saatyek.source);
      await expect(db.siteSettings.findUnique({ where: { id: f.site.id } })).resolves.toEqual(
        f.site,
      );
      await expect(
        db.notificationOutboxEvent.findUnique({ where: { id: f.watchEvent.id } }),
      ).resolves.toEqual(f.watchEvent);
    } finally {
      await close();
    }
  }, 90_000);

  it('observes an inventory reservation committed while retirement is waiting for checkout', async () => {
    const { db, close } = await createIsolatedTestDatabase();
    try {
      const f = await seed(db);
      const preview = await previewWatchSunset(db, f.manifest);
      const locked = Promise.withResolvers<void>();
      const allowCommit = Promise.withResolvers<void>();
      const checkout = db.$transaction(
        async (tx) => {
          await resolveVariantInventoryRequirements(
            tx,
            [{ variantId: f.watchVariant.id, quantity: 1 }],
            { requirePurchasable: true },
          );
          locked.resolve();
          await allowCommit.promise;
          await tx.inventory.update({ where: { id: f.inventory.id }, data: { reserved: 1 } });
        },
        { timeout: 15_000 },
      );
      await Promise.race([locked.promise, checkout]);
      const retirement = applyWatchSunset(db, f.manifest, preview.fingerprint);
      const result = expect(retirement).rejects.toThrow('RESERVED_STOCK');
      try {
        let blocked = false;
        for (let attempt = 0; attempt < 60 && !blocked; attempt++) {
          const [activity] = await db.$queryRaw<Array<{ blocked: boolean }>>`
            SELECT EXISTS (
              SELECT 1 FROM pg_stat_activity
              WHERE datname = current_database()
                AND wait_event_type = 'Lock'
                AND query LIKE '%FROM "products"%FOR NO KEY UPDATE%'
                AND pid <> pg_backend_pid()
            ) AS blocked
          `;
          blocked = activity?.blocked ?? false;
          if (!blocked) await delay(25);
        }
        expect(blocked).toBe(true);
      } finally {
        allowCommit.resolve();
        await checkout;
        await result;
      }
      await expect(
        db.product.findUnique({ where: { id: f.watch.id }, include: { variants: true } }),
      ).resolves.toEqual(f.watch);
    } finally {
      await close();
    }
  }, 90_000);
});
