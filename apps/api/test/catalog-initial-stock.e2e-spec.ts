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
import type { RequestWithAuth } from '../src/modules/authorization/authorization.types';
import { PermissionsGuard } from '../src/modules/authorization/permissions.guard';
import { PERMISSION_CODES } from '../src/modules/authorization/rbac.constants';
import { CatalogCategoriesService } from '../src/modules/catalog/catalog-categories.service';
import { catalogCreation } from '../src/modules/catalog/catalog-creation';
import { CatalogController } from '../src/modules/catalog/catalog.controller';
import { CatalogMediaService } from '../src/modules/catalog/catalog-media.service';
import { CatalogReferencesService } from '../src/modules/catalog/catalog-references.service';
import { CatalogService } from '../src/modules/catalog/catalog.service';
import { CatalogVariantsService } from '../src/modules/catalog/catalog-variants.service';
import { PublicCatalogAvailability } from '../src/modules/catalog/dto/public-catalog-facets.dto';
import { PublicMediaUrlService } from '../src/modules/catalog/public-media-url.service';
import { OrdersService } from '../src/modules/orders/orders.service';
import { createIsolatedTestDatabase } from './support/isolated-test-database';

it('receives initial stock atomically, enforces publication and RBAC, and keeps checkout stock consistent', async () => {
  const { db, close } = await createIsolatedTestDatabase();
  const config = new ConfigService({
    OTP_PEPPER: 'local-stock-tests',
    SHIPPING_PROVIDER: 'disabled',
    MANUAL_SHIPPING_COST_TOMAN: 700,
  });
  const media = new PublicMediaUrlService(config);
  const catalog = new CatalogService(db, media);
  const orders = new OrdersService(db, undefined, config);
  let app: INestApplication<App> | undefined;
  try {
    const actor = await db.user.create({ data: { phone: '+989000000018' } });
    const main = await db.warehouse.create({
      data: { code: 'PF10-MAIN', name: 'Checkout', isDefault: true },
    });
    const other = await db.warehouse.create({ data: { code: 'PF10-OTHER', name: 'Alternate' } });
    const inactive = await db.warehouse.create({
      data: { code: 'PF10-OFF', name: 'Inactive', isActive: false },
    });
    const category = await db.category.create({ data: { slug: 'pf10-stock', name: 'Silver' } });
    const galleryImage = await db.media.create({
      data: { storageKey: 'fixture/pf10-stock.png', mimeType: 'image/png', sizeBytes: 240 },
    });
    const related = await db.product.create({ data: { slug: 'pf10-related', name: 'Related' } });
    const module = await Test.createTestingModule({
      controllers: [CatalogController],
      providers: [
        { provide: CatalogService, useValue: catalog },
        { provide: CatalogCategoriesService, useValue: {} },
        { provide: CatalogMediaService, useValue: {} },
        { provide: CatalogReferencesService, useValue: {} },
        { provide: CatalogVariantsService, useValue: {} },
        { provide: PublicMediaUrlService, useValue: media },
      ],
    }).compile();
    app = module.createNestApplication<INestApplication<App>>();
    configureApiRouting(app);
    app.use((req: Request & RequestWithAuth, _res: Response, next: NextFunction) => {
      const permissions = [PERMISSION_CODES.CATALOG_WRITE];
      req.auth = {
        userId: actor.id,
        phone: actor.phone,
        sessionId: actor.id,
        roleCodes: [],
        permissionCodes:
          req.header('x-test-role') === 'catalog-only'
            ? permissions
            : [...permissions, PERMISSION_CODES.INVENTORY_WRITE],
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
    await app.listen(0, '127.0.0.1');

    const api = request(app.getHttpServer());
    const post = (body: object, role = 'stock-writer') =>
      api.post('/api/v1/catalog/products').set('x-test-role', role).send(body);
    const product = (slug: string) => ({
      slug: `pf10-${slug}`,
      name: 'Silver fixture',
      kind: 'JEWELRY',
      status: 'ACTIVE',
      sizeMode: 'NONE',
      salePriceToman: 10_000,
      categoryIds: [category.id],
      media: [{ mediaId: galleryImage.id }],
      idempotencyKey: randomUUID(),
    });
    const postWithStock = (slug: string, initialInventory: unknown) =>
      post({ ...product(slug), variants: [{ initialInventory }] });

    const blank = { ...product('blank'), variants: [{}] };
    await post(blank).expect(400);
    await post({ ...blank, variants: [{ initialInventory: null }] }).expect(400);
    await post({
      ...blank,
      variants: [{ initialInventory: { warehouseId: main.id, quantity: null } }],
    }).expect(400);
    const { idempotencyKey: oldKey, ...oldInput } = { ...product('old'), variants: [{}] };
    const oldResponse = { id: related.id, slug: oldInput.slug };
    await catalogCreation(
      db,
      { actorId: actor.id, key: oldKey, scope: 'product', input: oldInput, skus: [undefined] },
      async () => oldResponse,
    );
    expect((await post({ ...oldInput, idempotencyKey: oldKey }).expect(201)).body).toEqual(
      oldResponse,
    );
    const draftInput = { ...blank, status: 'DRAFT' };
    const draft = (await post(draftInput, 'catalog-only').expect(201)).body;
    const replayDraft = await post(
      { ...draftInput, variants: [{ initialInventory: null }] },
      'catalog-only',
    ).expect(201);
    expect(replayDraft.body.id).toBe(draft.id);
    const replayWithoutQuantity = await post(
      { ...draftInput, variants: [{ initialInventory: { warehouseId: main.id, quantity: null } }] },
      'catalog-only',
    ).expect(201);
    expect(replayWithoutQuantity.body.id).toBe(draft.id);
    expect(await db.inventory.count({ where: { variantId: draft.variants[0].id } })).toBe(0);

    for (const quantity of [-1, 1.5, 2_147_483_648, true, '0', '']) {
      await postWithStock('bad', { quantity }).expect(400);
    }
    await postWithStock('bad', { quantity: 0, warehouseId: inactive.id }).expect(400);
    await postWithStock('bad', { quantity: 0, warehouseId: randomUUID() }).expect(400);
    await post({
      ...product('no-key'),
      idempotencyKey: undefined,
      variants: [{ initialInventory: { quantity: 0 } }],
    }).expect(400);
    const zero = {
      ...product('zero'),
      variants: [{ sku: 'PF10-ZERO', initialInventory: { quantity: 0 } }],
    };
    await post(zero, 'catalog-only').expect(403);
    const zeroProduct = (await post(zero).expect(201)).body;
    await post(zero, 'catalog-only').expect(403);
    expect(zeroProduct.status).toBe('ACTIVE');
    expect(
      await db.inventoryMovement.findMany({
        where: { referenceId: zeroProduct.id },
        include: { inventory: true },
      }),
    ).toMatchObject([
      {
        actorUserId: actor.id,
        type: 'RECEIPT',
        onHandDelta: 0,
        reservedDelta: 0,
        onHandAfter: 0,
        reservedAfter: 0,
        referenceType: 'PRODUCT_CREATION',
        inventory: { warehouseId: main.id, onHand: 0, reserved: 0 },
      },
    ]);

    const bundleInput = {
      ...product('bundle'),
      purchaseMode: 'COMPOSITE',
      relatedProductIds: [related.id],
      variants: [
        { sku: 'PF10-A', draftRowId: 'part-a', initialInventory: { quantity: 5 } },
        { sku: 'PF10-B', initialInventory: { quantity: 7, warehouseId: other.id } },
        {
          sku: 'PF10-C',
          inventoryMode: 'COMPONENTS',
          components: [{ componentDraftRowId: 'part-a', quantity: 2 }],
        },
      ],
    };
    await post({
      ...bundleInput,
      variants: bundleInput.variants.map((row) =>
        row.sku === 'PF10-C' ? { ...row, initialInventory: { quantity: 0 } } : row,
      ),
    }).expect(400);
    const invalidLink = { ...bundleInput, relatedProductIds: [randomUUID()] };
    // The relationship is checked after the inventory and receipt writes in the transaction.
    await post(invalidLink).expect(404);
    expect(await db.product.count({ where: { slug: bundleInput.slug } })).toBe(0);
    expect(
      await db.catalogCreationReceipt.count({ where: { key: bundleInput.idempotencyKey } }),
    ).toBe(0);
    expect(await db.inventoryMovement.count()).toBe(1);
    expect(await db.inventory.count()).toBe(1);

    const [create, retry] = await Promise.all([
      post(bundleInput).expect(201),
      post(bundleInput).expect(201),
    ]);
    expect(retry.body.id).toBe(create.body.id);
    expect(create.body.status).toBe('ACTIVE');
    expect(
      await db.catalogCreationReceipt.count({ where: { key: bundleInput.idempotencyKey } }),
    ).toBe(1);
    expect(await catalog.listProductRelations(create.body.id)).toMatchObject([{ id: related.id }]);
    await post({
      ...bundleInput,
      variants: bundleInput.variants.map((row) =>
        row.sku === 'PF10-A' ? { ...row, initialInventory: { quantity: 6 } } : row,
      ),
    }).expect(409);
    const rows = await db.inventoryMovement.findMany({
      where: { referenceId: create.body.id },
      orderBy: { onHandDelta: 'asc' },
      include: { inventory: { include: { variant: true } } },
    });
    expect(rows).toMatchObject([
      {
        type: 'RECEIPT',
        onHandDelta: 5,
        reservedDelta: 0,
        inventory: { warehouseId: main.id, variant: { sku: 'PF10-A' }, onHand: 5, reserved: 0 },
      },
      {
        type: 'RECEIPT',
        onHandDelta: 7,
        reservedDelta: 0,
        inventory: { warehouseId: other.id, variant: { sku: 'PF10-B' }, onHand: 7, reserved: 0 },
      },
    ]);

    const publicProduct = await catalog.getPublicProduct(bundleInput.slug, true);
    expect(publicProduct.variants).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ sku: 'PF10-A', checkoutAvailableQuantity: 5 }),
        expect.objectContaining({
          sku: 'PF10-B',
          availableQuantity: 7,
          checkoutAvailableQuantity: 0,
        }),
        expect.objectContaining({ sku: 'PF10-C', checkoutAvailableQuantity: 2 }),
      ]),
    );
    const available = await catalog.searchPublicCatalog({
      checkoutStockOnly: true,
      scopeCategory: category.slug,
      availability: PublicCatalogAvailability.IN_STOCK,
    });
    expect(available.items.map(({ id }) => id)).toEqual([create.body.id]);
    const basket = (sku: string) => ({
      shippingAddress: {
        recipientName: 'کاربر آزمون',
        phone: actor.phone,
        province: 'تهران',
        city: 'تهران',
        addressLine: 'نشانی ساختگی آزمون',
        postalCode: '1234567890',
      },
      items: [
        {
          variantId: publicProduct.variants.find((variant) => variant.sku === sku)!.id,
          quantity: 1,
        },
      ],
    });
    await expect(orders.quotePrice(actor.id, basket('PF10-C'))).resolves.toMatchObject({
      payableToman: 10_700,
    });
    await expect(orders.createOrder(actor.id, basket('PF10-B'))).rejects.toThrow(
      'Inventory is not available.',
    );
    expect(await db.inventory.count({ where: { reserved: { gt: 0 } } })).toBe(0);
    const order = await orders.createOrder(actor.id, basket('PF10-C'));
    expect(await db.inventoryMovement.findMany({ where: { referenceId: order.id } })).toMatchObject(
      [
        {
          type: 'RESERVATION',
          onHandDelta: 0,
          reservedDelta: 2,
          inventoryId: rows[0]!.inventory.id,
        },
      ],
    );
  } finally {
    await app?.close();
    await close();
  }
});
