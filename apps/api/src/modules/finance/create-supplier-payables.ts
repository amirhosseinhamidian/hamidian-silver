import { ConflictException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Prisma } from '../../generated/prisma/client';

export async function createSupplierPayables(
  transaction: Prisma.TransactionClient,
  orderId: string,
  items: Array<{
    id: string;
    quantity: number;
    unitSupplierPriceToman: number | null;
    supplierIdSnapshot: string | null;
    supplierNameSnapshot: string | null;
  }>,
): Promise<void> {
  const rows = items.flatMap((item) => {
    const unitSupplierPriceToman = item.unitSupplierPriceToman ?? null;
    const supplierIdSnapshot = item.supplierIdSnapshot ?? null;
    const supplierNameSnapshot = item.supplierNameSnapshot ?? null;
    const hasAnySupplierSnapshot =
      unitSupplierPriceToman !== null ||
      supplierIdSnapshot !== null ||
      supplierNameSnapshot !== null;

    if (
      !hasAnySupplierSnapshot ||
      (unitSupplierPriceToman === null &&
        supplierIdSnapshot !== null &&
        supplierNameSnapshot !== null)
    ) {
      return [];
    }

    if (
      unitSupplierPriceToman === null ||
      supplierIdSnapshot === null ||
      supplierNameSnapshot === null
    ) {
      throw new ConflictException('Supplier snapshot is incomplete for a paid order item.');
    }

    const amountToman = unitSupplierPriceToman * item.quantity;

    if (!isNonNegativeTomanInt(amountToman)) {
      throw new ConflictException('Supplier payable amount exceeds the supported range.');
    }

    return [
      {
        orderId,
        orderItemId: item.id,
        supplierIdSnapshot,
        supplierNameSnapshot,
        quantity: item.quantity,
        unitSupplierPriceToman,
        amountToman,
      },
    ];
  });

  if (rows.length === 0) {
    return;
  }

  await transaction.supplierPayable.createMany({
    data: rows,
    skipDuplicates: true,
  });
}
