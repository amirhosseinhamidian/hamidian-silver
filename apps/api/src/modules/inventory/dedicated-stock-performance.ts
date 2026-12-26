import { Prisma } from '../../generated/prisma/client';
import { OrderChannel } from '../../generated/prisma/enums';
import { reportDates } from '../finance/finance-reports-v2.query';
import { returnedLineCredit } from '../wallet/wallet-checkout';
import type { PurchaseRewardBasis } from '../wallet/purchase-reward-basis';
import type {
  DedicatedStockPerformanceDto,
  DedicatedStockPerformanceQueryDto,
} from './dto/dedicated-inventory-report.dto';

const dedicated = { stockSource: 'DEDICATED', removedAt: null } as const;
const orderItem = {
  id: true,
  quantity: true,
  stockSource: true,
  variantId: true,
  platingType: true,
  unitSalePriceToman: true,
  unitPlatingPriceToman: true,
  lineTotalToman: true,
  dedicatedStockRevision: true,
  dedicatedAllocations: {
    where: { state: 'SOLD' },
    select: { revision: true, weightGrams: true, costToman: true },
  },
} satisfies Prisma.OrderItemSelect;
type SaleItem = Prisma.OrderItemGetPayload<{ select: typeof orderItem }>;

const saleAccount = 'revenue:sales';
const costAccount = 'cost:dedicated-inventory';

export async function dedicatedStockPerformance(
  tx: Prisma.TransactionClient,
  query: DedicatedStockPerformanceQueryDto,
): Promise<DedicatedStockPerformanceDto> {
  const { start, stop } = reportDates(query);
  const [dates] = await tx.$queryRaw<{ start: Date; stop: Date }[]>`
    SELECT ${start} AS start, ${stop} AS stop
  `;
  const window = { gte: dates.start, lt: dates.stop };
  const deliveries = await tx.order.findMany({
    where: { deliveredAt: window, channel: query.channel, items: { some: dedicated } },
    select: {
      id: true,
      channel: true,
      purchaseRewardBasis: true,
      items: { where: { removedAt: null }, select: orderItem },
    },
  });
  const returns = await tx.orderReturn.findMany({
    where: {
      receivedAt: window,
      status: 'RECEIVED',
      order: { channel: query.channel, deliveredAt: { not: null, lt: dates.stop } },
      items: { some: { orderItem: dedicated } },
    },
    select: {
      id: true,
      orderId: true,
      receivedAt: true,
      order: { select: { channel: true, deliveredAt: true } },
      items: {
        select: {
          id: true,
          quantity: true,
          disposition: true,
          orderItem: {
            select: {
              ...orderItem,
              returnItems: {
                where: { orderReturn: { status: 'RECEIVED', receivedAt: { lt: dates.stop } } },
                select: {
                  quantity: true,
                  returnId: true,
                  orderReturn: { select: { receivedAt: true } },
                },
              },
            },
          },
        },
      },
    },
  });
  const orderIds = [
    ...new Set([...deliveries.map(({ id }) => id), ...returns.map(({ orderId }) => orderId)]),
  ];
  const events = await tx.financeJournalEvent.findMany({
    where: {
      orderId: { in: orderIds },
      effectiveAt: window,
      sourceNamespace: {
        in: ['order.delivery', 'order.return', 'order.dedicated-cost', 'order.dedicated-restock'],
      },
      reversalOfId: null,
      reversal: null,
    },
    select: {
      sourceNamespace: true,
      sourceId: true,
      postings: {
        where: { accountRef: { in: [saleAccount, costAccount] } },
        select: { accountRef: true, side: true, amountToman: true },
      },
    },
  });
  const eventAmounts = new Map(
    events.map((event) => [
      event.sourceNamespace + ':' + event.sourceId,
      event.postings.reduce(
        (sum, posting) =>
          sum +
          (posting.side === (posting.accountRef === saleAccount ? 'CREDIT' : 'DEBIT')
            ? posting.amountToman
            : -posting.amountToman),
        0n,
      ),
    ]),
  );
  const channels = query.channel ? [query.channel] : Object.values(OrderChannel);
  const totals = new Map(
    channels.map((channel) => [
      channel,
      {
        sold: 0n,
        weight: new Prisma.Decimal(0) as Prisma.Decimal | null,
        returned: 0n,
        net: 0n as bigint | null,
        cost: 0n as bigint | null,
      },
    ]),
  );
  for (const delivery of deliveries) {
    const row = totals.get(delivery.channel)!;
    const items = delivery.items.filter(({ stockSource }) => stockSource === 'DEDICATED');
    const allocations = items.flatMap(soldAllocations);
    row.sold += items.reduce((total, item) => total + BigInt(item.quantity), 0n);
    row.weight =
      row.weight && items.every((item) => soldAllocations(item).length)
        ? allocations.reduce((sum, allocation) => sum.add(allocation.weightGrams), row.weight)
        : null;

    const amount = eventAmounts.get('order.delivery:' + delivery.id);
    row.net = addKnown(
      row.net,
      amount === undefined
        ? null
        : allocateDeliveryRevenue(delivery.items, delivery.purchaseRewardBasis, amount),
    );
    const expectedCost = allocations.reduce(
      (sum, allocation) => sum + (allocation.costToman ?? 0n),
      0n,
    );
    const cost = eventAmounts.get('order.dedicated-cost:' + delivery.id) ?? 0n;
    row.cost = addKnown(
      row.cost,
      cost === expectedCost &&
        items.every((item) => soldAllocations(item).length) &&
        allocations.every(({ costToman }) => costToman !== null)
        ? cost
        : null,
    );
  }

  for (const receipt of returns) {
    if (
      !receipt.receivedAt ||
      !receipt.order.deliveredAt ||
      receipt.receivedAt < receipt.order.deliveredAt
    )
      continue;
    const receivedAt = receipt.receivedAt;
    const row = totals.get(receipt.order.channel)!;
    const items = receipt.items.filter(({ orderItem: item }) => item.stockSource === 'DEDICATED');
    row.returned += items.reduce((total, item) => total + BigInt(item.quantity), 0n);
    const recognized = eventAmounts.get('order.return:' + receipt.id);
    if (recognized === undefined) row.net = null;
    else if (items.length === receipt.items.length) row.net = addKnown(row.net, recognized);
    else {
      const amounts = receipt.items.map(({ orderItem: item, quantity }) => {
        // With identical receipt timestamps the stored rounding order cannot be proved.
        if (
          item.returnItems.some(
            (previous) =>
              previous.returnId !== receipt.id && +previous.orderReturn.receivedAt! === +receivedAt,
          )
        )
          return null;
        const previousQuantity = item.returnItems.reduce(
          (sum, previous) =>
            previous.orderReturn.receivedAt && previous.orderReturn.receivedAt < receivedAt
              ? sum + previous.quantity
              : sum,
          0,
        );
        return BigInt(
          returnedLineCredit(item.lineTotalToman, item.quantity, previousQuantity, quantity),
        );
      });
      const sum = amounts.reduce<bigint>((total, amount) => total + (amount ?? 0n), 0n);
      const dedicatedAmount = receipt.items.reduce(
        (total, item, index) =>
          item.orderItem.stockSource === 'DEDICATED' ? total + (amounts[index] ?? 0n) : total,
        0n,
      );
      row.net = addKnown(
        row.net,
        amounts.every((value) => value !== null) && sum === -recognized ? -dedicatedAmount : null,
      );
    }
    for (const item of items) {
      if (item.disposition !== 'RESTOCK') continue;
      const allocations = soldAllocations(item.orderItem);
      const reversal = eventAmounts.get('order.dedicated-restock:' + item.id);
      // The cost correction is posted only for actual restocks. An absent correction
      // is provably zero here only when the original allocations had no cost.
      row.cost = addKnown(
        row.cost,
        allocations.length && allocations.every(({ costToman }) => costToman !== null)
          ? (reversal ?? (allocations.every(({ costToman }) => costToman === 0n) ? 0n : null))
          : null,
      );
    }
  }

  return {
    rows: [...totals].map(([channel, row]) => ({
      channel,
      soldQuantity: row.sold.toString(),
      soldWeightGrams: row.weight?.toFixed() ?? null,
      returnedQuantity: row.returned.toString(),
      netSalesToman: row.net?.toString() ?? null,
      costOfSalesToman: row.cost?.toString() ?? null,
      grossProfitToman:
        row.net === null || row.cost === null ? null : (row.net - row.cost).toString(),
    })),
  };
}

