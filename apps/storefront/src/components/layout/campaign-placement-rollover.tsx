'use client';

import { useRouter } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import { refreshCampaignRoute } from '@/lib/campaigns/refresh-campaign-route';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';

export function CampaignPlacementRollover({
  announcement,
  navigation,
}: {
  announcement?: PublicCampaignBanner | null;
  navigation?: PublicCampaignBanner | null;
}) {
  const router = useRouter();
  const announcementVisible = useCampaignVisibility(
    announcement?.campaignId,
    announcement?.endsAt,
    announcement?.publicationVersion,
  );
  const navigationVisible = useCampaignVisibility(
    navigation?.campaignId,
    navigation?.endsAt,
    navigation?.publicationVersion,
  );
  const invalid = [announcementVisible ? null : announcement, navigationVisible ? null : navigation]
    .flatMap((placement) =>
      placement
        ? [
            `${placement.campaignId ?? ''}:${placement.endsAt}:${placement.publicationVersion ?? ''}`,
          ]
        : [],
    )
    .join('|');
  const lastRefresh = useRef('');

  useEffect(() => {
    if (lastRefresh.current === invalid) return;
    lastRefresh.current = invalid;
    if (invalid) refreshCampaignRoute(() => router.refresh());
  }, [invalid, router]);

  return null;
}
