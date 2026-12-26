import { BadRequestException, ConflictException } from '@nestjs/common';
import type { Campaign, Prisma } from '../../generated/prisma/client';
import type { CampaignActivityRole, CampaignRelationshipKind } from './dto/campaign.dto';

export const campaignDraftDiscardAction = 'DISCARD_DRAFT';

export function campaignActivityRole(campaign: Campaign): CampaignActivityRole {
  if (campaign.kind === 'FESTIVAL') return 'FESTIVAL';
  if (campaign.managementPurpose === 'SALES') return 'SALES';
  if (campaign.marketingDestinationPath) return 'MARKETING';
  return 'LEGACY';
}

type CampaignWithMarketingTarget = Campaign & {
  relatedSalesCampaign: { salesFestivalId: string | null } | null;
};

export const salesFestivalSelection = { select: { salesFestivalId: true } } as const;

export function describeCampaignRelationships(
  source: CampaignWithMarketingTarget,
  related: CampaignWithMarketingTarget,
): CampaignRelationshipKind[] {
  const relationships: CampaignRelationshipKind[] = [];
  if (source.salesFestivalId === related.id) relationships.push('FESTIVAL_OWNER');
  if (source.relatedSalesCampaign?.salesFestivalId === related.id)
    relationships.push('FESTIVAL_VIA_SALES');
  if (related.salesFestivalId === source.id) relationships.push('SALES_OFFER');
  if (source.relatedFestivalId === related.id) relationships.push('MARKETING_FESTIVAL_TARGET');
  if (source.relatedSalesCampaignId === related.id) relationships.push('MARKETING_SALES_TARGET');
  if (related.relatedFestivalId === source.id || related.relatedSalesCampaignId === source.id)
    relationships.push('DIRECT_MARKETING');
  if (related.relatedSalesCampaign?.salesFestivalId === source.id)
    relationships.push('MARKETING_VIA_SALES');
  return relationships;
}

export async function prepareSalesFestivalId(
  tx: Prisma.TransactionClient,
  input: string | null | undefined,
  current?: Campaign,
) {
  if (input === undefined) return current?.salesFestivalId ?? null;
  const festivalId = input?.toLowerCase() ?? null;
  if (festivalId === (current?.salesFestivalId ?? null)) return festivalId;
  if (festivalId) {
    if (festivalId === current?.id) throw new BadRequestException('Choose a different activity.');
    await tx.$queryRaw`
      SELECT id FROM "campaigns"
      WHERE id = ${festivalId}::uuid AND kind = 'FESTIVAL' AND "activityVersion" = 2
      FOR NO KEY UPDATE
    `;
    const festival = await tx.campaign.findFirst({
      where: {
        id: festivalId,
        kind: 'FESTIVAL',
        activityVersion: 2,
        archivedAt: null,
        status: { not: 'ENDED' },
      },
      select: { id: true },
    });
    if (!festival) throw new BadRequestException('Choose an available version 2 festival.');
  }
  if (current) {
    const incompatibleMarketing = await tx.campaign.findFirst({
      where: {
        relatedSalesCampaignId: current.id,
        relatedFestivalId: { not: null },
        NOT: { relatedFestivalId: festivalId },
      },
      select: { id: true },
    });
    if (incompatibleMarketing)
      throw new ConflictException('Align the linked marketing campaigns before moving this offer.');
  }
  return festivalId;
}
