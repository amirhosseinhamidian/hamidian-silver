'use client';

import Link from 'next/link';
import { useState } from 'react';
import { FiArrowLeft, FiGift } from 'react-icons/fi';
import { StorefrontImage } from '@/components/media/storefront-image';
import { Button } from '@/components/ui/button';
import { giftEntryHref } from '@/lib/catalog/gift-finder';
import type { PublicHomepageGiftFinder } from '@/lib/home/public-homepage';

const firstIdeas = 4;
const bundledPhotos = new Map([
  ['mother', 'mother.webp'],
  ['partner', 'partner.webp'],
  ['birthday', 'birthday-silver.webp'],
  ['economical', 'economical.webp'],
]);

export function HomepageGiftIdeas({
  presets,
}: Readonly<{ presets: PublicHomepageGiftFinder['presets'] }>) {
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? presets : presets.slice(0, firstIdeas);
  return (
    <>
      <ul id="homepage-gift-ideas" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
        {visible.map(({ slug, title, media }) => {
          const bundledPhoto = bundledPhotos.get(slug);
          const src =
            media?.url ?? (bundledPhoto ? `/images/gift-finder/home/${bundledPhoto}` : null);
          return (
            <li key={slug} className="min-w-0">
              <Link
                href={giftEntryHref('homepage', slug)}
                prefetch={false}
                data-gift-home-action="preset"
                data-gift-home-preset={slug}
                className="group flex h-full flex-col overflow-hidden rounded-[var(--sf-radius-md)] border border-[var(--sf-color-border)] bg-[var(--sf-color-surface)] hover:border-[var(--sf-color-border-strong)]"
              >
                <span className="grid aspect-[2.4/1] w-full place-items-center overflow-hidden bg-[var(--sf-color-surface-emphasis)]">
                  {src ? (
                    <StorefrontImage
                      src={src}
                      width={480}
                      height={200}
                      alt=""
                      loading="lazy"
                      sizes="(min-width: 1440px) 340px, (min-width: 1024px) 24vw, 46vw"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <FiGift aria-hidden="true" className="size-6 text-[var(--sf-color-muted)]" />
                  )}
                </span>
                <span className="flex min-h-11 flex-1 items-center justify-between gap-2 px-2.5 py-1 text-xs font-semibold sm:px-4 sm:text-sm">
                  <span className="wrap-anywhere">{title}</span>{' '}
                  <FiArrowLeft aria-hidden="true" className="size-3.5 shrink-0" />
                </span>
              </Link>
            </li>
          );
        })}
      </ul>
      {presets.length > firstIdeas && (
        <div className="mt-2 text-center">
          <Button
            variant="ghost"
            aria-expanded={expanded}
            aria-controls="homepage-gift-ideas"
            onClick={() => setExpanded(!expanded)}
            className="text-sm underline underline-offset-4"
          >
            {expanded ? 'نمایش ایده‌های کمتر' : 'مشاهده ایده‌های بیشتر'}
          </Button>
        </div>
      )}
    </>
  );
}
