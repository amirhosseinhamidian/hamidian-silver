import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';

export function campaignTextBackground(display: PublicCampaignBanner['display']) {
  const opacity = display?.textBackgroundOpacity ?? (display?.textBackgroundColor ? 100 : 0);
  if (!opacity) return undefined;
  const alpha = Math.round((opacity * 255) / 100)
    .toString(16)
    .padStart(2, '0');
  return `${display?.textBackgroundColor ?? '#161616'}${alpha}`;
}
