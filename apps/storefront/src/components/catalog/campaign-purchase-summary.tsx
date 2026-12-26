'use client';

import type { components } from '@hamidian/contracts';
import { CampaignQuotaProgress } from '@/components/catalog/campaign-quota-progress';
import { Countdown } from '@/components/layout/storefront-announcement';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import { catalogOfferConditionLabel } from '@/lib/catalog/offer-conditions';
import { formatTomanPrice } from '@/lib/catalog/presentation';

type Offer = components['schemas']['CatalogCampaignOfferDto'];
type Quota = components['schemas']['PublicCampaignQuotaDto'];

export function CampaignPurchaseSummary({
  offer,
  quota,
  preview = false,
}: {
  offer: Offer | null;
  quota?: Quota | null;
  preview?: boolean;
}) {
  const offerVisible = useCampaignVisibility(
    preview ? undefined : offer?.campaignId,
    preview ? undefined : offer?.endsAt,
  );
  const quotaVisible = useCampaignVisibility(
    preview ? undefined : quota?.campaignId,
    preview ? undefined : quota?.endsAt,
  );
  const deadlineVisible = useCampaignVisibility(undefined, offer?.countdownEndsAt);
  const activeOffer = offerVisible ? offer : null;
  const activeQuota = quotaVisible ? quota : null;
  if (!activeOffer && !activeQuota) return null;

  const name = activeOffer?.name ?? activeQuota?.name;
  return (
    <section
      aria-label="پیشنهاد کمپین برای انتخاب فعلی"
      className="mt-4 space-y-2 rounded-xl border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] p-3 text-sm"
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="font-semibold">{name}</h3>
        {activeOffer?.price && (
          <span className="text-xs">
            تخفیف هر واحد <bdi>{formatTomanPrice(activeOffer.price.discountToman)}</bdi>
          </span>
        )}
      </div>
      {activeOffer && !activeOffer.price && activeOffer.conditions.length > 0 && (
        <div className="space-y-1 text-xs leading-6">
          <ul className="list-disc ps-4">
            {activeOffer.conditions.map((condition) => (
              <li key={condition}>
                {catalogOfferConditionLabel(condition, activeOffer.minimumToman)}
              </li>
            ))}
          </ul>
          <p>مبلغ پیشنهاد پس از بررسی شرایط در سبد خرید مشخص می‌شود.</p>
        </div>
      )}
      {activeQuota && <CampaignQuotaProgress quota={activeQuota} compact preview={preview} />}
      {activeQuota && activeQuota.remaining === 0 && !activeOffer && (
        <p className="text-xs">خرید با قیمت عادی در دسترس است.</p>
      )}
      {activeOffer?.countdownEndsAt && deadlineVisible && (
        <Countdown
          key={activeOffer.countdownEndsAt}
          announcement={{
            enabled: true,
            message: activeOffer.name,
            countdown: { mode: 'deadline', endsAt: activeOffer.countdownEndsAt },
          }}
        />
      )}
    </section>
  );
}
