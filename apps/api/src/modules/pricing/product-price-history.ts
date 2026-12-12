import type { Prisma } from '../../generated/prisma/client';

type Price = { salePriceToman: number | null; compareAtPriceToman: number | null };

export async function recordProductPriceHistory(
  transaction: Pick<Prisma.TransactionClient, 'productPriceHistory'>,
  productId: string,
  previous: Price,
  next: Price & { salePriceToman: number },
  actorUserId: string,
  reason?: string,
) {
  await transaction.productPriceHistory.create({
    data: {
      productId,
      changedByUserId: actorUserId,
      previousPriceToman: previous.salePriceToman,
      newPriceToman: next.salePriceToman,
      previousCompareAtPriceToman: previous.compareAtPriceToman,
      newCompareAtPriceToman: next.compareAtPriceToman,
      reason,
    },
  });
}
