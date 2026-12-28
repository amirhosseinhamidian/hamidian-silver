import { ValidationPipe, type INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApiRouting } from '../src/app.setup';
import { DomainException } from '../src/common/errors/domain-exception';
import { ErrorCode } from '../src/common/errors/error-codes';
import { HttpExceptionFilter } from '../src/common/http-exception.filter';
import { AuditTrailInterceptor } from '../src/modules/audit/audit.interceptor';
import { AuditService } from '../src/modules/audit/audit.service';
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { InventoryController } from '../src/modules/inventory/inventory.controller';
import { InventoryService } from '../src/modules/inventory/inventory.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('reviews warehouse stock, protects reservations and retries, and receives stock for new variants', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({
    OTP_PEPPER: 'local-stock-edit',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 700,
  });
  const media = new PublicMediaUrlService(config);
  const orders = new OrdersService(db, undefined, config);
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000019' } });
    const main = await db.warehouse.create({
      data: { code: 'PF11-MAIN', name: 'Checkout', isDefault: true },
    });
    const other = await db.warehouse.create({ data: { code: 'PF11-OTHER', name: 'Alternate' } });
    const product = await db.product.create({
      data: {
        name: 'Stock edit fixture',
        slug: 'pf11-stock',
        kind: 'JEWELRY',
        status: 'ACTIVE',
        purchaseMode: 'COMPOSITE',
        salePriceToman: 10_000,
      },
    });
    const part = await db.productVariant.create({
      data: { productId: product.id, sku: 'PF11-PART' },
    });
    const bundle = await db.productVariant.create({
      data: {
        productId: product.id,
        sku: 'PF11-BUNDLE',
        inventoryMode: 'COMPONENTS',
        bundleComponents: { create: { componentVariantId: part.id, quantity: 2 } },
      },
    });
    await db.inventory.createMany({
      data: [
        { warehouseId: main.id, variantId: part.id, onHand: 8 },
        { warehouseId: other.id, variantId: part.id, onHand: 1 },
      ],
    });
    await db.product.create({
      data: {
        name: 'Unrelated',
        slug: 'pf11-unrelated',
        variants: { create: { sku: 'PF11-UNRELATED' } },
      },
    });

    const module = await Test.createTestingModule({
      controllers: [CatalogController, InventoryController],
      providers: [
        { provide: CatalogService, useValue: new CatalogService(db, media) },
        { provide: CatalogVariantsService, useValue: new CatalogVariantsService(db) },
        { provide: InventoryService, useValue: new InventoryService(db, media) },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const role = req.header('x-test-role');
      req.auth = {
        userId: actor.id,
        phone: actor.phone,
        sessionId: actor.id,
        roleCodes: [],
        permissionCodes:
          role === 'catalog-only'
            ? [PERMISSION_CODES.CATALOG_WRITE]
            : role === 'read-only'
              ? [PERMISSION_CODES.INVENTORY_READ]
              : [
                  PERMISSION_CODES.CATALOG_WRITE,
                  PERMISSION_CODES.INVENTORY_READ,
                  PERMISSION_CODES.INVENTORY_WRITE,
                ],
      };
      next();
    });
    app.useGlobalGuards(new PermissionsGuard(new Reflector()));
    app.useGlobalPipes(
      new ValidationPipe({
        transform: true,
        whitelist: true,
        forbidNonWhitelisted: true,
        transformOptions: { enableImplicitConversion: true },
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    app.useGlobalInterceptors(new AuditTrailInterceptor(new AuditService(db)));
    await app.listen(0, '127.0.0.1');

    const api = request(app.getHttpServer());
    const inventoryPath = '/api/v1/inventory/stock';
    const productPath = `/api/v1/catalog/products/${product.id}`;
    const load = (warehouseId = main.id, role = 'read-only') =>
      api
        .get(`${inventoryPath}/catalog`)
        .query({ productId: product.id, warehouseId })
        .set('x-test-role', role);
    const adjust = (body: object, role = 'writer') =>
      api.post(`${inventoryPath}/adjust`).set('x-test-role', role).send(body);
    const addVariant = (body: object, role = 'writer') =>
      api.post(`${productPath}/variants`).set('x-test-role', role).send(body);
    const snapshot = async () => {
      const row = (await load().expect(200)).body.find(
        (item: { variant: { id: string } }) => item.variant.id === part.id,
      );
      return { onHand: row.onHand, reserved: row.reserved, updatedAt: row.updatedAt };
    };
    const adjustment = (delta: number, expected: Awaited<ReturnType<typeof snapshot>>) => ({
      warehouseId: main.id,
      variantId: part.id,
      onHandDelta: delta,
      expected,
      reason: 'شمارش کنترل انبار',
      idempotencyKey: randomUUID(),
    });
    const basket = (quantity: number) => ({
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: actor.phone,
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
      items: [{ variantId: bundle.id, quantity }],
    });

    await load(main.id, 'catalog-only').expect(403);
    expect((await load().expect(200)).body).toMatchObject([
      {
        variant: { sku: bundle.sku },
        inventoryMode: 'COMPONENTS',
        inventoryId: null,
        onHand: 4,
        reserved: 0,
        available: 4,
      },
      { variant: { sku: part.sku }, inventoryMode: 'OWN', onHand: 8, reserved: 0, available: 8 },
    ]);
    expect((await load(other.id).expect(200)).body).toMatchObject([
      { variant: { sku: bundle.sku }, onHand: 0, available: 0 },
      { variant: { sku: part.sku }, onHand: 1, available: 1 },
    ]);
    const stale = adjustment(1, await snapshot());
    await adjust(stale, 'read-only').expect(403);
    await orders.createOrder(actor.id, basket(1));
    expect((await adjust(stale).expect(409)).body.error.code).toBe('INVENTORY_STATE_CHANGED');
    expect((await load().expect(200)).body[0]).toMatchObject({
      onHand: 4,
      reserved: 1,
      available: 3,
    });

    const reserved = await snapshot();
    await adjust(adjustment(-7, reserved)).expect(409);
    await adjust(adjustment(0, reserved)).expect(400);
    await adjust({ ...adjustment(1, reserved), reason: '   ' }).expect(400);
    await adjust({ ...adjustment(1, reserved), variantId: bundle.id }).expect(409);
    const addition = adjustment(3, reserved);
    const [first, retry] = await Promise.all([
      adjust(addition).expect(201),
      adjust(addition).expect(201),
    ]);
    expect(retry.body).toEqual(first.body);
    expect(first.body).toMatchObject({ onHand: 11, reserved: 2, available: 9 });
    await adjust({ ...addition, onHandDelta: 4 }).expect(409);
    await adjust({ ...addition, warehouseId: other.id }).expect(409);
    expect(
      await db.inventoryMovement.findMany({ where: { referenceId: addition.idempotencyKey } }),
    ).toMatchObject([
      {
        type: 'ADJUSTMENT',
        actorUserId: actor.id,
        reason: addition.reason,
        onHandDelta: 3,
        reservedDelta: 0,
        onHandAfter: 11,
        reservedAfter: 2,
      },
    ]);
    expect(
      await db.auditLog.findFirst({
        where: {
          actorUserId: actor.id,
          entityName: part.sku,
          operationType: 'STOCK_ADJUSTMENT',
          outcome: 'SUCCESS',
        },
      }),
    ).toMatchObject({
      changes: [{ field: 'onHand', label: 'موجودی فیزیکی', before: 8, after: 11 }],
    });
    expect(
      await db.auditLog.findFirst({
        where: {
          actorUserId: actor.id,
          title: 'نتیجهٔ ثبت قبلی اصلاح موجودی بازگردانده شد.',
          outcome: 'SUCCESS',
        },
      }),
    ).toMatchObject({ changes: null });

    const shared = await snapshot();
    const competing = await Promise.all([
      adjust(adjustment(1, shared)),
      adjust(adjustment(-2, shared)),
    ]);
    expect(competing.map(({ status }) => status).sort()).toEqual([201, 409]);
    const balance = await snapshot();
    const reduction = (await adjust(adjustment(-1, balance)).expect(201)).body;
    expect(reduction).toMatchObject({
      onHand: balance.onHand - 1,
      reserved: 2,
      available: balance.onHand - 3,
    });
    expect(await db.inventoryMovement.count({ where: { type: 'ADJUSTMENT' } })).toBe(3);
    await api.patch(productPath).send({ name: 'New catalog name' }).expect(200);
    expect(await db.inventoryMovement.count({ where: { type: 'ADJUSTMENT' } })).toBe(3);
    await expect(orders.quotePrice(actor.id, basket(1))).resolves.toMatchObject({
      payableToman: 10_700,
    });
    await expect(orders.createOrder(actor.id, basket(10))).rejects.toThrow(
      'Inventory is not available.',
    );
    expect(await snapshot()).toMatchObject({ onHand: reduction.onHand, reserved: 2 });
    const beforeRace = await snapshot();
    const raceAdjustment = adjustment(1, beforeRace);
    const [adjustmentDuringOrder, orderDuringAdjustment] = await Promise.all([
      adjust(raceAdjustment),
      orders.createOrder(actor.id, basket(1)).catch((error: unknown) => {
        // Both operations can read the old balance before either writes it.
        expect(error).toBeInstanceOf(DomainException);
        expect(error).toMatchObject({ code: ErrorCode.INVENTORY_STATE_CHANGED });
        return null;
      }),
    ]);
    expect([201, 409]).toContain(adjustmentDuringOrder.status);
    const adjustmentCommitted = adjustmentDuringOrder.status === 201;
    if (!adjustmentCommitted) {
      expect(adjustmentDuringOrder.body.error.code).toBe(ErrorCode.INVENTORY_STATE_CHANGED);
      expect(orderDuringAdjustment).not.toBeNull();
    }
    const onHandAfterRace = beforeRace.onHand + (adjustmentCommitted ? 1 : 0);
    expect(
      await db.inventoryMovement.count({ where: { referenceId: raceAdjustment.idempotencyKey } }),
    ).toBe(adjustmentCommitted ? 1 : 0);
    expect(await db.order.count({ where: { userId: actor.id } })).toBe(
      orderDuringAdjustment ? 2 : 1,
    );
    expect(await snapshot()).toMatchObject({
      onHand: onHandAfterRace,
      reserved: beforeRace.reserved + (orderDuringAdjustment ? 2 : 0),
    });
    const reservedOrder = orderDuringAdjustment ?? (await orders.createOrder(actor.id, basket(1)));
    expect(await snapshot()).toMatchObject({ onHand: onHandAfterRace, reserved: 4 });
    expect(
      await db.inventoryMovement.findMany({
        where: { referenceType: 'ORDER', referenceId: reservedOrder.id, type: 'RESERVATION' },
      }),
    ).toMatchObject([{ onHandDelta: 0, reservedDelta: 2, reservedAfter: 4 }]);

    const newVariant = { sku: 'PF11-NEW', idempotencyKey: randomUUID() };
    await addVariant(newVariant).expect(400);
    await addVariant({ ...newVariant, initialInventory: { quantity: 0 } }, 'catalog-only').expect(
      403,
    );
    await addVariant({
      ...newVariant,
      initialInventory: { warehouseId: randomUUID(), quantity: 0 },
    }).expect(400);
    expect(await db.productVariant.count({ where: { sku: newVariant.sku } })).toBe(0);
    expect(
      await db.catalogCreationReceipt.count({ where: { key: newVariant.idempotencyKey } }),
    ).toBe(0);
    const receive = { ...newVariant, initialInventory: { warehouseId: other.id, quantity: 0 } };
    const [created, repeated] = await Promise.all([
      addVariant(receive).expect(201),
      addVariant(receive).expect(201),
    ]);
    expect(repeated.body.id).toBe(created.body.id);
    expect(
      await db.inventoryMovement.findMany({
        where: { inventory: { variantId: created.body.id } },
        include: { inventory: true },
      }),
    ).toMatchObject([
      {
        type: 'RECEIPT',
        referenceType: 'VARIANT_CREATION',
        referenceId: created.body.id,
        onHandDelta: 0,
        reservedDelta: 0,
        inventory: { warehouseId: other.id, onHand: 0, reserved: 0 },
      },
    ]);
    const draft = await db.product.create({
      data: { name: 'Draft fixture', slug: 'pf11-draft', salePriceToman: 100 },
    });
    const draftVariant = await api
      .post(`/api/v1/catalog/products/${draft.id}/variants`)
      .set('x-test-role', 'catalog-only')
      .send({ sku: 'PF11-DRAFT' })
      .expect(201);
    expect(await db.inventory.count({ where: { variantId: draftVariant.body.id } })).toBe(0);
  } finally {
    await app?.close();
    await close();
  }
});
