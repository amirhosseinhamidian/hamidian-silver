import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { ProductSourcingDto } from './dto/product-sourcing.dto';
import type { SetProductSupplierDto } from './dto/set-product-supplier.dto';

export async function lockActiveSuppliers(tx: Prisma.TransactionClient, ids: string[]) {
  if (!ids.length) return;
  const suppliers = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM suppliers
    WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND "isActive" AND "deletedAt" IS NULL
    ORDER BY id FOR SHARE
  `;
  if (suppliers.length !== ids.length) {
    throw new NotFoundException('یک یا چند تأمین‌کننده فعال نیستند.');
  }
}

export async function lockSourcingProducts(tx: Prisma.TransactionClient, ids: string[]) {
  const products = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM products
    WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
      AND "deletedAt" IS NULL
    ORDER BY id FOR NO KEY UPDATE
  `;
  if (products.length !== ids.length)
    throw new NotFoundException('یک یا چند محصول در دسترس نیستند.');
}

export async function writeProductSupplier(
  tx: Prisma.TransactionClient,
  productId: string,
  supplierId: string,
  changes: SetProductSupplierDto,
) {
  const isPreferred = changes.isActive === false ? false : changes.isPreferred;
  if (isPreferred) {
    await tx.productSupplier.updateMany({
      where: { productId, isPreferred: true, supplierId: { not: supplierId } },
      data: { isPreferred: false },
    });
  }
  const data = {
    supplierPriceToman: changes.supplierPriceToman,
    priceMode:
      changes.priceMode ?? (changes.supplierPriceToman !== undefined ? 'FIXED' : undefined),
    markupPercent: changes.markupPercent,
    isActive: changes.isActive ?? true,
    isPreferred,
  } as const;
  return tx.productSupplier.upsert({
    where: { productId_supplierId: { productId, supplierId } },
    create: { productId, supplierId, ...data },
    update: data,
    include: { supplier: true },
  });
}

export async function syncProductSourcing(
  tx: Prisma.TransactionClient,
  productId: string,
  { supplierIds, preferredSupplierId }: ProductSourcingDto,
) {
  if (supplierIds === undefined && preferredSupplierId === undefined) return;
  const ids = supplierIds?.map((id) => id.toLowerCase());
  const preferred = preferredSupplierId?.toLowerCase();
  if (preferred && !ids?.includes(preferred)) {
    throw new BadRequestException('تأمین‌کننده پیش‌فرض باید در فهرست تأمین‌کنندگان محصول باشد.');
  }
  await lockActiveSuppliers(tx, ids ?? []);
  await lockSourcingProducts(tx, [productId]);
  if (ids) {
    await tx.productSupplier.updateMany({
      where: {
        productId,
        supplierId: { notIn: ids },
        OR: [{ isPreferred: true }, { isActive: true }],
      },
      data: { isActive: false, isPreferred: false },
    });
    if (ids.length) {
      await tx.productSupplier.createMany({
        data: ids.map((supplierId) => ({ productId, supplierId })),
        skipDuplicates: true,
      });
      await tx.productSupplier.updateMany({
        where: { productId, supplierId: { in: ids }, isActive: false },
        data: { isActive: true },
      });
    }
  }
  if (preferredSupplierId !== undefined) {
    await tx.productSupplier.updateMany({
      where: {
        productId,
        isPreferred: true,
        ...(preferred ? { supplierId: { not: preferred } } : {}),
      },
      data: { isPreferred: false },
    });
    if (preferred) {
      await tx.productSupplier.updateMany({
        where: { productId, supplierId: preferred, isPreferred: false },
        data: { isPreferred: true },
      });
    }
  }
}
