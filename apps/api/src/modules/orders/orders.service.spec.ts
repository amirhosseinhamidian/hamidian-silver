import type { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  NotificationOutboxEventType,
  OrderStatus,
  PaymentStatus,
  PlatingType,
  ProductStatus,
} from '../../generated/prisma/enums';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import type { PublicMediaUrlService } from '../catalog/public-media-url.service';
import type { NotificationOutboxService } from '../notifications/notification-outbox.service';
import { OrdersService } from './orders.service';

describe('OrdersService', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const warehouseId = '20000000-0000-4000-8000-000000000001';
  const variantId = '30000000-0000-4000-8000-000000000001';
  const inventoryId = '40000000-0000-4000-8000-000000000001';

  const prisma = {
    order: {
      findMany: jest.fn(),
      findFirst: jest.fn(),
    },
    $transaction: jest.fn(),
  };

  let service: OrdersService;

  beforeEach(() => {
    jest.clearAllMocks();
    service = new OrdersService(prisma as unknown as PrismaService);
  });

  it('creates an order with price snapshots and reserves inventory', async () => {
    const config = {
      get: jest.fn((key: string, fallback: unknown) =>
        key === 'MANUAL_SHIPPING_COST_TOMAN' ? 85_000 : fallback,
      ),
    };
    service = new OrdersService(
      prisma as unknown as PrismaService,
      undefined,
      config as unknown as ConfigService,
    );
    const transaction = {
      catalogAttributeDefinition: { findUnique: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: warehouseId }),
      },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: variantId,
            isActive: true,
            sku: 'RING-52',
            name: 'Size 52',
            weightGrams: {
              toString: () => '4.250',
            },
            platingEligible: true,
            size: {
              label: '52',
            },
            product: {
              name: 'Silver Ring',
              status: ProductStatus.ACTIVE,
              salePriceToman: 1_350_000,
              suppliers: [
                {
                  supplierId: '50000000-0000-4000-8000-000000000001',
                  supplierPriceToman: 1_000_000,
                  supplier: {
                    name: 'Supplier One',
                  },
                },
              ],
            },
            platingOptions: [
              {
                platingRate: {
                  type: PlatingType.GOLD,
                  pricePerGramToman: 50_000,
                  leadTimeDays: 2,
                },
              },
            ],
          },
        ]),
      },
      order: {
        create: jest.fn().mockResolvedValue({
          id: '60000000-0000-4000-8000-000000000001',
        }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: '60000000-0000-4000-8000-000000000001',
          status: OrderStatus.PENDING_PAYMENT,
        }),
      },
      orderStatusHistory: {
        create: jest.fn().mockResolvedValue({}),
      },
      inventory: {
        findUnique: jest.fn().mockResolvedValue({
          id: inventoryId,
          onHand: 10,
          reserved: 2,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      inventoryMovement: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    const now = new Date().toISOString();
    const customerOrder = await service.createOrder(userId, {
      customerNote: '  لطفاً پیش از تحویل تماس بگیرید.  ',
      attribution: {
        version: 1,
        touches: [{ source: 'Newsletter', medium: 'Email', occurredAt: now }],
      },
      shippingAddress: {
        recipientName: 'Test Customer',
        phone: '09123456789',
        province: 'Tehran',
        city: 'Tehran',
        addressLine: 'Test address',
        postalCode: '1234567890',
      },
      items: [
        {
          variantId,
          quantity: 2,
          platingType: PlatingType.GOLD,
        },
      ],
    });

    expect(transaction.order.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        userId,
        warehouseId,
        status: OrderStatus.PENDING_PAYMENT,
        merchandiseTotalToman: 2_700_000,
        platingTotalToman: 425_000,
        shippingTotalToman: 85_000,
        grandTotalToman: 3_210_000,
        customerNote: 'لطفاً پیش از تحویل تماس بگیرید.',
        attribution: {
          create: expect.objectContaining({
            source: 'newsletter',
            medium: 'email',
            model: 'LAST_NON_DIRECT',
          }),
        },
        items: {
          create: [
            expect.objectContaining({
              variantId,
              quantity: 2,
              unitSalePriceToman: 1_350_000,
              unitSupplierPriceToman: 1_000_000,
              platingType: PlatingType.GOLD,
              platingRateToman: 50_000,
              unitPlatingPriceToman: 212_500,
              lineTotalToman: 3_125_000,
            }),
          ],
        },
      }),
      select: {
        id: true,
      },
    });
    expect(customerOrder).not.toHaveProperty('attribution');

    expect(transaction.inventory.updateMany).toHaveBeenCalledWith({
      where: {
        id: inventoryId,
        onHand: 10,
        reserved: 2,
      },
      data: {
        reserved: 4,
      },
    });

    expect(transaction.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        inventoryId,
        actorUserId: userId,
        reservedDelta: 2,
        onHandAfter: 10,
        reservedAfter: 4,
        referenceType: 'ORDER',
      }),
    });
  });

  it('rejects an order when inventory is insufficient', async () => {
    const transaction = {
      catalogAttributeDefinition: { findUnique: jest.fn().mockResolvedValue(null) },
      $queryRaw: jest.fn().mockResolvedValue([]),
      warehouse: {
        findFirst: jest.fn().mockResolvedValue({ id: warehouseId }),
      },
      productVariant: {
        findMany: jest.fn().mockResolvedValue([
          {
            id: variantId,
            isActive: true,
            sku: 'PENDANT-1',
            name: null,
            weightGrams: null,
            platingEligible: false,
            size: null,
            product: {
              name: 'Silver Pendant',
              status: ProductStatus.ACTIVE,
              salePriceToman: 900_000,
              suppliers: [],
            },
            platingOptions: [],
          },
        ]),
      },
      order: {
        create: jest.fn().mockResolvedValue({
          id: '60000000-0000-4000-8000-000000000001',
        }),
      },
      orderStatusHistory: {
        create: jest.fn().mockResolvedValue({}),
      },
      inventory: {
        findUnique: jest.fn().mockResolvedValue({
          id: inventoryId,
          onHand: 2,
          reserved: 2,
        }),
        updateMany: jest.fn(),
      },
      inventoryMovement: {
        create: jest.fn(),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.createOrder(userId, {
        shippingAddress: {
          recipientName: 'Test Customer',
          phone: '09123456789',
          province: 'Tehran',
          city: 'Tehran',
          addressLine: 'Test address',
          postalCode: '1234567890',
        },
        items: [
          {
            variantId,
            quantity: 1,
          },
        ],
      }),
    ).rejects.toMatchObject({
      name: 'DomainException',
      code: ErrorCode.INVENTORY_NOT_AVAILABLE,
    });
  });

  it('does not allow staff status changes to mark a pending order as paid', async () => {
    const transaction = {
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: '60000000-0000-4000-8000-000000000001',
          status: OrderStatus.PENDING_PAYMENT,
          deliveredAt: null,
        }),
        update: jest.fn(),
      },
      orderStatusHistory: {
        create: jest.fn(),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.updateStatus(
        '60000000-0000-4000-8000-000000000001',
        {
          status: OrderStatus.PAID,
        },
        userId,
      ),
    ).rejects.toMatchObject({
      name: 'DomainException',
      code: ErrorCode.ORDER_INVALID_STATUS_TRANSITION,
    });

    expect(transaction.order.update).not.toHaveBeenCalled();
  });

  it('releases reserved inventory when a pending order is cancelled', async () => {
    const orderId = '60000000-0000-4000-8000-000000000001';
    const outbox = {
      enqueueOrderEvent: jest.fn().mockResolvedValue({ count: 1 }),
    };
    service = new OrdersService(
      prisma as unknown as PrismaService,
      undefined,
      undefined,
      undefined,
      undefined,
      outbox as unknown as NotificationOutboxService,
    );
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          warehouseId,
          status: OrderStatus.PENDING_PAYMENT,
          items: [
            {
              variantId,
              quantity: 2,
            },
          ],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue({
          id: orderId,
          status: OrderStatus.CANCELLED,
        }),
      },
      inventory: {
        findUnique: jest.fn().mockResolvedValue({
          id: inventoryId,
          onHand: 10,
          reserved: 4,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      inventoryMovement: {
        create: jest.fn().mockResolvedValue({}),
      },
      orderStatusHistory: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await service.cancelOrder(
      orderId,
      {
        reason: 'لغو سفارش توسط مدیریت',
      },
      userId,
    );

    expect(transaction.inventory.updateMany).toHaveBeenCalledWith({
      where: {
        id: inventoryId,
        onHand: 10,
        reserved: 4,
      },
      data: {
        reserved: 2,
      },
    });

    expect(transaction.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: orderId,
        status: OrderStatus.PENDING_PAYMENT,
        OR: [
          { payment: { is: null } },
          { payment: { is: { status: { not: PaymentStatus.AWAITING_REVIEW } } } },
        ],
      },
      data: {
        status: OrderStatus.CANCELLED,
        cancelledAt: expect.any(Date),
      },
    });
    expect(transaction.orderStatusHistory.create).toHaveBeenCalledWith({
      data: {
        orderId,
        actorUserId: userId,
        fromStatus: OrderStatus.PENDING_PAYMENT,
        toStatus: OrderStatus.CANCELLED,
        reason: 'لغو سفارش توسط مدیریت',
      },
    });
    expect(outbox.enqueueOrderEvent).toHaveBeenCalledWith(transaction, {
      type: NotificationOutboxEventType.ORDER_CANCELLED,
      orderId,
      deduplicationKey: `order:${orderId}:cancelled`,
    });
  });

  it('lets a customer cancel only their own pending order', async () => {
    const orderId = '60000000-0000-4000-8000-000000000001';
    const cancelledOrder = { id: orderId, status: OrderStatus.CANCELLED };
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          userId,
          warehouseId,
          status: OrderStatus.PENDING_PAYMENT,
          items: [{ variantId, quantity: 1 }],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
        findUniqueOrThrow: jest.fn().mockResolvedValue(cancelledOrder),
      },
      inventory: {
        findUnique: jest.fn().mockResolvedValue({
          id: inventoryId,
          onHand: 10,
          reserved: 1,
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      },
      inventoryMovement: {
        create: jest.fn().mockResolvedValue({}),
      },
      orderStatusHistory: {
        create: jest.fn().mockResolvedValue({}),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );
    const getMyOrder = jest.spyOn(service, 'getMyOrder').mockResolvedValue(cancelledOrder as never);

    await expect(
      service.cancelMyOrder(userId, orderId, { reason: 'Cancelled by customer' }),
    ).resolves.toEqual(cancelledOrder);

    expect(transaction.order.updateMany).toHaveBeenCalledWith({
      where: {
        id: orderId,
        status: OrderStatus.PENDING_PAYMENT,
        userId,
        OR: [
          { payment: { is: null } },
          { payment: { is: { status: { not: PaymentStatus.AWAITING_REVIEW } } } },
        ],
      },
      data: {
        status: OrderStatus.CANCELLED,
        cancelledAt: expect.any(Date),
      },
    });
    expect(transaction.inventoryMovement.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reason: 'لغو سفارش توسط مشتری',
      }),
    });
    expect(transaction.orderStatusHistory.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        reason: 'لغو سفارش توسط مشتری',
      }),
    });
    expect(getMyOrder).toHaveBeenCalledWith(userId, orderId);
  });

  it("does not reveal or cancel another customer's order", async () => {
    const orderId = '60000000-0000-4000-8000-000000000001';
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          userId: '10000000-0000-4000-8000-000000000002',
          warehouseId,
          status: OrderStatus.PENDING_PAYMENT,
          items: [{ variantId, quantity: 1 }],
        }),
        updateMany: jest.fn(),
        findUniqueOrThrow: jest.fn(),
      },
      inventory: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      inventoryMovement: {
        create: jest.fn(),
      },
      orderStatusHistory: {
        create: jest.fn(),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.cancelMyOrder(userId, orderId, { reason: 'لغو سفارش توسط مشتری' }),
    ).rejects.toMatchObject({
      name: 'DomainException',
      code: ErrorCode.ORDER_NOT_FOUND,
    });

    expect(transaction.order.updateMany).not.toHaveBeenCalled();
    expect(transaction.inventory.findUnique).not.toHaveBeenCalled();
  });

  it('loads operational order details for authorized staff lists', async () => {
    prisma.order.findMany.mockResolvedValue([]);

    await service.listOrders({ limit: 25, status: OrderStatus.PAID });

    expect(prisma.order.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { status: OrderStatus.PAID },
        take: 25,
        include: expect.objectContaining({
          user: expect.any(Object),
          returnAuthorizedBy: expect.any(Object),
          items: expect.objectContaining({
            include: expect.objectContaining({
              variant: expect.any(Object),
            }),
          }),
          shippingAddress: true,
          payment: expect.any(Object),
          shipment: expect.any(Object),
          statusHistory: expect.any(Object),
        }),
      }),
    );
  });

  it.each([
    { status: ProductStatus.ACTIVE, expectedSlug: 'angoshtar-azar' },
    { status: ProductStatus.ARCHIVED, expectedSlug: '' },
  ])('shows $status order items for staff', async ({ status, expectedSlug }) => {
    const mediaUrl = {
      resolve: jest.fn((storageKey: string) => `https://media.hamidian.shop/media/${storageKey}`),
    };
    service = new OrdersService(
      prisma as unknown as PrismaService,
      mediaUrl as unknown as PublicMediaUrlService,
    );
    prisma.order.findMany.mockResolvedValue([
      {
        id: '60000000-0000-4000-8000-000000000001',
        items: [
          {
            id: '70000000-0000-4000-8000-000000000001',
            productNameSnapshot: 'انگشتر آذر',
            skuSnapshot: 'RING-52',
            unitSalePriceToman: 250_000,
            lineTotalToman: 500_000,
            variant: {
              product: {
                slug: 'angoshtar-azar',
                status,
                deletedAt: null,
                media: [
                  {
                    altText: 'تصویر اصلی انگشتر آذر',
                    media: {
                      storageKey: 'products/angoshtar-azar.webp',
                      mimeType: 'image/webp',
                      altText: null,
                      width: 1200,
                      height: 1200,
                    },
                  },
                ],
              },
            },
          },
        ],
      },
    ]);

    const orders = await service.listOrders({ limit: 25 });

    expect(orders[0]?.items[0]).toEqual(
      expect.objectContaining({
        productSlug: expectedSlug,
        productNameSnapshot: 'انگشتر آذر',
        skuSnapshot: 'RING-52',
        unitSalePriceToman: 250_000,
        lineTotalToman: 500_000,
        primaryMedia: {
          url: 'https://media.hamidian.shop/media/products/angoshtar-azar.webp',
          mimeType: 'image/webp',
          altText: 'تصویر اصلی انگشتر آذر',
          width: 1200,
          height: 1200,
        },
      }),
    );
    expect(orders[0]?.items[0]).not.toHaveProperty('variant');
  });

  it('does not release inventory when payment finalization wins the order-state claim', async () => {
    const orderId = '60000000-0000-4000-8000-000000000001';
    const transaction = {
      $queryRaw: jest.fn().mockResolvedValue([]),
      order: {
        findUnique: jest.fn().mockResolvedValue({
          id: orderId,
          warehouseId,
          status: OrderStatus.PENDING_PAYMENT,
          items: [
            {
              variantId,
              quantity: 2,
            },
          ],
        }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
        findUniqueOrThrow: jest.fn(),
      },
      inventory: {
        findUnique: jest.fn(),
        updateMany: jest.fn(),
      },
      inventoryMovement: {
        create: jest.fn(),
      },
      orderStatusHistory: {
        create: jest.fn(),
      },
    };

    prisma.$transaction.mockImplementation(
      async (callback: (client: typeof transaction) => Promise<unknown>) => callback(transaction),
    );

    await expect(
      service.cancelOrder(
        orderId,
        {
          reason: 'لغو سفارش توسط مدیریت',
        },
        userId,
      ),
    ).rejects.toMatchObject({
      name: 'DomainException',
      code: ErrorCode.ORDER_STATE_CHANGED,
    });

    expect(transaction.inventory.findUnique).not.toHaveBeenCalled();
    expect(transaction.inventoryMovement.create).not.toHaveBeenCalled();
    expect(transaction.orderStatusHistory.create).not.toHaveBeenCalled();
  });
});
