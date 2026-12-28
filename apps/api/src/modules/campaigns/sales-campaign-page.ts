import { ConflictException } from '@nestjs/common';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import { matchesSalesScope } from '../promotions/promotion-v2-scope';
import { readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import { sellableFestivalOwner } from './festival-activities';

export function isV2SalesOffer(campaign: Pick<Campaign, 'managementPurpose' | 'activityVersion'>) {
  return campaign.managementPurpose === 'SALES' && campaign.activityVersion === 2;
}

export function salesPageWindow(now: Date): Prisma.CampaignWhereInput {
  return {
    managementPurpose: 'SALES',
    activityVersion: 2,
    status: 'ACTIVE',
    archivedAt: null,
    startsAt: { lte: now },
    endsAt: { gt: now },
    ...sellableFestivalOwner(now),
  };
}

export async function lockCampaignLandingPath(tx: Prisma.TransactionClient, slug: string) {
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`campaign-landing:${slug}`}, 0))`;
}

export function campaignLandingPath(slug: string): string {
  return `/campaigns/${slug}`;
}

export async function assertUnreservedCampaignPath(tx: Prisma.TransactionClient, slug: string) {
  const alias = await tx.seoRedirect.findUnique({
    where: { sourcePath: campaignLandingPath(slug) },
    select: { id: true },
  });
  if (alias) throw new ConflictException('This path is reserved by a public page redirect.');
}

export function salesPageScope(campaign: Campaign, rule: CampaignPromotion | null) {
  const policy = readV2PricingPolicy(rule?.v2PricingPolicy);
  if (!rule || !policy || !matchesSalesScope(campaign, policy)) return null;
  const candidateIds =
    rule.kind === 'BUNDLE'
      ? rule.bundleProductIds
      : rule.kind === 'FIXED_PRICE'
        ? [
            ...new Set(
              policy.specialPrices.flatMap(({ productId, priceToman }) =>
                priceToman === null ? [] : [productId],
              ),
            ),
          ]
        : undefined;
  return {
    campaign:
      policy.scopeMode === 'FIXED'
        ? { ...campaign, allProducts: false, productIds: policy.fixedProductIds, categoryIds: [] }
        : campaign,
    policy,
    candidateIds,
  };
}
