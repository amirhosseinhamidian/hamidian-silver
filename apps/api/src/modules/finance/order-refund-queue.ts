import { ConflictException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Prisma } from '../../generated/prisma/client';

export const verifiedCashAttempts = {
  status: 'VERIFIED',
  providerReference: { not: null },
  OR: [
    { receiptProof: { is: { unallocated: false } } },
    // Historical verified receipts without a proof row predate SOF-013.
    { receiptProof: null },
  ],
} satisfies Prisma.PaymentAttemptWhereInput;

export async function orderCashReceived(tx: Prisma.TransactionClient, paymentId: string) {
  const receipts = await tx.paymentAttempt.aggregate({
    where: { paymentId, ...verifiedCashAttempts },
    _sum: { amountToman: true },
  });
  const total = receipts._sum.amountToman ?? 0;
  if (!isNonNegativeTomanInt(total)) {
    throw new ConflictException('جمع دریافت‌های تأییدشده از سقف مبلغ قابل ثبت بیشتر است.');
  }
  return total;
}

// Call only while holding the order lock. The payment row claim also serializes existing refund writers.
export async function enqueueOrderRefund(
  tx: Prisma.TransactionClient,
  input: {
    orderId: string;
    key: string;
    actorUserId: string;
    retainedToman: number;
    note: string;
    orderReturnId?: string;
  },
) {
  const payment = await tx.payment.findUnique({ where: { orderId: input.orderId } });
  if (!payment) return null;
  const existing = await tx.paymentRefund.findUnique({ where: { idempotencyKey: input.key } });
  if (existing) return existing;

  const receivedToman = await orderCashReceived(tx, payment.id);
  const amountToman = receivedToman - input.retainedToman - payment.refundAllocatedToman;
  if (amountToman <= 0) return null;
  const lastReceipt = await tx.paymentAttempt.findFirst({
    where: { paymentId: payment.id, ...verifiedCashAttempts },
    orderBy: [{ verifiedAt: 'desc' }, { id: 'asc' }],
    select: { provider: true, providerReference: true },
  });
  if (!lastReceipt?.providerReference) {
    throw new ConflictException('شاهد دریافت معتبر برای ثبت درخواست بازپرداخت در دسترس نیست.');
  }
  const updated = await tx.payment.updateMany({
    where: { id: payment.id, refundAllocatedToman: payment.refundAllocatedToman },
    data: {
      refundAllocatedToman: { increment: amountToman },
      verifiedReceivedToman: receivedToman,
    },
  });
  if (updated.count !== 1) {
    throw new ConflictException('ماندهٔ قابل استرداد تغییر کرده است. دوباره تلاش کنید.');
  }
  return tx.paymentRefund.create({
    data: {
      paymentId: payment.id,
      orderReturnId: input.orderReturnId,
      idempotencyKey: input.key,
      amountToman,
      providerSnapshot: lastReceipt.provider,
      originalProviderReferenceSnapshot: lastReceipt.providerReference,
      requestNote: input.note,
      requestedByUserId: input.actorUserId,
    },
  });
}
