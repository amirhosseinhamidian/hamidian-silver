import { ConflictException } from '@nestjs/common';
import { isNonNegativeInt32 } from '../../common/int32';
import type { Prisma } from '../../generated/prisma/client';

export async function restoreCommittedOrderStock(
  tx: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string,
  reason: string,
  hasCatalogItems: boolean,
) {
  if (!hasCatalogItems) return;
  const movements = await tx.inventoryMovement.groupBy({
    by: ['inventoryId'],
    where: { referenceType: 'ORDER', referenceId: orderId, type: { in: ['SALE', 'CANCELLATION'] } },
    orderBy: { inventoryId: 'asc' },
    _sum: { onHandDelta: true },
  });
  if (!movements.length)
    throw new ConflictException('سابقهٔ کسر موجودی این سفارش نیازمند بررسی است.');
  for (const movement of movements) {
    const quantity = -(movement._sum.onHandDelta ?? 0);
    if (quantity < 0) throw new ConflictException('موجودی بازگردانده‌شده نیازمند بررسی است.');
    if (!quantity) continue;
    const inventory = await tx.inventory.findUniqueOrThrow({ where: { id: movement.inventoryId } });
    const onHand = inventory.onHand + quantity;
    if (!isNonNegativeInt32(onHand))
      throw new ConflictException('موجودی از سقف مجاز بیشتر می‌شود.');
    const changed = await tx.inventory.updateMany({
      where: { id: inventory.id, onHand: inventory.onHand, reserved: inventory.reserved },
      data: { onHand },
    });
    if (!changed.count) throw new ConflictException('موجودی تغییر کرده است. دوباره تلاش کنید.');
    await tx.inventoryMovement.create({
      data: {
        inventoryId: inventory.id,
        actorUserId,
        reason,
        type: 'CANCELLATION',
        onHandDelta: quantity,
        reservedDelta: 0,
        onHandAfter: onHand,
        reservedAfter: inventory.reserved,
        referenceType: 'ORDER',
        referenceId: orderId,
      },
    });
  }
}

export async function settleOrderReservations(
  tx: Prisma.TransactionClient,
  orderId: string,
  actorUserId: string,
  reason: string,
  action: 'RELEASE' | 'SALE',
) {
  const movements = await tx.inventoryMovement.groupBy({
    by: ['inventoryId'],
    where: { referenceType: 'ORDER', referenceId: orderId },
    orderBy: { inventoryId: 'asc' },
    _sum: { reservedDelta: true },
  });
  for (const movement of movements) {
    const quantity = movement._sum.reservedDelta ?? 0;
    if (!quantity) continue;
    const inventory = await tx.inventory.findUniqueOrThrow({ where: { id: movement.inventoryId } });
    if (quantity < 0 || inventory.reserved < quantity || inventory.onHand < quantity) {
      throw new ConflictException('رزرو سفارش با گردش موجودی مطابقت ندارد.');
    }
    const onHandDelta = action === 'SALE' ? -quantity : 0;
    const onHand = inventory.onHand + onHandDelta;
    const reserved = inventory.reserved - quantity;
    const changed = await tx.inventory.updateMany({
      where: { id: inventory.id, onHand: inventory.onHand, reserved: inventory.reserved },
      data: { onHand, reserved },
    });
    if (!changed.count) throw new ConflictException('موجودی تغییر کرده است. دوباره تلاش کنید.');
    await tx.inventoryMovement.create({
      data: {
        inventoryId: inventory.id,
        actorUserId,
        reason,
        type: action,
        onHandDelta,
        reservedDelta: -quantity,
        onHandAfter: onHand,
        reservedAfter: reserved,
        referenceType: 'ORDER',
        referenceId: orderId,
      },
    });
  }
}
