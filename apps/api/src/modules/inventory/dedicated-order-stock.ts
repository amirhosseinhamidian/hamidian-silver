import { ConflictException } from '@nestjs/common';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { isNonNegativeInt32 } from '../../common/int32';
import { Prisma, type InventoryDedicatedLot } from '../../generated/prisma/client';
import type { OrderStockSource } from '../../generated/prisma/enums';
import { resolveVariantInventoryRequirements } from './variant-inventory-requirements';

type Tx = Prisma.TransactionClient;
export type StockOrderItem = {
  variantId: string | null;
  quantity: number;
  stockSource?: OrderStockSource | null;
};
type Item = StockOrderItem & { id: string };
type OrderAction = 'RESERVATION' | 'SALE' | 'RELEASE' | 'CANCELLATION' | 'RETURN' | 'COST_REVALUE';
type Inventory = { id: string; variantId: string; onHand: number; reserved: number };
type Lot = InventoryDedicatedLot & { inventory: Inventory };
type Allocation = Prisma.OrderDedicatedStockAllocationGetPayload<{ include: typeof includedLot }>;
type Reference = {
  id: string;
  type: 'DEDICATED_ORDER' | 'DEDICATED_ORDER_RETURN';
  actorId: string | null;
};
const includedLot = {
  lot: { include: { inventory: true } },
  orderItem: { select: { dedicatedStockRevision: true, variantId: true } },
} as const;
const isOrdinary = ({ stockSource }: StockOrderItem) => stockSource !== 'DEDICATED';
export const dedicatedStockEnabled = () => process.env.HAMIDIAN_SOF_DEDICATED_STOCK === 'true';
export const supplierStockItems = <T extends StockOrderItem>(items: readonly T[]) =>
  items.filter(isOrdinary);

export async function selectOrderStock(
  tx: Tx,
  warehouseId: string,
  reference: Reference,
  items: Item[],
  options: {
    forced?: ReadonlyMap<string, OrderStockSource>;
    onlyItemId?: string;
    reopen?: boolean;
  } = {},
): Promise<Item[]> {
  const physical = items.filter(({ variantId }) => variantId !== null);
  const canChoose = dedicatedStockEnabled() || Boolean(options.forced?.size || options.reopen);
  if (!canChoose && !physical.some(({ stockSource }) => stockSource === 'DEDICATED'))
    return physical;

  const considered = physical.filter(
    (item) => options.reopen || item.id === options.onlyItemId || item.stockSource !== 'DEDICATED',
  );
  const total = await resolveVariantInventoryRequirements(tx, considered, {
    requirePurchasable: true,
  });
  const inventory = await lockInventory(tx, warehouseId, [...total.keys()]);
  const variants =
    canChoose && considered.length
      ? await tx.productVariant.findMany({
          where: { id: { in: considered.map(({ variantId }) => variantId!) } },
          select: { id: true, supplyPreference: true },
        })
      : [];
  const preference = new Map(variants.map(({ id, supplyPreference }) => [id, supplyPreference]));
  const legacyFree = new Map(
    inventory.map(({ variantId, onHand, reserved }) => [variantId, onHand - reserved]),
  );
  const ordinary: Item[] = [];
  const byRequired = [...considered].sort((a, b) => {
    const keepA = options.onlyItemId && a.id !== options.onlyItemId;
    const keepB = options.onlyItemId && b.id !== options.onlyItemId;
    return (
      Number(Boolean(keepB)) - Number(Boolean(keepA)) ||
      b.quantity - a.quantity ||
      a.id.localeCompare(b.id)
    );
  });
  for (const item of byRequired) {
    const requirements = await resolveVariantInventoryRequirements(tx, [item]);
    const preserved = Boolean(
      !options.reopen && options.onlyItemId && item.id !== options.onlyItemId,
    );
    const forced =
      options.forced?.get(item.id) ??
      (options.reopen && item.id !== options.onlyItemId ? item.stockSource : null);
    const canUseLegacy = [...requirements].every(
      ([id, quantity]) => (legacyFree.get(id) ?? 0) >= quantity,
    );
    const preferDedicated =
      forced === 'DEDICATED' || preference.get(item.variantId!) === 'DEDICATED';
    const tryDedicated =
      !preserved && forced !== 'SUPPLIER' && canChoose && (preferDedicated || !canUseLegacy);
    if (tryDedicated && (await reserveDedicated(tx, item.id, requirements, inventory, reference))) {
      await updateSource(tx, item.id, 'DEDICATED');
      continue;
    }
    if (forced === 'DEDICATED')
      throw new ConflictException('موجودی اختصاصی آزاد برای این قلم کافی نیست.');
    if (!canUseLegacy)
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'موجودی آزاد برای این قلم کافی نیست.',
      );
    for (const [id, quantity] of requirements)
      legacyFree.set(id, (legacyFree.get(id) ?? 0) - quantity);
    if (!preserved && canChoose) await updateSource(tx, item.id, 'SUPPLIER');
    ordinary.push(item);
  }
  return ordinary;
}

