import { Prisma, type Campaign, type CampaignPromotion } from '../../generated/prisma/client';
import { buildPublicCatalogFacetsQuery } from '../catalog/catalog-facets-query';
import { festivalMemberQuery, linkedFestivalMemberships } from './festival-membership';
import { salesPageScope } from './sales-campaign-page';

export const outsideFestivalScope =
  'Some offer products are outside the linked festival and will not receive this discount.';
export const missingFestivalScope =
  'Choose products eligible for both the sales offer and its festival.';

export async function festivalOfferCoverage(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion | null,
) {
  if (!campaign.salesFestivalId) return null;
  const scope = salesPageScope(campaign, rule);
  if (!scope) return null;
  const membership = (await linkedFestivalMemberships(tx, [campaign.salesFestivalId])).get(
    campaign.salesFestivalId,
  );
  if (!membership) return null;
  const { allProducts, productIds, categoryIds } = scope.campaign;
  const offer = buildPublicCatalogFacetsQuery({}, undefined, {
    allProducts,
    productIds,
    categoryIds,
    candidateIds: scope.candidateIds,
    minimumQuantity: 0,
    includeUnavailable: true,
    idsOnly: true,
  });
  const [counts] = await tx.$queryRaw<{ total: number; shared: number }[]>`
    SELECT count(*)::int AS total, count(member.id)::int AS shared
    FROM (${offer}) offer LEFT JOIN (${festivalMemberQuery(membership)}) member ON member.id = offer.id
  `;
  return counts;
}
