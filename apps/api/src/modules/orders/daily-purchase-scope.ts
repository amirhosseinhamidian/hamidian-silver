import type { Prisma } from '../../generated/prisma/client';
import type { DailyPurchaseQueryDto } from './dto/daily-purchase-list.dto';
import { settledOrdersAwaitingFulfillment } from './order-supply-evidence';

export function dailyPurchaseScope(
  date: Date,
  window: NonNullable<DailyPurchaseQueryDto['window']> = 'day',
): Prisma.OrderItemWhereInput {
  return {
    removedAt: null,
    quantity: { gt: 0 },
    OR: [{ stockSource: null }, { stockSource: 'SUPPLIER' }],
    order: {
      is: {
        ...settledOrdersAwaitingFulfillment,
        supplyCompletedAt: null,
        fulfillmentPlan:
          window === 'unplanned'
            ? { is: null }
            : { is: { supplyDay: window === 'before' ? { lt: date } : date } },
      },
    },
  };
}