export async function lockInventory(tx: Tx, warehouseId: string, variants: string[]) {
  if (!variants.length) return [];
  return tx.$queryRaw<Inventory[]>`
    SELECT i.id, i."variantId", i."onHand", i.reserved
    FROM inventory i JOIN warehouses w ON w.id = i."warehouseId"
    WHERE i."warehouseId" = ${warehouseId}::uuid AND i."variantId" = ANY(${variants}::uuid[])
      AND w."isActive" AND w."deletedAt" IS NULL
    ORDER BY i.id FOR UPDATE OF i
  `;
}

export async function reserveDedicated(
  tx: Tx,
  itemId: string,
  requirements: Map<string, number>,
  inventories: Inventory[],
  reference: Reference,
) {
  if (!requirements.size) return false;
  const stock = await tx.inventoryDedicatedLot.findMany({
    where: {
      inventoryId: { in: inventories.map(({ id }) => id) },
      disposition: 'AVAILABLE',
      quantity: { gt: 0 },
    },
    include: {
      inventory: true,
      orderAllocations: {
        where: { state: 'RESERVED' },
        select: { quantity: true, weightGrams: true, costToman: true },
      },
    },
    orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
  });
  const free = stock.flatMap((lot) => {
    const quantity = lot.quantity - lot.reserved;
    if (quantity <= 0) return [];
    const heldWeight = lot.orderAllocations.reduce(
      (sum, value) => sum + milli(value.weightGrams),
      0n,
    );
    const heldCost = lot.orderAllocations.reduce((sum, value) => sum + (value.costToman ?? 0n), 0n);
    const weight = milli(lot.weightGrams) - heldWeight;
    if (weight < BigInt(quantity)) return [];
    return [
      {
        lot,
        quantity,
        weight,
        heldCost,
        cost: lot.purchaseCostToman === null ? null : lot.purchaseCostToman - heldCost,
      },
    ];
  });
  if (
    ![...requirements].every(
      ([variantId, quantity]) =>
        free
          .filter(({ lot }) => lot.inventory.variantId === variantId)
          .reduce((sum, row) => sum + row.quantity, 0) >= quantity,
    )
  ) {
    return false;
  }

  const { dedicatedStockRevision: revision } = await tx.orderItem.update({
    where: { id: itemId },
    data: { dedicatedStockRevision: { increment: 1 } },
    select: { dedicatedStockRevision: true },
  });
  for (const [variantId, required] of requirements) {
    const rows = free.filter(({ lot }) => lot.inventory.variantId === variantId);
    const groups = new Map<string, typeof rows>();
    const groupKey = (row: (typeof rows)[number]) => {
      // Equal per-unit measured weight and documented equal fineness define comparable units.
      const quantity = BigInt(row.lot.quantity);
      return row.cost === null ||
        row.lot.purityPermille === null ||
        milli(row.lot.weightGrams) % quantity
        ? row.lot.id
        : row.lot.purityPermille + '/' + milli(row.lot.weightGrams) / quantity;
    };
    let remaining = required;
    const take = new Map<string, number>();
    for (const row of rows) {
      const quantity = Math.min(row.quantity, remaining);
      remaining -= quantity;
      take.set(row.lot.id, quantity);
      const key = groupKey(row);
      const group = groups.get(key) ?? [];
      group.push(row);
      groups.set(key, group);
    }

    for (const group of groups.values()) {
      if (!group.some(({ lot }) => take.get(lot.id))) continue;
      const poolQuantity = group.reduce((sum, row) => sum + BigInt(row.quantity), 0n);
      const poolCost = group.reduce((sum, row) => sum + (row.cost ?? 0n), 0n);
      let pooledUnits = 0n;
      for (const { lot, quantity, weight, cost, heldCost } of group) {
        const reserved = take.get(lot.id) ?? 0;
        const poolStart = pooledUnits;
        pooledUnits += BigInt(quantity);
        const assignedCost =
          cost === null
            ? null
            : (poolCost * pooledUnits) / poolQuantity - (poolCost * poolStart) / poolQuantity;
        if (!reserved && assignedCost === cost) continue;
        if (reserved) {
          const costToman =
            cost === null
              ? null
              : (poolCost * (poolStart + BigInt(reserved))) / poolQuantity -
                (poolCost * poolStart) / poolQuantity;
          await tx.orderDedicatedStockAllocation.create({
            data: {
              orderItemId: itemId,
              lotId: lot.id,
              quantity: reserved,
              revision,
              weightGrams: grams(portion(weight, reserved, quantity)),
              costToman,
            },
          });
        }
        await updateLot(
          tx,
          lot,
          {
            reserved: lot.reserved + reserved,
            purchaseCostToman: assignedCost === null ? null : assignedCost + heldCost,
          },
          reserved ? 'RESERVATION' : 'COST_REVALUE',
          reference,
        );
      }
    }
  }
  return true;
}

