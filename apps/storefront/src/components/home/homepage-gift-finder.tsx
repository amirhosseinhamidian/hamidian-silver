import { FiArrowLeft } from 'react-icons/fi';
import { ResponsiveHeroImage } from '@/components/media/responsive-hero-image';
import { ButtonLink } from '@/components/ui/button';
import { giftEntryHref } from '@/lib/catalog/gift-finder';
import type { PublicHomepageGiftFinder } from '@/lib/home/public-homepage';

const defaultImage = '/images/gift-finder/home/intro-silver.webp';

export function HomepageGiftFinder({ intro }: Readonly<{ intro: PublicHomepageGiftFinder }>) {
  const { desktopMedia, mobileMedia, title, eyebrow, description, actionLabel, note } = intro;
  const desktopSrc = desktopMedia?.url ?? mobileMedia?.url ?? defaultImage;

  return (
    <div className="grid overflow-hidden rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)] lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      <div className="flex min-w-0 flex-col items-center justify-center px-4 py-5 text-center sm:px-8 lg:items-start lg:px-10 lg:text-start">
        {eyebrow && (
          <p className="text-xs font-medium text-[var(--sf-color-muted)] sm:text-sm">{eyebrow}</p>
        )}
        <h2
          id="homepage-gift-finder-title"
          className="mt-1 text-[1.4rem] leading-8 font-bold sm:text-3xl sm:leading-10 lg:max-w-[18ch] lg:text-4xl lg:leading-12"
        >
          {title}
        </h2>
        <p className="mt-2 max-w-md text-sm leading-6 text-[var(--sf-color-muted)] sm:leading-7">
          {description}
        </p>
        <ButtonLink
          href={giftEntryHref('homepage')}
          prefetch={false}
          variant="solid"
          className="mt-4 w-full lg:w-auto lg:min-w-64"
          data-gift-home-action="cta"
        >
          {actionLabel} <FiArrowLeft aria-hidden="true" className="size-4 shrink-0" />
        </ButtonLink>
        {note && <p className="mt-2 text-xs leading-5 text-[var(--sf-color-muted)]">{note}</p>}
      </div>
      <div className="relative order-first aspect-[2/1] min-h-40 overflow-hidden lg:order-last lg:aspect-auto lg:min-h-[18.75rem]">
        <ResponsiveHeroImage
          desktopSrc={desktopSrc}
          mobileSrc={mobileMedia?.url}
          alt=""
          sizes="(min-width: 1440px) 750px, (min-width: 1024px) 55vw, 94vw"
        />
      </div>
    </div>
  );
}
