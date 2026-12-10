import type { Prisma } from '../../generated/prisma/client';

export async function lockPublishedStockNoticeProduct(tx: Prisma.TransactionClient, id: string) {
  const products = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "products"
    WHERE "id" = ${id}::uuid AND "status" = 'ACTIVE' AND "deletedAt" IS NULL
    FOR SHARE
  `;
  return products.length === 1;
}
