import { BadRequestException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { campaignDraftDiscardAction } from './campaign-activity-relations';
import { formatTehranDate, parseTehranDate } from './campaign-calendar';
import type {
  CampaignOverviewAlertDto,
  CampaignOverviewDto,
  CampaignOverviewQueryDto,
  CampaignOverviewReferenceDto,
} from './dto/campaign-overview.dto';

const day = 86_400_000;
const calendarLimit = 200;
const sideListLimit = 8;
const reference = { id: true, name: true, kind: true, managementPurpose: true } as const;
const endActions = ['END', 'EXPIRE', 'FESTIVAL_END'];
const visible = { revisions: { none: { action: campaignDraftDiscardAction } } } as const;
const referencePage = {
  where: visible,
  select: reference,
  orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
  take: 5,
} satisfies Prisma.CampaignFindManyArgs;

function activityReference({ id, name, kind, managementPurpose }: CampaignOverviewReferenceDto) {
  return { id, name, kind, managementPurpose };
}

export async function readCampaignOverview(
  db: PrismaService,
  filters: CampaignOverviewQueryDto,
  viewFilter: Prisma.CampaignWhereInput | undefined,
  now: Date,
): Promise<CampaignOverviewDto> {
  const startsAt = parseTehranDate(filters.fromTehran);
  const endsAt = parseTehranDate(filters.toTehran);
  if (startsAt >= endsAt || +endsAt - +startsAt > 44 * day)
    throw new BadRequestException('Select a calendar window of at most 44 days.');

  return db.$transaction(
    async (tx) => {
      const [calendar, paused, expiring, endedEvents, legacyEnded] = await Promise.all([
        tx.campaign.findMany({
          where: {
            ...visible,
            AND: [
              viewFilter ?? {},
              { startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, status: filters.status },
            ],
          },
          orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
          take: calendarLimit + 1,
          select: {
            ...reference,
            startsAt: true,
            endsAt: true,
            archivedAt: true,
            status: true,
            salesFestival: { select: reference },
            relatedFestival: { select: reference },
            relatedSalesCampaign: {
              select: { ...reference, salesFestival: { select: reference } },
            },
            festivalSales: referencePage,
            festivalMarketing: referencePage,
            salesMarketing: referencePage,
          },
        }),
        tx.$queryRaw<(CampaignOverviewReferenceDto & { action: string | null })[]>`
          SELECT activity.id, activity.name, activity.kind, activity."managementPurpose", latest.action
          FROM campaigns activity
          LEFT JOIN LATERAL (
            SELECT revision.action FROM campaign_revisions revision
            WHERE revision."campaignId" = activity.id
            ORDER BY revision.version DESC LIMIT 1
          ) latest ON true
          WHERE activity.status = 'PAUSED' AND activity."archivedAt" IS NULL
          ORDER BY (latest.action = 'PUBLICATION_BLOCKED') DESC NULLS LAST, activity."updatedAt" DESC, activity.id
          LIMIT ${sideListLimit}`,
        tx.campaign.findMany({
          where: {
            status: 'ACTIVE',
            archivedAt: null,
            startsAt: { lte: now },
            endsAt: { gt: now, lte: new Date(+now + 2 * day) },
          },
          orderBy: [{ endsAt: 'asc' }, { id: 'asc' }],
          take: sideListLimit,
          select: reference,
        }),
        tx.campaignRevision.findMany({
          where: {
            action: { in: endActions },
            recordedAt: { gte: new Date(+now - 7 * day), lte: now },
            campaign: { status: 'ENDED', ...visible },
          },
          orderBy: [{ recordedAt: 'desc' }, { campaignId: 'asc' }],
          take: sideListLimit,
          select: { recordedAt: true, campaign: { select: reference } },
        }),
        tx.campaign.findMany({
          where: {
            status: 'ENDED',
            endsAt: { gte: new Date(+now - 7 * day), lte: now },
            revisions: { none: { action: { in: [...endActions, campaignDraftDiscardAction] } } },
          },
          orderBy: [{ endsAt: 'desc' }, { id: 'asc' }],
          take: sideListLimit,
          select: { ...reference, endsAt: true },
        }),
      ]);

      const blockers: CampaignOverviewAlertDto[] = [];
      const pausedAlerts: CampaignOverviewAlertDto[] = [];
      for (const { action, ...activity } of paused) {
        if (action === 'PUBLICATION_BLOCKED')
          blockers.push({ kind: 'PUBLICATION_BLOCKED', activity });
        else pausedAlerts.push({ kind: 'PAUSED', activity });
      }
      return {
        activities: calendar
          .slice(0, calendarLimit)
          .map(
            ({
              startsAt,
              endsAt,
              archivedAt,
              salesFestival,
              relatedFestival,
              relatedSalesCampaign,
              festivalSales,
              festivalMarketing,
              salesMarketing,
              ...row
            }) => {
              const linked = [
                salesFestival,
                relatedFestival,
                relatedSalesCampaign && activityReference(relatedSalesCampaign),
                relatedSalesCampaign?.salesFestival,
                ...festivalSales,
                ...festivalMarketing,
                ...salesMarketing,
              ];
              const unique = new Map(
                linked.flatMap((item) => (item ? [[item.id, item] as const] : [])),
              );
              return {
                ...row,
                startsTehran: formatTehranDate(startsAt),
                endsTehran: formatTehranDate(endsAt),
                archivedAt: archivedAt?.toISOString() ?? null,
                related: [...unique.values()],
              };
            },
          ),
        hasMore: calendar.length > calendarLimit,
        alerts: [
          ...blockers,
          ...expiring.map((activity) => ({ kind: 'ENDING_SOON' as const, activity })),
          ...pausedAlerts,
        ].slice(0, sideListLimit),
        recentlyEnded: [
          ...endedEvents.map(({ recordedAt, campaign }) => ({
            activity: campaign,
            endedAt: recordedAt.toISOString(),
          })),
          ...legacyEnded.map(({ endsAt, ...activity }) => ({
            activity,
            endedAt: endsAt.toISOString(),
          })),
        ]
          .sort((a, b) => b.endedAt.localeCompare(a.endedAt))
          .slice(0, sideListLimit),
      };
    },
    { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
  );
}
