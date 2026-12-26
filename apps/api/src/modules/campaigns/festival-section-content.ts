import { BadRequestException } from '@nestjs/common';
import type { Campaign, Prisma } from '../../generated/prisma/client';
import { PublicCatalogSort } from '../catalog/dto/public-catalog-query.dto';
import { assertAvailableCampaignDestination } from '../growth-attribution/campaign-destination';
import { parseCampaignDestination } from '../growth-attribution/campaign-links.service';
import { parseTehranDate } from './campaign-calendar';
import { festivalActivities } from './festival-activities';
import type {
  FestivalDesignDto,
  FestivalSectionDto,
  PublicFestivalSectionDto,
} from './dto/festival-design.dto';

const origin = 'https://campaign.invalid';
export const festivalProductAnchor = '#campaign-products';
const sectionAnchor = /^#festival-section-([a-z0-9][a-z0-9-]{0,63})$/;

export function festivalSectionId({ id, kind }: FestivalSectionDto) {
  return id ?? kind.toLowerCase();
}

export function festivalActionPath(path: string) {
  if (path === festivalProductAnchor || sectionAnchor.test(path)) return path;
  const url = parseCampaignDestination(origin, path);
  if (url.hash || url.searchParams.has('page') || url.href.length - origin.length > 220)
    throw new BadRequestException('Choose a public storefront path or a festival section.');
  return url.href.slice(origin.length);
}

export function festivalSectionWindow(campaign: Campaign, section: FestivalSectionDto) {
  return {
    start: section.startsTehran ? parseTehranDate(section.startsTehran) : campaign.startsAt,
    end: section.endsTehran ? parseTehranDate(section.endsTehran) : campaign.endsAt,
  };
}

export async function festivalCountdownEnd(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  section: FestivalSectionDto,
) {
  const countdown = section.countdown;
  if (!countdown || countdown.mode === 'FESTIVAL_END') return campaign.endsAt;
  const { start, end } = festivalSectionWindow(campaign, section);
  if (countdown.mode === 'CUSTOM') {
    const date = countdown.endsTehran && parseTehranDate(countdown.endsTehran);
    return date && date > start && date <= end ? date : null;
  }
  if (!countdown.activityId) return null;
  const activity = await tx.campaign.findFirst({
    where: {
      id: { equals: countdown.activityId, not: campaign.id },
      ...festivalActivities(campaign.id),
      archivedAt: null,
      status: { not: 'ENDED' },
      startsAt: { lt: end },
      endsAt: { gt: start, lte: end },
    },
    select: { endsAt: true },
  });
  return activity?.endsAt ?? null;
}

export async function validateFestivalContent(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  design: FestivalDesignDto,
  salesLandingEnabled: boolean,
) {
  const targets = new Map(
    design.sections
      .filter(({ enabled }) => enabled)
      .map((section) => [festivalSectionId(section), section]),
  );
  const destinations = new Set<string>();
  for (const section of design.sections) {
    if (section.productSource && section.kind !== 'PICKS')
      throw new BadRequestException('Only featured products can change their product source.');
    if (section.countdown) {
      const { mode, activityId, endsTehran } = section.countdown;
      if (
        section.kind !== 'COUNTDOWN' ||
        Boolean(activityId) !== (mode === 'ACTIVITY_END') ||
        Boolean(endsTehran) !== (mode === 'CUSTOM') ||
        (section.enabled && !(await festivalCountdownEnd(tx, campaign, section)))
      ) {
        throw new BadRequestException(
          'Choose a countdown deadline inside the section window and an available linked activity.',
        );
      }
    }
    if (!section.enabled) continue;
    const { start, end } = festivalSectionWindow(campaign, section);
    const paths = [
      ...(section.slides ?? []).map(({ actionPath }) => actionPath),
      ...(section.entries ?? []).map(({ actionPath }) => actionPath),
    ];
    for (const path of paths) {
      if (!path || path === festivalProductAnchor) continue;
      if (path.startsWith('#')) {
        const targetId = sectionAnchor.exec(path)?.[1];
        const target = targetId ? targets.get(targetId) : undefined;
        if (!target || target === section || target.kind === 'PRODUCTS')
          throw new BadRequestException(
            'Choose an active destination section with a compatible time window.',
          );
        const window = festivalSectionWindow(campaign, target);
        if (window.start > start || window.end < end)
          throw new BadRequestException(
            'Choose an active destination section with a compatible time window.',
          );
      } else {
        destinations.add(path);
      }
    }
  }
  const now = new Date();
  for (const path of destinations)
    await assertAvailableCampaignDestination(
      tx,
      parseCampaignDestination(origin, path),
      now,
      salesLandingEnabled,
    );
}

export function sectionProductCriteria(source: FestivalSectionDto['productSource']) {
  return source === 'BEST_SELLING'
    ? { selected: { sort: PublicCatalogSort.BEST_SELLING }, qualifiedSalesOnly: true }
    : { selected: {}, qualifiedSalesOnly: false };
}

export function hasFestivalSectionContent(
  section: PublicFestivalSectionDto,
  needsRankedProducts = false,
) {
  if (section.kind === 'HERO')
    return section.slides?.some(({ media }) => Boolean(media?.url)) ?? false;
  if (section.kind === 'COUNTDOWN') return Boolean(section.countdownEndsAt);
  if (section.kind === 'PRODUCTS') return true;
  if (needsRankedProducts) return Boolean(section.products?.length);
  return Boolean(
    section.description ||
    section.artwork?.media?.url ||
    section.products?.length ||
    section.entries?.length ||
    section.categories?.length,
  );
}

export function removeUnavailableSectionLinks(sections: PublicFestivalSectionDto[]) {
  const anchors = new Set(
    sections.filter(({ empty }) => !empty).map(({ id }) => `#festival-section-${id}`),
  );
  const usable = (path?: string) =>
    path?.startsWith('#') && path !== festivalProductAnchor && !anchors.has(path)
      ? undefined
      : path;
  return sections.map((section) => ({
    ...section,
    ...(section.slides
      ? {
          slides: section.slides.map((slide) => {
            const actionPath = usable(slide.actionPath);
            return slide.actionPath && !actionPath
              ? { ...slide, actionPath: undefined, actionLabel: undefined }
              : slide;
          }),
        }
      : {}),
    ...(section.entries
      ? {
          entries: section.entries.map((entry) => ({
            ...entry,
            actionPath: usable(entry.actionPath),
          })),
        }
      : {}),
  }));
}
