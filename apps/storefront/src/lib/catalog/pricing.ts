import type { components } from '@hamidian/contracts';

export function availableCatalogOffer(
  offer: components['schemas']['CatalogCampaignOfferDto'] | null | undefined,
  quota: components['schemas']['PublicCampaignQuotaDto'] | null | undefined,
  available: boolean,
) {
  if (!available || !offer || (quota?.campaignId === offer.campaignId && quota?.remaining === 0))
    return null;
  return offer.conditions.length && offer.price ? { ...offer, price: null } : offer;
}

export function getDiscountPercent(
  compareAtPriceToman: number | null | undefined,
  salePriceToman: number | null | undefined,
): number | null {
  if (
    typeof compareAtPriceToman !== 'number' ||
    !Number.isSafeInteger(compareAtPriceToman) ||
    compareAtPriceToman <= 0 ||
    typeof salePriceToman !== 'number' ||
    !Number.isSafeInteger(salePriceToman) ||
    salePriceToman < 0 ||
    compareAtPriceToman <= salePriceToman
  ) {
    return null;
  }

  return Math.round(((salePriceToman - compareAtPriceToman) / compareAtPriceToman) * -100);
}

export function getPriceDiscount(
  compareAtPriceToman: number | null | undefined,
  salePriceToman: number | null | undefined,
) {
  const discountPercent = getDiscountPercent(compareAtPriceToman, salePriceToman);

  return {
    hasDiscount: discountPercent !== null,
    discountPercent,
  };
}