function soldAllocations(item: SaleItem) {
  return item.dedicatedAllocations.filter(
    ({ revision }) => revision === item.dedicatedStockRevision,
  );
}

function addKnown(previous: bigint | null, next: bigint | null) {
  return previous === null || next === null ? null : previous + next;
}

function allocateDeliveryRevenue(items: SaleItem[], basis: Prisma.JsonValue, recognized: bigint) {
  if (items.every(({ stockSource }) => stockSource === 'DEDICATED')) return recognized;

  // Checkout records the exact campaign and referral share per frozen variant/plating line.
  const snapshot = (basis as PurchaseRewardBasis | null)?.items;
  if (Array.isArray(snapshot)) {
    const key = (item: Pick<SaleItem, 'variantId' | 'platingType'>) =>
      JSON.stringify([item.variantId, item.platingType]);
    const discounts = new Map(
      snapshot.map((item) => [
        JSON.stringify([item.variantId, item.platingType]),
        item.directDiscountToman,
      ]),
    );
    if (discounts.size === snapshot.length && new Set(items.map(key)).size === items.length) {
      const amounts = items.map((item) => {
        const gross =
          BigInt(item.unitSalePriceToman + item.unitPlatingPriceToman) * BigInt(item.quantity);
        const discount = discounts.get(key(item));
        return discount === undefined ||
          !Number.isSafeInteger(discount) ||
          discount < 0 ||
          BigInt(discount) > gross
          ? null
          : gross - BigInt(discount);
      });
      if (amounts.every((amount) => amount !== null)) {
        const split = reconcileRevenue(items, amounts, recognized);
        if (split !== null) return split;
      }
    }
  }

  // Social and older catalog orders can already have the exact net amount on each line.
  return reconcileRevenue(
    items,
    items.map(({ lineTotalToman }) => BigInt(lineTotalToman)),
    recognized,
  );
}

function reconcileRevenue(items: SaleItem[], amounts: bigint[], recognized: bigint) {
  if (
    amounts.some((amount) => amount < 0n) ||
    amounts.reduce((sum, amount) => sum + amount, 0n) !== recognized
  )
    return null;
  return items.reduce(
    (total, { stockSource }, index) =>
      stockSource === 'DEDICATED' ? total + amounts[index] : total,
    0n,
  );
}
