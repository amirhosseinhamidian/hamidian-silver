import { ConflictException } from '@nestjs/common';
import type { Campaign, Prisma } from '../../generated/prisma/client';

export async function lockFestivalWindow(tx: Prisma.TransactionClient) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('festival-publication-window', 0))`;
}

export async function assertFestivalWindowAvailable(
  tx: Prisma.TransactionClient,
  campaign: Pick<Campaign, 'id' | 'startsAt' | 'endsAt'>,
  now: Date,
) {
  const conflict = await tx.campaign.findFirst({
    where: {
      id: { not: campaign.id },
      kind: 'FESTIVAL',
      archivedAt: null,
      status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'] },
      startsAt: { lt: campaign.endsAt },
      endsAt: { gt: campaign.startsAt > now ? campaign.startsAt : now },
    },
    select: { id: true },
  });
  if (conflict)
    throw new ConflictException(
      'Another festival uses the same period. Choose a different time window.',
    );
}

export async function visibleFestivalId(db: Pick<Prisma.TransactionClient, 'campaign'>, now: Date) {
  const festival = await db.campaign.findFirst({
    where: {
      kind: 'FESTIVAL',
      archivedAt: null,
      status: 'ACTIVE',
      startsAt: { lte: now },
      endsAt: { gt: now },
      landing: { isNot: null },
    },
    orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
    select: { id: true },
  });
  return festival?.id;
}

export function excludeOtherFestivals(id: string | undefined): Prisma.CampaignWhereInput {
  const otherActivities = { kind: { not: 'FESTIVAL' } } as const;
  return { OR: id === undefined ? [otherActivities] : [otherActivities, { id }] };
}

export function scheduledFestivalWindow(now: Date) {
  return {
    kind: 'FESTIVAL',
    managementPurpose: null,
    archivedAt: null,
    status: 'SCHEDULED',
    startsAt: { gt: now },
  } satisfies Prisma.CampaignWhereInput;
}