export async function updateSource(tx: Tx, id: string, source: OrderStockSource) {
  const item = await tx.orderItem.findUniqueOrThrow({
    where: { id },
    select: {
      stockSource: true,
      stockSupplierSnapshot: true,
      supplierIdSnapshot: true,
      supplierNameSnapshot: true,
      unitSupplierPriceToman: true,
      supplierPreparationDaysSnapshot: true,
    },
  });
  if (item.stockSource === source) return;
  const { stockSource, stockSupplierSnapshot, ...supplier } = item;
  if (source === 'DEDICATED') {
    await tx.orderItem.update({
      where: { id },
      data: {
        stockSource: source,
        stockSupplierSnapshot: supplier,
        supplierIdSnapshot: null,
        supplierNameSnapshot: null,
        unitSupplierPriceToman: null,
        supplierPreparationDaysSnapshot: 0,
      },
    });
  } else {
    const original =
      stockSource === 'DEDICATED' ? (stockSupplierSnapshot as typeof supplier | null) : null;
    await tx.orderItem.update({
      where: { id },
      data: {
        stockSource: source,
        stockSupplierSnapshot: Prisma.DbNull,
        ...(original ?? supplier),
      },
    });
  }
}

export async function settleDedicatedOrder(
  tx: Tx,
  reference: Reference,
  action: 'SALE' | 'RELEASE' | 'CANCEL',
  itemId?: string,
) {
  const rows = await lockOrderAllocations(
    tx,
    reference.id,
    action === 'CANCEL' ? ['RESERVED', 'SOLD'] : ['RESERVED'],
    itemId,
  );
  for (const row of rows) {
    if (row.state === 'SOLD' && row.accountedReturn)
      throw new ConflictException('بخشی از موجودی این قلم در مرجوعی تعیین تکلیف شده است.');
    const lot = await tx.inventoryDedicatedLot.findUniqueOrThrow({
      where: { id: row.lotId },
      include: { inventory: true },
    });
    if (row.state === 'RESERVED' && lot.reserved < row.quantity)
      throw new ConflictException('رزرو اختصاصی سفارش با مانده انبار هماهنگ نیست.');
    const delta = row.state === 'SOLD' ? 1 : action === 'SALE' ? -1 : 0;
    const nextReserved = lot.reserved - (row.state === 'RESERVED' ? row.quantity : 0);
    await updateStock(
      tx,
      lot,
      nextReserved,
      delta * row.quantity,
      BigInt(delta) * milli(row.weightGrams),
      row.costToman === null ? null : BigInt(delta) * row.costToman,
      row.state === 'SOLD' ? 'CANCELLATION' : action === 'SALE' ? 'SALE' : 'RELEASE',
      reference,
    );
    await tx.orderDedicatedStockAllocation.update({
      where: { id: row.id },
      data: {
        state: row.state === 'SOLD' ? 'RESTORED' : action === 'SALE' ? 'SOLD' : 'RELEASED',
      },
    });
  }
}

