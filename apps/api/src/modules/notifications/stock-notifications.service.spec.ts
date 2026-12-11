import type { ConfigService } from '@nestjs/config';
import { ErrorCode } from '../../common/errors/error-codes';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { StockNotificationsService } from './stock-notifications.service';

describe('StockNotificationsService', () => {
  const userId = '10000000-0000-4000-8000-000000000001';
  const productId = '20000000-0000-4000-8000-000000000001';
  const variantId = '30000000-0000-4000-8000-000000000001';
  const prisma = {
    $transaction: jest.fn(),
    $queryRaw: jest.fn(),
    product: {
      findFirst: jest.fn(),
      findMany: jest.fn(),
    },
    productVariant: {
      findMany: jest.fn(),
    },
    stockNotificationSubscription: {
      findFirst: jest.fn(),
      createMany: jest.fn(),
      groupBy: jest.fn(),
    },
  };
  const enabledConfig = {
    get: jest.fn((key: string, fallback?: unknown) =>
      key === 'STOCK_NOTIFICATIONS_ENABLED' ? true : fallback,
    ),
  };
  const service = new StockNotificationsService(
    prisma as unknown as PrismaService,
    enabledConfig as unknown as ConfigService,
  );

  beforeEach(() => {
    jest.clearAllMocks();
    prisma.$transaction.mockImplementation((callback) => callback(prisma));
    prisma.$queryRaw.mockResolvedValue([{ id: productId }]);
    prisma.product.findFirst.mockResolvedValue({
      id: productId,
      variants: [
        {
          id: variantId,
          inventories: [{ onHand: 0, reserved: 0 }],
        },
      ],
    });
    prisma.stockNotificationSubscription.findFirst.mockResolvedValue(null);
    prisma.stockNotificationSubscription.createMany.mockResolvedValue({});
  });

  it('creates a variant-specific subscription for an unavailable variant', async () => {
    await expect(service.subscribe(userId, { productId, variantId })).resolves.toEqual({
      subscribed: true,
      target: 'VARIANT',
    });

    expect(prisma.stockNotificationSubscription.createMany).toHaveBeenCalledWith({
      skipDuplicates: true,
      data: expect.objectContaining({
        userId,
        productId,
        variantId,
      }),
    });
  });

  it('rejects subscriptions before reading catalog data when the feature is disabled', async () => {
    const disabledConfig = {
      get: jest.fn((key: string, fallback?: unknown) =>
        key === 'STOCK_NOTIFICATIONS_ENABLED' ? false : fallback,
      ),
    };
    const disabledService = new StockNotificationsService(
      prisma as unknown as PrismaService,
      disabledConfig as unknown as ConfigService,
    );

    await expect(disabledService.subscribe(userId, { productId })).rejects.toMatchObject({
      status: 503,
    });
    expect(prisma.product.findFirst).not.toHaveBeenCalled();
  });

  it('returns the existing active subscription without creating a duplicate', async () => {
    prisma.stockNotificationSubscription.findFirst.mockResolvedValue({ id: 'existing' });

    await expect(service.subscribe(userId, { productId })).resolves.toEqual({
      subscribed: true,
      target: 'PRODUCT',
    });
    expect(prisma.stockNotificationSubscription.createMany).not.toHaveBeenCalled();
  });

  it('rejects a target that is already available', async () => {
    prisma.product.findFirst.mockResolvedValue({
      id: productId,
      variants: [
        {
          id: variantId,
          inventories: [{ onHand: 2, reserved: 0 }],
        },
      ],
    });

    await expect(service.subscribe(userId, { productId, variantId })).rejects.toMatchObject({
      code: ErrorCode.STOCK_ALREADY_AVAILABLE,
    });
  });

  it('returns aggregated notification demand without exposing customer data', async () => {
    prisma.stockNotificationSubscription.groupBy.mockResolvedValue([
      {
        productId,
        variantId,
        status: 'ACTIVE',
        _count: { _all: 3 },
        _max: { createdAt: new Date('2026-09-07T10:00:00.000Z'), notifiedAt: null },
      },
      {
        productId,
        variantId,
        status: 'NOTIFIED',
        _count: { _all: 2 },
        _max: {
          createdAt: new Date('2026-09-06T10:00:00.000Z'),
          notifiedAt: new Date('2026-09-07T11:00:00.000Z'),
        },
      },
    ]);
    prisma.product.findMany.mockResolvedValue([
      { id: productId, name: 'Ring', slug: 'ring', status: 'ACTIVE' },
    ]);
    prisma.productVariant.findMany.mockResolvedValue([
      {
        id: variantId,
        productId,
        sku: 'RING-52',
        name: null,
        isActive: true,
        size: { label: '52' },
      },
    ]);

    await expect(service.getAdminSummary()).resolves.toEqual({
      totals: { active: 3, queued: 0, notified: 2, cancelled: 0 },
      targets: [
        expect.objectContaining({
          productId,
          variantId,
          activeCount: 3,
          notifiedCount: 2,
          product: expect.objectContaining({ name: 'Ring' }),
          variant: expect.objectContaining({ sku: 'RING-52' }),
        }),
      ],
    });
  });
});
