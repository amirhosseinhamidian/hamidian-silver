import { ConflictException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import { lockQuotaCampaigns } from './campaign-quota';

type AllocationLine = {
  orderItemId: string;
  quantity: number;
  quotaId: string | null;
};
type MerchandiseLine = AllocationLine & { discountToman: number };
type StoredOffer = {
  campaignId: string;
  items: MerchandiseLine[];
  shippingQualifiers?: AllocationLine[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isAllocationLine(value: unknown): value is AllocationLine {
  return (
    isRecord(value) &&
    typeof value.orderItemId === 'string' &&
    (value.quotaId === null || typeof value.quotaId === 'string') &&
    typeof value.quantity === 'number' &&
    Number.isSafeInteger(value.quantity) &&
    value.quantity > 0
  );
}

function readOffers(snapshot: unknown): StoredOffer[] {
  if (!isRecord(snapshot) || snapshot.version !== 2 || !isRecord(snapshot.offerPlan))
    throw new ConflictException('Campaign price snapshot is incomplete.');
  const { offers } = snapshot.offerPlan;
  if (
    !Array.isArray(offers) ||
    !offers.every(
      (offer): offer is StoredOffer =>
        isRecord(offer) &&
        typeof offer.campaignId === 'string' &&
        Array.isArray(offer.items) &&
        offer.items.every(
          (line: unknown) =>
            isAllocationLine(line) &&
            'discountToman' in line &&
            typeof line.discountToman === 'number' &&
            Number.isSafeInteger(line.discountToman) &&
            line.discountToman >= 0,
        ) &&
        (offer.shippingQualifiers === undefined ||
          (Array.isArray(offer.shippingQualifiers) &&
            offer.shippingQualifiers.every(isAllocationLine))),
    )
  )
    throw new ConflictException('Campaign price snapshot is incomplete.');
  return offers;
}

// The caller holds the order row lock. A return and its linked refund share one adjustment.
export async function adjustCampaignCapacityForReturn(
  tx: Prisma.TransactionClient,
  orderId: string,
  returnId: string,
  paymentRefundId?: string,
) {
  const quote = await tx.orderPriceQuote.findUnique({
    where: { orderId },
    include: { offerCommitments: { where: { state: 'CAPTURED' } } },
  });
  if (!quote?.offerCommitments.length) return;
  if (await tx.campaignReturnAdjustment.findUnique({ where: { returnId } })) return;
  await lockQuotaCampaigns(
    tx,
    quote.offerCommitments.map(({ campaignId }) => campaignId),
  );

  const returns = await tx.orderReturn.findMany({
    where: { orderId, OR: [{ id: returnId }, { campaignAdjustment: { isNot: null } }] },
    select: { id: true, items: { select: { orderItemId: true, quantity: true } } },
  });
  const current = returns.find(({ id }) => id === returnId);
  if (!current) throw new ConflictException('Return does not belong to this order.');
  const previous = new Map<string, number>();
  const requested = new Map(
    current.items.map(({ orderItemId, quantity }) => [orderItemId, quantity]),
  );
  for (const entry of returns) {
    if (entry.id === returnId) continue;
    for (const { orderItemId, quantity } of entry.items)
      previous.set(orderItemId, (previous.get(orderItemId) ?? 0) + quantity);
  }

  const quotaAmounts = new Map<string, number>();
  // Units of one order line are interchangeable. Follow the frozen offer order across returns.
  const offerOffsets = new Map<string, number>();
  const audit = [];
  for (const offer of readOffers(quote.snapshot)) {
    const commitment = quote.offerCommitments.find(
      ({ campaignId }) => campaignId === offer.campaignId,
    );
    if (!commitment) throw new ConflictException('Campaign commitment is no longer captured.');
    const lines = [
      ...offer.items.map((line) => ({ ...line, isMerchandise: true })),
      ...(offer.shippingQualifiers ?? []).map((line) => ({
        ...line,
        discountToman: 0,
        isMerchandise: false,
      })),
    ];
    const changes = lines
      .map(({ orderItemId, quantity, quotaId, discountToman, isMerchandise }) => {
        const offset = isMerchandise ? (offerOffsets.get(orderItemId) ?? 0) : 0;
        if (isMerchandise) offerOffsets.set(orderItemId, offset + quantity);
        const before = previous.get(orderItemId) ?? 0;
        const affected = (count: number) => Math.min(quantity, Math.max(0, count - offset));
        const from = affected(before);
        const to = affected(before + (requested.get(orderItemId) ?? 0));
        const returned = to - from;
        if (quotaId && returned)
          quotaAmounts.set(quotaId, (quotaAmounts.get(quotaId) ?? 0) + returned);
        const reversal = (count: number) => Math.floor((discountToman * count) / quantity);
        return {
          orderItemId,
          quotaId,
          quantity: returned,
          merchandiseToman: reversal(to) - reversal(from),
        };
      })
      .filter(({ quantity }) => quantity > 0);

    const merchandiseToman = changes.reduce((sum, line) => sum + line.merchandiseToman, 0);
    const shippingToman =
      offer.shippingQualifiers?.length &&
      offer.shippingQualifiers.every(
        ({ orderItemId, quantity }) =>
          (previous.get(orderItemId) ?? 0) + (requested.get(orderItemId) ?? 0) >= quantity,
      )
        ? commitment.shippingDiscountToman - commitment.reversedShippingToman
        : 0;
    if (merchandiseToman || shippingToman) {
      const fullyReversed =
        commitment.reversedMerchandiseToman + merchandiseToman ===
          commitment.merchandiseDiscountToman &&
        commitment.reversedShippingToman + shippingToman === commitment.shippingDiscountToman;
      await tx.campaignOfferCommitment.update({
        where: { orderId_campaignId: { orderId, campaignId: offer.campaignId } },
        data: {
          reversedMerchandiseToman: { increment: merchandiseToman },
          reversedShippingToman: { increment: shippingToman },
          fullyReversedAt: fullyReversed ? new Date() : null,
        },
      });
    }
    if (changes.length || shippingToman)
      audit.push({ campaignId: offer.campaignId, items: changes, merchandiseToman, shippingToman });
  }

  for (const [quotaId, quantity] of quotaAmounts) {
    const change = await tx.campaignQuotaAllocation.updateMany({
      where: { orderId, quotaId, state: 'CAPTURED' },
      data: { returnedQuantity: { increment: quantity } },
    });
    if (change.count !== 1) throw new ConflictException('Campaign quota is no longer captured.');
  }
  await tx.campaignReturnAdjustment.create({
    data: { returnId, paymentRefundId, allocations: audit },
  });
}