export async function dedicateLatePayment(
  tx: Tx,
  orderId: string,
  actorId: string | null,
  dryRun = false,
) {
  const rows = await lockOrderAllocations(tx, orderId, ['RELEASED'], undefined, dryRun);
  const items = await tx.orderItem.findMany({
    where: { orderId, removedAt: null, stockSource: 'DEDICATED' },
    select: { variantId: true, quantity: true },
  });
  const requirements = await resolveVariantInventoryRequirements(tx, items, {
    requirePurchasable: true,
    lockProducts: !dryRun,
  });
  const sourced = new Map<string, number>();
  for (const row of rows) {
    const variantId = row.lot.inventory.variantId;
    sourced.set(variantId, (sourced.get(variantId) ?? 0) + row.quantity);
  }
  if (
    sourced.size !== requirements.size ||
    [...requirements].some(([id, qty]) => sourced.get(id) !== qty)
  )
    throw new ConflictException('ترکیب موجودی اختصاصی سفارش برای بازیابی پرداخت تغییر کرده است.');
  const warehouse = rows[0]
    ? await tx.warehouse.findFirst({
        where: { id: rows[0].lot.inventory.warehouseId, isActive: true, deletedAt: null },
        select: { id: true },
      })
    : null;
  if (!warehouse) throw new ConflictException('انبار رزرو اختصاصی برای بازیابی فعال نیست.');
  const pending = new Map<string, { quantity: number; weight: bigint; cost: bigint }>();
  for (const row of rows) {
    const { lot } = row;
    const current = pending.get(lot.id) ?? { quantity: 0, weight: 0n, cost: 0n };
    current.quantity += row.quantity;
    current.weight += milli(row.weightGrams);
    current.cost += row.costToman ?? 0n;
    pending.set(lot.id, current);
    const held = await tx.orderDedicatedStockAllocation.aggregate({
      where: { lotId: lot.id, state: 'RESERVED' },
      _sum: { weightGrams: true, costToman: true },
    });
    if (
      lot.disposition !== 'AVAILABLE' ||
      lot.quantity - lot.reserved < current.quantity ||
      milli(lot.weightGrams) - milli(held._sum.weightGrams ?? new Prisma.Decimal(0)) <
        current.weight ||
      (lot.purchaseCostToman === null) !== (row.costToman === null) ||
      (lot.purchaseCostToman !== null &&
        lot.purchaseCostToman - (held._sum.costToman ?? 0n) < current.cost)
    ) {
      throw new ConflictException('موجودی اختصاصی آزادشده برای بازیابی پرداخت کافی نیست.');
    }
  }
  if (!rows.length) throw new ConflictException('سابقهٔ آزادسازی رزرو اختصاصی پیدا نشد.');
  if (dryRun) return rows;
  for (const row of rows) {
    const lot = await tx.inventoryDedicatedLot.findUniqueOrThrow({
      where: { id: row.lotId },
      include: { inventory: true },
    });
    await updateStock(
      tx,
      lot,
      lot.reserved,
      -row.quantity,
      -milli(row.weightGrams),
      row.costToman === null ? null : -row.costToman,
      'SALE',
      { id: orderId, type: 'DEDICATED_ORDER', actorId },
    );
    await tx.orderDedicatedStockAllocation.update({
      where: { id: row.id },
      data: { state: 'SOLD' },
    });
  }
  return rows;
}

export async function returnDedicatedStock(
  tx: Tx,
  orderId: string,
  itemId: string,
  orderQuantity: number,
  returnQuantity: number,
  restock: boolean,
  reference: Reference,
) {
  const rows = await lockOrderAllocations(tx, orderId, ['SOLD'], itemId);
  if (!rows.length) throw new ConflictException('سابقهٔ فروش موجودی اختصاصی پیدا نشد.');
  const componentTotals = new Map<string, number>();
  for (const row of rows) {
    const id = row.lot.inventory.variantId;
    componentTotals.set(id, (componentTotals.get(id) ?? 0) + row.quantity);
  }
  let returnedCost = 0n;
  for (const [variantId, total] of componentTotals) {
    const count = (total * returnQuantity) / orderQuantity;
    if (!Number.isSafeInteger(count))
      throw new ConflictException('تعداد اجزای موجودی مرجوعی معتبر نیست.');
    let remaining = count;
    for (const row of rows.filter((pick) => pick.lot.inventory.variantId === variantId)) {
      const quantity = Math.min(remaining, row.quantity - row.accountedReturn);
      if (!quantity) continue;
      const end = row.accountedReturn + quantity;
      const weight =
        portion(milli(row.weightGrams), end, row.quantity) -
        portion(milli(row.weightGrams), row.accountedReturn, row.quantity);
      const cost =
        row.costToman === null
          ? null
          : portion(row.costToman, end, row.quantity) -
            portion(row.costToman, row.accountedReturn, row.quantity);
      if (restock) {
        const lot = await tx.inventoryDedicatedLot.findUniqueOrThrow({
          where: { id: row.lotId },
          include: { inventory: true },
        });
        await updateStock(tx, lot, lot.reserved, quantity, weight, cost, 'RETURN', reference);
        returnedCost += cost ?? 0n;
      }
      await tx.orderDedicatedStockAllocation.update({
        where: { id: row.id },
        data: { accountedReturn: end },
      });
      remaining -= quantity;
    }
    if (remaining) throw new ConflictException('تعداد مرجوعی از فروش اختصاصی بیشتر است.');
  }
  return returnedCost;
}

