import { unstable_cache } from 'next/cache';
import { cache } from 'react';

import { createServerApiClient } from '@/lib/api/server-client';
import {
  STOREFRONT_BRAND_NAME,
  STOREFRONT_DEFAULT_DESCRIPTION,
  STOREFRONT_DEFAULT_TITLE,
  STOREFRONT_TITLE_TEMPLATE,
} from '@/lib/brand/identity';

export type PublicSiteSettings = Readonly<{
  giftFinderEnabled?: boolean;
  headerCategories: readonly Readonly<{ id: string; label: string; slug: string }>[];
  announcement: Readonly<{
    enabled: boolean;
    message: string | null;
    countdownMode: 'NONE' | 'FIXED' | 'DEADLINE';
    durationSeconds: number | null;
    endsAt: string | null;
    ctaLabel: string | null;
    ctaHref: string | null;
  }>;
  catalogHeroEnabled: boolean;
  catalogHeroTitle: string | null;
  catalogHeroSubtitle: string | null;
  catalogHeroMedia: Readonly<{ url: string | null; altText: string | null }> | null;
  catalogHeroMobileMedia: Readonly<{ url: string | null; altText: string | null }> | null;
  galleryName: string | null;
  footerAbout: string | null;
  contactAddress: string | null;
  contactPhoneNumbers: readonly string[];
  contactEmail: string | null;
  instagramUrl: string | null;
  telegramUrl: string | null;
  baleUrl: string | null;
  seoSiteName?: string;
  seoDefaultTitle?: string;
  seoTitleTemplate?: string;
  seoDefaultDescription?: string;
  seoDefaultOgMedia?: Readonly<{ url: string | null; altText: string | null }> | null;
  seoOrganizationName?: string;
  seoOrganizationLogoMedia?: Readonly<{ url: string | null; altText: string | null }> | null;
  seoSocialProfileUrls?: readonly string[];
  seoHomeTitle?: string | null;
  seoHomeDescription?: string | null;
  seoHomeOgMedia?: Readonly<{ url: string | null; altText: string | null }> | null;
}>;

const DEFAULT_PUBLIC_SITE_SETTINGS: PublicSiteSettings = {
  headerCategories: [],
  announcement: {
    enabled: false,
    message: null,
    countdownMode: 'NONE',
    durationSeconds: null,
    endsAt: null,
    ctaLabel: null,
    ctaHref: null,
  },
  catalogHeroEnabled: false,
  catalogHeroTitle: null,
  catalogHeroSubtitle: null,
  catalogHeroMedia: null,
  catalogHeroMobileMedia: null,
  galleryName: null,
  footerAbout: null,
  contactAddress: null,
  contactPhoneNumbers: [],
  contactEmail: null,
  instagramUrl: null,
  telegramUrl: null,
  baleUrl: null,
  seoSiteName: STOREFRONT_BRAND_NAME,
  seoDefaultTitle: STOREFRONT_DEFAULT_TITLE,
  seoTitleTemplate: STOREFRONT_TITLE_TEMPLATE,
  seoDefaultDescription: STOREFRONT_DEFAULT_DESCRIPTION,
  seoDefaultOgMedia: null,
  seoOrganizationName: STOREFRONT_BRAND_NAME,
  seoOrganizationLogoMedia: null,
  seoSocialProfileUrls: [],
  seoHomeTitle: null,
  seoHomeDescription: null,
  seoHomeOgMedia: null,
};

type UnknownRecord = Record<string, unknown>;

function record(value: unknown): UnknownRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

function nullableText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value : null;
}

function siteSettingsMedia(value: unknown): Readonly<{
  url: string | null;
  altText: string | null;
}> | null {
  const media = record(value);
  return media ? { url: nullableText(media.url), altText: nullableText(media.altText) } : null;
}

function stringList(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((entry) => {
    const text = nullableText(entry);
    return text ? [text] : [];
  });
}

