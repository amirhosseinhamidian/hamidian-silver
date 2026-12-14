import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { InventoryMovementType } from '../../generated/prisma/enums';

type InitialStock = Readonly<{ variantId: string; warehouseId?: string; quantity: number }>;

export async function receiveInitialProductStock(
  transaction: Prisma.TransactionClient,
  reference: Readonly<{ type: 'PRODUCT_CREATION' | 'VARIANT_CREATION'; id: string }>,
  actorUserId: string,
  entries: readonly InitialStock[],
) {
  const explicitIds = [...new Set(entries.flatMap(({ warehouseId }) => warehouseId ?? []))];
  const usesDefault = entries.some(({ warehouseId }) => !warehouseId);
  // Keep the selected warehouses active through commit, including concurrent edits in Inventory.
  const warehouses = await transaction.$queryRaw<{ id: string; isDefault: boolean }[]>`
    SELECT id, "isDefault"
    FROM warehouses
    WHERE "isActive" AND "deletedAt" IS NULL
      AND ((${usesDefault} AND "isDefault") ${
        explicitIds.length
          ? Prisma.sql`OR id IN (${Prisma.join(explicitIds.map((id) => Prisma.sql`${id}::uuid`))})`
          : Prisma.empty
      })
    ORDER BY id
    FOR SHARE
  `;
  const defaultId = warehouses.find(({ isDefault }) => isDefault)?.id;
  const activeIds = new Set(warehouses.map(({ id }) => id));
  const inventory = await transaction.inventory.createManyAndReturn({
    data: entries.map(({ variantId, warehouseId, quantity }) => {
      const selectedId = warehouseId ?? defaultId;
      if (!selectedId || !activeIds.has(selectedId)) {
        throw new BadRequestException('برای موجودی اولیه، یک انبار فعال انتخاب کنید.');
      }
      return { variantId, warehouseId: selectedId, onHand: quantity };
    }),
    select: { id: true, onHand: true, reserved: true },
  });
  await transaction.inventoryMovement.createMany({
    data: inventory.map(({ id, onHand, reserved }) => ({
      inventoryId: id,
      actorUserId,
      type: InventoryMovementType.RECEIPT,
      onHandDelta: onHand,
      reservedDelta: 0,
      onHandAfter: onHand,
      reservedAfter: reserved,
      reason:
        reference.type === 'PRODUCT_CREATION'
          ? 'ثبت موجودی اولیه هنگام ساخت محصول'
          : 'ثبت موجودی اولیه هنگام افزودن تنوع',
      referenceType: reference.type,
      referenceId: reference.id,
    })),
  });
}
