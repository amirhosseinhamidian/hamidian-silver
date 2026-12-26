import type { Prisma } from '../../generated/prisma/client';

export const campaignBasePriceSelect = {
  id: true,
  name: true,
  salePriceToman: true,
  campaignBasePriceToman: true,
  variants: {
    where: { deletedAt: null, isActive: true },
    orderBy: { sku: 'asc' },
    select: { id: true, sku: true, salePriceToman: true, campaignBasePriceToman: true },
  },
} satisfies Prisma.ProductSelect;

type Price = { salePriceToman: number | null; campaignBasePriceToman: number | null };

export function effectiveCampaignPrice(
  product: Price,
  variant: Price | undefined,
  variantCount: number,
) {
  return {
    ordinaryToman: variant?.salePriceToman ?? product.salePriceToman,
    baseToman:
      variant && variantCount > 1 ? variant.campaignBasePriceToman : product.campaignBasePriceToman,
  };
}

export function hasValidCampaignBase(ordinaryToman: number | null, baseToman: number | null) {
  return (
    ordinaryToman !== null &&
    baseToman !== null &&
    Number.isSafeInteger(ordinaryToman) &&
    ordinaryToman > 0 &&
    Number.isSafeInteger(baseToman) &&
    baseToman >= ordinaryToman
  );
}