function parsePublicSettings(value: unknown): PublicSiteSettings | null {
  const source = record(value);
  const announcement = record(source?.announcement);
  if (!source || !announcement || typeof source.catalogHeroEnabled !== 'boolean') return null;
  const mode = nullableText(announcement.countdownMode);
  if (mode !== 'NONE' && mode !== 'FIXED' && mode !== 'DEADLINE') return null;

  const rawCategories = Array.isArray(source.headerCategories) ? source.headerCategories : [];
  const headerCategories = rawCategories.flatMap((entry) => {
    const category = record(entry);
    const id = nullableText(category?.id);
    const label = nullableText(category?.label);
    const slug = nullableText(category?.slug);
    return id && label && slug ? [{ id, label, slug }] : [];
  });
  if (headerCategories.length !== rawCategories.length) return null;

  const rawPhones = Array.isArray(source.contactPhoneNumbers) ? source.contactPhoneNumbers : [];
  if (rawPhones.some((phone) => typeof phone !== 'string')) return null;
  const rawMedia = source.catalogHeroMedia;
  const media = rawMedia === null ? null : record(rawMedia);
  if (rawMedia !== null && !media) return null;
  const rawMobileMedia = source.catalogHeroMobileMedia;
  const mobileMedia = rawMobileMedia === null ? null : record(rawMobileMedia);
  if (rawMobileMedia !== null && !mobileMedia) return null;

  return {
    headerCategories,
    giftFinderEnabled: source.giftFinderEnabled !== false,
    announcement: {
      enabled: announcement.enabled === true,
      message: nullableText(announcement.message),
      countdownMode: mode,
      durationSeconds:
        typeof announcement.durationSeconds === 'number' &&
        Number.isFinite(announcement.durationSeconds)
          ? announcement.durationSeconds
          : null,
      endsAt: nullableText(announcement.endsAt),
      ctaLabel: nullableText(announcement.ctaLabel),
      ctaHref: nullableText(announcement.ctaHref),
    },
    catalogHeroEnabled: source.catalogHeroEnabled,
    catalogHeroTitle: nullableText(source.catalogHeroTitle),
    catalogHeroSubtitle: nullableText(source.catalogHeroSubtitle),
    catalogHeroMedia: media
      ? { url: nullableText(media.url), altText: nullableText(media.altText) }
      : null,
    catalogHeroMobileMedia: mobileMedia
      ? { url: nullableText(mobileMedia.url), altText: nullableText(mobileMedia.altText) }
      : null,
    galleryName: nullableText(source.galleryName),
    footerAbout: nullableText(source.footerAbout),
    contactAddress: nullableText(source.contactAddress),
    contactPhoneNumbers: rawPhones as string[],
    contactEmail: nullableText(source.contactEmail),
    instagramUrl: nullableText(source.instagramUrl),
    telegramUrl: nullableText(source.telegramUrl),
    baleUrl: nullableText(source.baleUrl),
    seoSiteName: nullableText(source.seoSiteName) ?? DEFAULT_PUBLIC_SITE_SETTINGS.seoSiteName,
    seoDefaultTitle:
      nullableText(source.seoDefaultTitle) ?? DEFAULT_PUBLIC_SITE_SETTINGS.seoDefaultTitle,
    seoTitleTemplate:
      nullableText(source.seoTitleTemplate) ?? DEFAULT_PUBLIC_SITE_SETTINGS.seoTitleTemplate,
    seoDefaultDescription:
      nullableText(source.seoDefaultDescription) ??
      DEFAULT_PUBLIC_SITE_SETTINGS.seoDefaultDescription,
    seoDefaultOgMedia: siteSettingsMedia(source.seoDefaultOgMedia),
    seoOrganizationName:
      nullableText(source.seoOrganizationName) ?? DEFAULT_PUBLIC_SITE_SETTINGS.seoOrganizationName,
    seoOrganizationLogoMedia: siteSettingsMedia(source.seoOrganizationLogoMedia),
    seoSocialProfileUrls: stringList(source.seoSocialProfileUrls),
    seoHomeTitle: nullableText(source.seoHomeTitle),
    seoHomeDescription: nullableText(source.seoHomeDescription),
    seoHomeOgMedia: siteSettingsMedia(source.seoHomeOgMedia),
  };
}

const getCachedPublicSiteSettings = unstable_cache(
  async (apiOrigin: string): Promise<PublicSiteSettings> => {
    try {
      const client = createServerApiClient({ apiOrigin });
      const result = await client.GET('/api/v1/site-settings/public');
      if (!result.response.ok || !result.data) return DEFAULT_PUBLIC_SITE_SETTINGS;
      return parsePublicSettings(result.data) ?? DEFAULT_PUBLIC_SITE_SETTINGS;
    } catch {
      return DEFAULT_PUBLIC_SITE_SETTINGS;
    }
  },
  ['storefront-public-site-settings'],
  { revalidate: 60 },
);

export const getPublicSiteSettings = cache(async (): Promise<PublicSiteSettings> => {
  const apiOrigin = process.env.HAMIDIAN_API_ORIGIN;
  return apiOrigin ? getCachedPublicSiteSettings(apiOrigin) : DEFAULT_PUBLIC_SITE_SETTINGS;
});