async function lockOrderAllocations(
  tx: Tx,
  orderId: string,
  state: Allocation['state'][],
  itemId?: string,
  dryRun = false,
) {
  const where = {
    state: { in: state },
    orderItemId: itemId,
    orderItem: { orderId, removedAt: null, stockSource: 'DEDICATED' as const },
  };
  const read = async () =>
    (
      await tx.orderDedicatedStockAllocation.findMany({
        where,
        include: includedLot,
        orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      })
    ).filter((row) => row.revision === row.orderItem.dedicatedStockRevision);
  const rows = await read();
  if (!rows.length || dryRun) return rows;
  const ids = [...new Set(rows.map(({ lot }) => lot.inventoryId))];
  await tx.$queryRaw`SELECT id FROM inventory WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE`;
  return read();
}

function portion(total: bigint, quantity: number, from: number) {
  return (total * BigInt(quantity)) / BigInt(from);
}

function milli(weight: Prisma.Decimal) {
  return BigInt(weight.mul(1000).toFixed(0));
}

function grams(value: bigint) {
  return new Prisma.Decimal(value.toString()).div(1000);
}

async function updateStock(
  tx: Tx,
  lot: Lot,
  reserved: number,
  quantityDelta: number,
  weightDelta: bigint,
  costDelta: bigint | null,
  action: OrderAction,
  reference: Reference,
) {
  const quantity = lot.quantity + quantityDelta;
  if (!isNonNegativeInt32(quantity) || reserved > quantity)
    throw new ConflictException('مانده موجودی اختصاصی معتبر نیست.');
  const weight = milli(lot.weightGrams) + weightDelta;
  const purchaseCostToman = !quantity
    ? 0n
    : lot.purchaseCostToman === null || costDelta === null
      ? null
      : lot.purchaseCostToman + costDelta;
  if (
    (purchaseCostToman !== null && purchaseCostToman < 0n) ||
    (quantity > 0 && weight <= 0n) ||
    (!quantity && weight !== 0n)
  )
    throw new ConflictException('وزن یا بهای موجودی اختصاصی با گردش سفارش سازگار نیست.');
  await updateLot(
    tx,
    lot,
    { quantity, reserved, weightGrams: grams(weight), purchaseCostToman },
    action,
    reference,
  );
}

async function updateLot(
  tx: Tx,
  lot: Lot,
  update: Pick<
    Prisma.InventoryDedicatedLotUncheckedUpdateInput,
    'quantity' | 'reserved' | 'weightGrams' | 'purchaseCostToman'
  >,
  operation: OrderAction,
  reference: Reference,
) {
  const next = await tx.inventoryDedicatedLot.update({
    where: { id: lot.id },
    data: { ...update, version: { increment: 1 } },
  });
  await tx.inventoryMovement.create({
    data: {
      inventoryId: lot.inventoryId,
      dedicatedLotId: lot.id,
      type: operation === 'COST_REVALUE' ? 'ADJUSTMENT' : operation,
      onHandAfter: lot.inventory.onHand,
      reservedAfter: lot.inventory.reserved,
      referenceType: reference.type,
      referenceId: reference.id,
      actorUserId: reference.actorId,
      dedicatedSnapshot: { operation, before: auditLot(lot), after: auditLot(next) },
    },
  });
}

function auditLot(lot: InventoryDedicatedLot) {
  return {
    id: lot.id,
    version: lot.version,
    quantity: lot.quantity,
    reserved: lot.reserved,
    weightGrams: lot.weightGrams.toFixed(),
    purchaseCostToman: lot.purchaseCostToman?.toString() ?? null,
    disposition: lot.disposition,
    purityPermille: lot.purityPermille,
    createdAt: lot.createdAt.toISOString(),
  };
}
