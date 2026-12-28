'use client';

import type { components } from '@hamidian/contracts';
import { CampaignTag } from '@/components/catalog/campaign-tag';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import { DiscountBadge } from '@/components/catalog/discount-badge';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { getDiscountPercent } from '@/lib/catalog/pricing';
import { catalogOfferConditionLabel } from '@/lib/catalog/offer-conditions';

type Offer = components['schemas']['CatalogCampaignOfferDto'];

export function CatalogPrice({
  sale,
  compare,
  offer,
  variantOffer,
  extra = 0,
  priceClassName,
  details = false,
  preview = false,
  showCampaignDetails = true,
  inline = false,
  compactCampaign = false,
}: {
  sale: number | null;
  compare?: number | null;
  offer?: Offer | null;
  variantOffer?: Offer | null;
  extra?: number;
  priceClassName: string;
  details?: boolean;
  preview?: boolean;
  showCampaignDetails?: boolean;
  inline?: boolean;
  compactCampaign?: boolean;
}) {
  const offerVisible = useCampaignVisibility(
    preview ? undefined : offer?.campaignId,
    preview ? undefined : offer?.endsAt,
  );
  const variantVisible = useCampaignVisibility(
    preview ? undefined : variantOffer?.campaignId,
    preview ? undefined : variantOffer?.endsAt,
  );
  const activeOffer = offerVisible ? offer : null;
  const offerPrice = activeOffer?.conditions.length ? null : activeOffer?.price;
  const variantPrice =
    variantVisible && !offerPrice && !variantOffer?.conditions.length ? variantOffer?.price : null;
  const active = variantPrice ? variantOffer : activeOffer;
  const price = offerPrice ?? variantPrice;
  const previous = price?.regularToman ?? (active ? null : compare);
  const percent = price?.discountPercent ?? getDiscountPercent(previous, sale);
  const final = price?.finalToman ?? sale;

  const compactDiscount = compactCampaign && price && percent !== null;
  const discount = percent !== null && (
    <div
      className={`flex shrink-0 items-center justify-end whitespace-nowrap text-xs text-[var(--sf-color-muted)] ${inline ? 'gap-1 sm:gap-2' : 'gap-2'}`}
    >
      <del className="line-through">
        {formatTomanPrice(previous == null ? null : previous + (price ? extra : 0))}
      </del>
      <DiscountBadge percent={percent} />
    </div>
  );
  const amount = (
    <p
      className={percent !== null ? `${priceClassName} sf-catalog-price__reduced` : priceClassName}
    >
      {variantPrice && <span className="me-1 text-[0.6875rem] font-normal">از</span>}
      {formatTomanPrice(final === null ? null : final + extra)}
    </p>
  );

  return (
    <>
      {showCampaignDetails && active && (
        <div className={compactCampaign ? 'w-full min-w-0' : undefined}>
          <CampaignTag name={active.name} compact={compactCampaign} />
        </div>
      )}
      {compactDiscount ? (
        <div className="grid min-w-0 justify-items-center gap-0.5">
          <div className="flex flex-wrap items-center justify-center gap-x-1.5 gap-y-0.5">
            {amount}
            <DiscountBadge percent={percent} compact />
          </div>
          <del className="text-[0.6875rem] leading-4 text-[var(--sf-color-muted)] line-through">
            {formatTomanPrice(price.regularToman + extra)}
          </del>
        </div>
      ) : inline && discount ? (
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 whitespace-nowrap">
          {amount}
          {discount}
        </div>
      ) : (
        <>
          {discount}
          {amount}
        </>
      )}
      {showCampaignDetails && details && price && (
        <p className="text-xs text-[var(--sf-color-muted)]">
          تخفیف هر واحد {formatTomanPrice(price.discountToman)}
        </p>
      )}
      {showCampaignDetails && active && !price && active.conditions.length > 0 && (
        <p className="text-xs leading-5 text-[var(--sf-color-muted)]">
          {active.conditions
            .map((condition) => catalogOfferConditionLabel(condition, active.minimumToman))
            .join('، ')}
        </p>
      )}
    </>
  );
}
