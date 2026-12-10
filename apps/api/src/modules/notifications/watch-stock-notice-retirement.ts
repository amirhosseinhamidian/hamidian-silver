import { Prisma } from '../../generated/prisma/client';
import {
  NotificationOutboxEventType,
  NotificationOutboxStatus,
  StockNotificationStatus,
} from '../../generated/prisma/enums';

const pendingSubscriptionStatuses = [
  StockNotificationStatus.ACTIVE,
  StockNotificationStatus.QUEUED,
];
const unsentEventStatuses = [
  NotificationOutboxStatus.PENDING,
  NotificationOutboxStatus.FAILED,
  NotificationOutboxStatus.PROCESSING,
];
const stockEventScope = {
  type: NotificationOutboxEventType.STOCK_AVAILABLE,
  aggregateType: 'STOCK_SUBSCRIPTION',
};

export async function readWatchStockNotices(
  tx: Prisma.TransactionClient,
  productIds: readonly string[],
) {
  const subscriptions = await tx.stockNotificationSubscription.findMany({
    where: { productId: { in: [...productIds] } },
    select: { id: true, productId: true, variantId: true, status: true },
    orderBy: { id: 'asc' },
  });
  const events = await tx.notificationOutboxEvent.findMany({
    where: { ...stockEventScope, aggregateId: { in: subscriptions.map(({ id }) => id) } },
    select: { id: true, aggregateId: true, status: true },
    orderBy: { id: 'asc' },
  });
  const blockers = events.filter(
    ({ status }) =>
      status === NotificationOutboxStatus.DISPATCHING ||
      status === NotificationOutboxStatus.UNKNOWN,
  );
  return { subscriptions, events, blockers };
}

export async function cancelWatchStockNotices(
  tx: Prisma.TransactionClient,
  productIds: readonly string[],
  now: Date,
) {
  if (productIds.length === 0) return { cancelledSubscriptions: 0, skippedEvents: 0 };

  // Queueing, signup and dispatch authorization take a shared lock on the same product.
  await tx.$queryRaw`
    SELECT "id" FROM "products"
    WHERE "id" IN (${Prisma.join(productIds.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY "id"
    FOR NO KEY UPDATE
  `;
  const { blockers, subscriptions } = await readWatchStockNotices(tx, productIds);
  if (blockers.length > 0) {
    throw new Error('Stock notices are dispatching or have an unknown delivery outcome.');
  }

  const skipped = await tx.notificationOutboxEvent.updateMany({
    where: {
      ...stockEventScope,
      aggregateId: { in: subscriptions.map(({ id }) => id) },
      status: { in: unsentEventStatuses },
    },
    data: {
      status: NotificationOutboxStatus.SKIPPED,
      claimedAt: null,
      processedAt: now,
      lastError: 'STOCK_NOTICE_TARGET_RETIRED',
    },
  });
  const cancelled = await tx.stockNotificationSubscription.updateMany({
    where: { productId: { in: [...productIds] }, status: { in: pendingSubscriptionStatuses } },
    data: { status: StockNotificationStatus.CANCELLED, updatedAt: now },
  });
  return { cancelledSubscriptions: cancelled.count, skippedEvents: skipped.count };
}
