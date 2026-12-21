import type { Prisma } from '../../generated/prisma/client';
import { enqueueOrderRefund } from '../finance/order-refund-queue';
import { returnedLineCredit } from '../wallet/wallet-checkout';
import {
  purchaseRewardOrderSelect,
  resolvePurchaseRewardBasis,
} from '../wallet/purchase-reward-basis';

export async function queueReceivedReturn(
  tx: Prisma.TransactionClient,
  orderId: string,
  returnId: string,
  actorUserId: string,
) {
  const order = await tx.order.findUniqueOrThrow({
    where: { id: orderId },
    select: {
      ...purchaseRewardOrderSelect,
      grandTotalToman: true,
      items: {
        ...purchaseRewardOrderSelect.items,
        select: { ...purchaseRewardOrderSelect.items.select, lineTotalToman: true },
      },
    },
  });

  const basis = resolvePurchaseRewardBasis(order);
  const byLine = new Map(
    basis.items.map((entry) => [`${entry.variantId}:${entry.platingType}`, entry]),
  );
  const returnedToman = order.items.reduce((sum, item) => {
    if (!item.returnedQuantity) return sum;
    const snapshot = byLine.get(`${item.variantId}:${item.platingType}`);
    const segments = snapshot?.benefitSegments;
    const originalToman = returnedLineCredit(
      item.lineTotalToman,
      item.quantity,
      0,
      item.returnedQuantity,
    );
    if (!segments?.length) {
      const reductions = (snapshot?.directDiscountToman ?? 0) + item.walletAppliedToman;
      return (
        sum +
        Math.max(
          0,
          originalToman - returnedLineCredit(reductions, item.quantity, 0, item.returnedQuantity),
        )
      );
    }

    let remaining = item.returnedQuantity;
    const reductions = segments.reduce((allocated, segment) => {
      const units = Math.min(remaining, segment.quantity);
      remaining -= units;
      return (
        allocated +
        returnedLineCredit(
          segment.directDiscountToman + segment.walletAppliedToman,
          segment.quantity,
          0,
          units,
        )
      );
    }, 0);
    return sum + Math.max(0, originalToman - reductions);
  }, 0);

  if (!returnedToman) return null;
  return enqueueOrderRefund(tx, {
    orderId,
    actorUserId,
    orderReturnId: returnId,
    key: `received-return:${returnId}`,
    retainedToman: Math.max(0, order.grandTotalToman - returnedToman),
    note: 'مرجوعی دریافت‌شده',
  });
}
