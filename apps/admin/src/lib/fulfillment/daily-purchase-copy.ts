import type { PurchaseGroup, PurchaseItem } from './operations-reports-model';
import { formatPlanningDay } from '@/lib/orders/order-planning-model';
import { platingTypeLabel } from '@/lib/plating/plating-model';
import { formatAdminInteger } from '@/lib/presentation/formatters';

export function purchaseItemSpecification({ variant, size, plating }: PurchaseItem) {
  const coating =
    plating === 'GOLD' || plating === 'ROSE_GOLD' || plating === 'RHODIUM'
      ? platingTypeLabel(plating)
      : null;
  return [...new Set([variant, size, coating].filter(Boolean))].join(' · ');
}

export function dailyPurchaseCopy(groups: readonly PurchaseGroup[], period: string): string {
  return [
    'فهرست خرید · ' + period,
    ...groups.map(({ name, items }) =>
      [
        name,
        ...items.map((item) => {
          const title = [item.name, purchaseItemSpecification(item)].filter(Boolean).join(' · ');
          const orders = item.orders
            .map(
              ({ orderNumber, quantity, dueDay }) =>
                orderNumber +
                ' (' +
                formatAdminInteger(quantity) +
                ' عدد، ' +
                (dueDay ? formatPlanningDay(dueDay) : 'بدون موعد') +
                ')',
            )
            .join('، ');
          return title + ' — ' + formatAdminInteger(item.quantity) + ' عدد · سفارش‌ها ' + orders;
        }),
      ].join('\n'),
    ),
  ].join('\n\n');
}
