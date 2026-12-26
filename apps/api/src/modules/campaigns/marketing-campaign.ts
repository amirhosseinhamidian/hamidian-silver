import { BadRequestException } from '@nestjs/common';
import type { Campaign, Prisma } from '../../generated/prisma/client';
import { assertAvailableCampaignDestination } from '../growth-attribution/campaign-destination';
import { parseCampaignDestination } from '../growth-attribution/campaign-links.service';
import { campaignDraftDiscardAction } from './campaign-activity-relations';
import type { CampaignMarketingSettingsDto } from './dto/campaign.dto';

const origin = 'https://campaign.invalid';
const marketingChannels = new Set([
  'instagram',
  'cpc',
  'organic',
  'influencer',
  'referral',
  'affiliate',
  'direct',
  'email',
  'other',
]);

export function validMarketingChannel(channel: string, previous?: string) {
  return marketingChannels.has(channel) || channel === previous;
}

export const salesCampaignFilter: Prisma.CampaignWhereInput = {
  kind: { not: 'FESTIVAL' },
  marketingDestinationPath: null,
  OR: [
    { managementPurpose: 'SALES' },
    { promotion: { isNot: null } },
    { quotas: { some: {} } },
    { orderQuotes: { some: {} } },
  ],
};

export async function validateMarketingDestination(
  tx: Prisma.TransactionClient,
  destination: string,
  now: Date,
) {
  const url = parseCampaignDestination(origin, destination);
  if (url.searchParams.has('page'))
    throw new BadRequestException('Choose a campaign destination without a page number.');
  const path = url.href.slice(origin.length);
  if (path.length > 1000)
    throw new BadRequestException('The encoded campaign destination is too long.');
  await assertAvailableCampaignDestination(tx, url, now);
  return path;
}

export async function prepareMarketingSettings(
  tx: Prisma.TransactionClient,
  input: CampaignMarketingSettingsDto,
  activityVersion: number | null,
  current?: Campaign,
) {
  const marketingDestinationPath = await validateMarketingDestination(
    tx,
    input.destinationPath,
    new Date(),
  );
  return {
    marketingDestinationPath,
    ...(await prepareMarketingRelationships(tx, input, activityVersion, current)),
  };
}

export async function prepareMarketingRelationships(
  tx: Prisma.TransactionClient,
  input: Pick<CampaignMarketingSettingsDto, 'relatedFestivalId' | 'relatedSalesCampaignId'>,
  activityVersion: number | null,
  current?: Campaign,
) {
  const relatedFestivalId =
    input.relatedFestivalId === undefined
      ? (current?.relatedFestivalId ?? null)
      : (input.relatedFestivalId?.toLowerCase() ?? null);
  const relatedSalesCampaignId =
    input.relatedSalesCampaignId === undefined
      ? (current?.relatedSalesCampaignId ?? null)
      : (input.relatedSalesCampaignId?.toLowerCase() ?? null);
  const festivalChanged = relatedFestivalId !== (current?.relatedFestivalId ?? null);
  const salesChanged = relatedSalesCampaignId !== (current?.relatedSalesCampaignId ?? null);
  const pairChanged =
    relatedFestivalId && relatedSalesCampaignId && (festivalChanged || salesChanged);
  if (current && [relatedFestivalId, relatedSalesCampaignId].includes(current.id))
    throw new BadRequestException('Choose a different activity.');
  // Follow the same sales-then-festival order as edits to the sales owner.
  if (relatedSalesCampaignId && (salesChanged || pairChanged)) {
    await tx.$queryRaw`
      SELECT id FROM "campaigns"
      WHERE id = ${relatedSalesCampaignId}::uuid AND kind <> 'FESTIVAL'
        AND "marketingDestinationPath" IS NULL
      FOR NO KEY UPDATE
    `;
  }
  if (relatedFestivalId && (festivalChanged || pairChanged)) {
    await tx.$queryRaw`
      SELECT id FROM "campaigns" WHERE id = ${relatedFestivalId}::uuid AND kind = 'FESTIVAL'
      FOR NO KEY UPDATE
    `;
  }
  const festival =
    relatedFestivalId && (festivalChanged || pairChanged)
      ? await tx.campaign.findUnique({
          where: { id: relatedFestivalId },
          select: { kind: true, activityVersion: true, archivedAt: true, status: true },
        })
      : null;
  const v2Festival = festival?.activityVersion === 2;
  if (
    relatedFestivalId &&
    (festivalChanged || (pairChanged && (activityVersion === 2 || v2Festival))) &&
    (!festival ||
      festival.kind !== 'FESTIVAL' ||
      festival.archivedAt ||
      ((activityVersion === 2 || v2Festival) && festival.status === 'ENDED'))
  )
    throw new BadRequestException('Choose an available festival.');
  if (relatedSalesCampaignId && (salesChanged || pairChanged)) {
    const target = await tx.campaign.findFirst({
      where: {
        id: relatedSalesCampaignId,
        ...salesCampaignFilter,
        archivedAt: null,
        revisions: { none: { action: campaignDraftDiscardAction } },
        ...(activityVersion === 2 ? { managementPurpose: 'SALES', status: { not: 'ENDED' } } : {}),
      },
      select: { salesFestivalId: true, activityVersion: true },
    });
    if (!target) throw new BadRequestException('Choose an available sales campaign.');
    if (
      relatedFestivalId &&
      (activityVersion === 2 ||
        v2Festival ||
        target.activityVersion === 2 ||
        target.salesFestivalId) &&
      target.salesFestivalId !== relatedFestivalId
    )
      throw new BadRequestException('The sales campaign belongs to a different festival.');
  }
  return { relatedFestivalId, relatedSalesCampaignId };
}
