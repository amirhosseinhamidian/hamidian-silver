'use client';

import Link from 'next/link';
import { CampaignArtwork } from '@/components/home/campaign-artwork';
import { campaignPlacementMotion } from '@/components/layout/campaign-placement-motion';
import { campaignTextBackground } from '@/components/layout/campaign-placement-style';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';

export function CampaignBanner({
  banner,
  contained = true,
  preview = false,
}: {
  banner: PublicCampaignBanner;
  contained?: boolean;
  preview?: boolean;
}) {
  const visible = useCampaignVisibility(
    preview ? undefined : banner.campaignId,
    preview ? undefined : banner.endsAt,
    preview ? undefined : banner.publicationVersion,
  );
  if (!visible) return null;

  const { display } = banner;
  const title = display?.title ?? banner.name;
  const color =
    banner.textColor ?? (display?.backgroundColor || display?.gradientColor ? '#fff' : undefined);
  const artwork = Boolean(banner.media?.url || banner.mobileMedia?.url || banner.stillMedia?.url);
  const fill =
    display?.backgroundColor ?? (display?.gradientColor ? '#161616' : 'var(--sf-color-surface)');
  const buttonStyle = display?.ctaStyle ?? 'OUTLINE';
  return (
    <aside aria-label={title} className={contained ? 'sf-container pt-6' : 'mb-6'}>
      <div
        className="relative isolate flex min-w-0 flex-col items-start gap-4 overflow-hidden rounded-sm border border-[var(--sf-color-border)] p-4 sm:flex-row sm:items-center sm:gap-6 sm:p-6"
        style={{
          color,
          backgroundColor: fill,
          backgroundImage: display?.gradientColor
            ? `linear-gradient(to left, ${fill}, ${display.gradientColor})`
            : undefined,
        }}
      >
        {artwork && (
          <CampaignArtwork
            key={`${banner.media?.url}:${banner.mobileMedia?.url}:${banner.stillMedia?.url}`}
            artwork={banner}
            sizes="(max-width: 639px) 100vw, 160px"
            className="relative h-28 w-full shrink-0 overflow-hidden rounded-sm sm:h-24 sm:w-40"
            contain={display?.mediaFit === 'CONTAIN'}
            overlay={display?.overlay}
          />
        )}
        {display?.showText !== false && (
          <div
            className={`min-w-0 flex-1 rounded-sm [overflow-wrap:anywhere] ${campaignPlacementMotion(display?.motion)}`}
            style={{ backgroundColor: campaignTextBackground(display) }}
          >
            <p className="text-base font-semibold">{title}</p>
            <p
              className={`mt-1 whitespace-pre-line text-sm leading-7 ${color ? '' : 'text-[var(--sf-color-muted)]'}`}
            >
              {banner.message}
            </p>
          </div>
        )}
        {banner.ctaPath && banner.ctaLabel && (
          <Link
            className={`max-w-full rounded-sm border px-4 py-2 text-sm font-medium [overflow-wrap:anywhere] hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 ${buttonStyle === 'LINK' ? 'border-transparent underline' : 'border-current'}`}
            style={
              buttonStyle === 'SOLID'
                ? { backgroundColor: color ?? '#161616', color: color ? fill : '#ffffff' }
                : undefined
            }
            href={banner.ctaPath}
            prefetch={preview ? false : undefined}
          >
            {banner.ctaLabel}
          </Link>
        )}
      </div>
    </aside>
  );
}
