'use client';

import { HomepageHero, type HomepageSlide } from '@/components/home/homepage-hero';
import { campaignTextBackground } from '@/components/layout/campaign-placement-style';
import { useCampaignVisibility } from '@/lib/campaigns/campaign-visibility';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';
import type { PublicHomepageHeroSlide } from '@/lib/home/public-homepage';

export function HomepageFestivalHero({
  primarySlides,
  festival,
  preview = false,
}: {
  primarySlides: PublicHomepageHeroSlide[];
  festival?: PublicCampaignBanner | null;
  preview?: boolean;
}) {
  const visible = useCampaignVisibility(
    preview ? undefined : festival?.campaignId,
    preview ? undefined : festival?.endsAt,
    preview ? undefined : festival?.publicationVersion,
  );
  const activeFestival = visible && festival?.media?.url ? festival : null;
  const slides: HomepageSlide[] = [...primarySlides];
  if (activeFestival) {
    const { display } = activeFestival;
    const position = Math.min((display?.homePosition ?? 100) - 1, slides.length);
    const fill = display?.backgroundColor ?? '#161616';
    slides.splice(position, 0, {
      title: display?.title ?? activeFestival.name,
      subtitle: activeFestival.message,
      actionLabel: activeFestival.ctaLabel,
      actionHref: activeFestival.ctaPath,
      actionStyle: display?.ctaStyle,
      motion: display?.motion,
      contentColor: activeFestival.textColor ?? '#ffffff',
      background: display?.gradientColor
        ? `linear-gradient(to left, ${fill}, ${display.gradientColor})`
        : fill,
      textBackground: campaignTextBackground(display),
      media: activeFestival.media,
      festivalArtwork: { ...activeFestival, fit: display?.mediaFit },
      overlay: display?.overlay,
      showText: display?.showText,
    });
  }
  return (
    <HomepageHero
      key={activeFestival?.campaignId ?? 'homepage'}
      slides={slides}
      label="اسلایدهای اصلی فروشگاه"
      fallbackTitle="گالری حمیدیان"
      preload={!preview}
      preview={preview}
      autoPlay={!preview}
      compact={preview}
      headingLevel={preview ? 2 : 1}
    />
  );
}
