import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Campaign, Prisma } from '../../generated/prisma/client';

export function festivalActivities(festivalId: string) {
  return {
    OR: [
      { salesFestivalId: festivalId },
      { relatedFestivalId: festivalId },
      { relatedSalesCampaign: { salesFestivalId: festivalId } },
    ],
  } satisfies Prisma.CampaignWhereInput;
}

export function sellableFestivalOwner(now: Date): Prisma.CampaignWhereInput {
  return {
    OR: [
      { salesFestivalId: null },
      {
        salesFestival: {
          status: 'ACTIVE',
          archivedAt: null,
          startsAt: { lte: now },
          endsAt: { gt: now },
        },
      },
    ],
  };
}

export function overlappingActivityWindow(
  activity: Pick<Campaign, 'startsAt' | 'endsAt'>,
  festival: Pick<Campaign, 'startsAt' | 'endsAt'>,
  now: Date,
) {
  return (
    Math.max(+activity.startsAt, +festival.startsAt, +now) <
    Math.min(+activity.endsAt, +festival.endsAt)
  );
}

export async function assertFestivalActivityAvailable(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  now: Date,
  publishing: boolean,
) {
  const { salesFestivalId, relatedFestivalId, relatedSalesCampaignId } = campaign;
  const indirect =
    relatedSalesCampaignId &&
    (await tx.campaign.findUnique({
      where: { id: relatedSalesCampaignId },
      select: { salesFestivalId: true },
    }));
  const ids = [
    ...new Set([salesFestivalId, relatedFestivalId, indirect ? indirect.salesFestivalId : null]),
  ].filter((id): id is string => Boolean(id));
  if (!ids.length) return;
  const festivals = await tx.campaign.findMany({
    where: { id: { in: ids } },
    select: { status: true, archivedAt: true, startsAt: true, endsAt: true },
  });
  if (
    festivals.some(
      ({ archivedAt, status, endsAt }) => archivedAt || status === 'ENDED' || endsAt <= now,
    )
  )
    throw new ConflictException('A linked festival has ended. Review the activity relationship.');
  if (festivals.some(({ status }) => status === 'PAUSED'))
    throw new ConflictException('A linked festival is paused. Resume the festival first.');
  if (
    salesFestivalId &&
    festivals.some((festival) => !overlappingActivityWindow(campaign, festival, now))
  )
    throw new BadRequestException('The sales offer needs time within the linked festival window.');
  if (
    salesFestivalId &&
    publishing &&
    festivals.some(({ status, startsAt }) => status !== 'ACTIVE' || startsAt > now)
  )
    throw new ConflictException(
      'The linked festival must be active before publishing this sales offer.',
    );
}
