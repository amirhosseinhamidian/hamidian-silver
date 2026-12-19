import type { Campaign, Prisma } from '../../generated/prisma/client';

export const countedPromotionOrders = {
  OR: [{ status: { notIn: ['CANCELLED', 'EXPIRED'] } }, { paidAt: { not: null } }],
} satisfies Prisma.OrderWhereInput;

export const offerCommitmentStates = ['RESERVED', 'CAPTURED'] satisfies NonNullable<
  Prisma.CampaignOfferCommitmentWhereInput['state']
>[];

export function discountBudget(
  campaign: Pick<Campaign, 'budgetToman' | 'plannedChannelCostToman'>,
) {
  return campaign.budgetToman - (campaign.plannedChannelCostToman ?? 0);
}

export function committedDiscount(usage: {
  _sum: { merchandiseDiscountToman: number | null; shippingDiscountToman: number | null };
}) {
  return (usage._sum.merchandiseDiscountToman ?? 0) + (usage._sum.shippingDiscountToman ?? 0);
}

export function committedCampaignIncentives(usage: {
  _sum: {
    merchandiseDiscountToman: number | null;
    shippingDiscountToman: number | null;
    referralRewardToman?: number | null;
  };
}) {
  return committedDiscount(usage) + (usage._sum.referralRewardToman ?? 0);
}

export function promotionUsage(
  tx: Prisma.TransactionClient,
  campaignId: string,
  order: Prisma.OrderWhereInput = {},
) {
  return tx.orderPriceQuote.aggregate({
    where: { campaignId, order: { ...order, ...countedPromotionOrders } },
    _sum: {
      merchandiseDiscountToman: true,
      shippingDiscountToman: true,
      referralRewardToman: true,
    },
    _count: { _all: true },
  });
}

export async function offerCommitmentUsage(
  tx: Pick<Prisma.TransactionClient, 'campaignOfferCommitment'>,
  campaignId: string,
  order: Prisma.OrderWhereInput = {},
) {
  const usage = await tx.campaignOfferCommitment.aggregate({
    where: {
      campaignId,
      state: { in: offerCommitmentStates },
      fullyReversedAt: null,
      quote: { order },
    },
    _sum: {
      merchandiseDiscountToman: true,
      shippingDiscountToman: true,
      reversedMerchandiseToman: true,
      reversedShippingToman: true,
    },
    _count: { _all: true },
  });
  return {
    _count: usage._count,
    _sum: {
      merchandiseDiscountToman:
        (usage._sum.merchandiseDiscountToman ?? 0) - (usage._sum.reversedMerchandiseToman ?? 0),
      shippingDiscountToman:
        (usage._sum.shippingDiscountToman ?? 0) - (usage._sum.reversedShippingToman ?? 0),
      referralRewardToman: null,
    },
  };
}
