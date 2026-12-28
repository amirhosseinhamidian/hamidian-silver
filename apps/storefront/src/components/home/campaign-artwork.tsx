'use client';

import { useState, useSyncExternalStore } from 'react';
import { getImageProps } from 'next/image';
import { isDevelopmentPublicImage } from '@/lib/media/development-public-image';
import type { PublicCampaignBanner } from '@/lib/home/public-campaign-banner';

export type FestivalArtwork = Pick<PublicCampaignBanner, 'media' | 'mobileMedia' | 'stillMedia'> & {
  fit?: 'COVER' | 'CONTAIN';
};

type ArtworkAsset = NonNullable<PublicCampaignBanner['media']>;
const unavailable = '/images/image-unavailable.svg';

function artworkImage(asset: ArtworkAsset & { url: string }, sizes: string) {
  return getImageProps({
    src: asset.url,
    alt: asset.altText ?? '',
    fill: true,
    sizes,
    unoptimized: asset.mimeType === 'image/gif' || isDevelopmentPublicImage(asset.url),
  }).props;
}

function sourceProps(asset: ArtworkAsset | null | undefined, sizes: string) {
  if (!asset?.url) return {};
  const { src, srcSet } = artworkImage({ ...asset, url: asset.url }, sizes);
  return { srcSet: srcSet ?? src, ...(srcSet ? { sizes } : {}) };
}

const mobileQuery = '(max-width: 639px)';
const reducedMotionQuery = '(prefers-reduced-motion: reduce)';
const artworkMode = () =>
  Number(Boolean(window.matchMedia?.(mobileQuery).matches)) +
  2 * Number(Boolean(window.matchMedia?.(reducedMotionQuery).matches));

function subscribeToArtworkMode(notify: () => void) {
  if (!window.matchMedia) return () => {};
  const queries = [window.matchMedia(mobileQuery), window.matchMedia(reducedMotionQuery)];
  for (const query of queries) query.addEventListener('change', notify);
  return () => {
    for (const query of queries) query.removeEventListener('change', notify);
  };
}

export function CampaignArtwork({
  artwork,
  className,
  sizes,
  preload = false,
  contain = false,
  overlay,
}: {
  artwork: FestivalArtwork;
  className: string;
  sizes: string;
  preload?: boolean;
  contain?: boolean;
  overlay?: 'NONE' | 'SOFT' | 'STRONG';
}) {
  const [playing, setPlaying] = useState(true);
  const [failures, setFailures] = useState(0);
  const { media, mobileMedia, stillMedia } = artwork;
  const animated = [media, mobileMedia].some(
    (asset) => asset?.url && asset.mimeType === 'image/gif',
  );
  const poster = [media, stillMedia, mobileMedia].find(
    (asset) => asset?.url && asset.mimeType !== 'image/gif',
  );
  const mode = useSyncExternalStore(subscribeToArtworkMode, artworkMode, () => 0);
  const mobile = mode % 2 === 1;
  const reduced = mode >= 2;
  const showSources = playing && failures === 0;
  const preferred = (mobile && mobileMedia?.url ? mobileMedia : media) ?? poster;
  const fallback = (!showSources ? stillMedia : poster) ?? poster;
  const visibleAsset = !showSources
    ? fallback
    : preferred?.mimeType === 'image/gif'
      ? reduced
        ? (stillMedia ?? poster)
        : stillMedia?.url
          ? preferred
          : poster
      : preferred;
  if (!fallback?.url) return null;
  const image = artworkImage(
    { ...fallback, url: failures > 1 ? unavailable : fallback.url },
    sizes,
  );
  const fallbackImage = failures > 1 ? { ...image, src: unavailable, srcSet: undefined } : image;

  return (
    <div className={className}>
      <picture className="absolute inset-0">
        {showSources &&
          mobileMedia?.url &&
          (mobileMedia.mimeType === 'image/gif' ? (
            stillMedia?.url && (
              <>
                <source
                  media={`${mobileQuery} and ${reducedMotionQuery}`}
                  {...sourceProps(stillMedia, sizes)}
                />
                <source media={mobileQuery} {...sourceProps(mobileMedia, sizes)} />
              </>
            )
          ) : (
            <source media={mobileQuery} {...sourceProps(mobileMedia, sizes)} />
          ))}
        {showSources &&
          media?.url &&
          (media.mimeType === 'image/gif' ? (
            stillMedia?.url && (
              <>
                <source media={reducedMotionQuery} {...sourceProps(stillMedia, sizes)} />
                <source {...sourceProps(media, sizes)} />
              </>
            )
          ) : (
            <source {...sourceProps(media, sizes)} />
          ))}
        {/* A media-aware source selects the first hero image before it is requested. */}
        <img
          {...fallbackImage}
          alt={visibleAsset?.altText ?? ''}
          loading={preload ? 'eager' : 'lazy'}
          fetchPriority={preload ? 'high' : undefined}
          className={contain || artwork.fit === 'CONTAIN' ? 'object-contain' : 'object-cover'}
          onError={() =>
            setFailures((count) =>
              count === 0 && stillMedia?.url && visibleAsset?.url !== stillMedia.url ? 1 : 2,
            )
          }
        />
      </picture>
      {(overlay === 'SOFT' || overlay === 'STRONG') && (
        <div
          aria-hidden="true"
          className={`pointer-events-none absolute inset-0 ${overlay === 'SOFT' ? 'bg-black/30' : 'bg-black/60'}`}
        />
      )}
      {animated && stillMedia?.url && failures === 0 && (
        <button
          type="button"
          className="absolute bottom-1 end-1 z-10 grid size-8 place-items-center rounded-sm bg-black text-white focus-visible:outline-2 focus-visible:outline-offset-2 motion-reduce:hidden"
          aria-label={playing ? 'توقف پخش تصویر کمپین' : 'پخش تصویر کمپین'}
          onClick={() => setPlaying((current) => !current)}
        >
          <span aria-hidden="true">{playing ? 'Ⅱ' : '▶'}</span>
        </button>
      )}
    </div>
  );
}
