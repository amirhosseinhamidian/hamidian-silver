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
  extra = 0,
  priceClassName,
  details = false,
  preview = false,
  showCampaignDetails = true,
}: {
  sale: number | null;
  compare?: number | null;
  offer?: Offer | null;
  extra?: number;
  priceClassName: string;
  details?: boolean;
  preview?: boolean;
  showCampaignDetails?: boolean;
}) {
  const visible = useCampaignVisibility(
    preview ? undefined : offer?.campaignId,
    preview ? undefined : offer?.endsAt,
  );
  const active = visible ? offer : null;
  const price = active?.conditions.length ? null : active?.price;
  const previous = price?.regularToman ?? (active ? null : compare);
  const percent = price?.discountPercent ?? getDiscountPercent(previous, sale);
  const final = price?.finalToman ?? sale;

  return (
    <>
      {showCampaignDetails && active && (
        <div>
          <CampaignTag name={active.name} />
        </div>
      )}
      {percent !== null && (
        <div className="flex items-center justify-end gap-2 text-xs text-[var(--sf-color-muted)]">
          <del className="line-through">
            {formatTomanPrice(previous == null ? null : previous + (price ? extra : 0))}
          </del>
          <DiscountBadge percent={percent} />
        </div>
      )}
      <p
        className={
          percent !== null ? `${priceClassName} sf-catalog-price__reduced` : priceClassName
        }
      >
        {formatTomanPrice(final === null ? null : final + extra)}
      </p>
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
