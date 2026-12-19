import { Prisma, type Campaign, type CampaignLanding } from '../../generated/prisma/client';
import type { CatalogService } from '../catalog/catalog.service';
import { PublicCatalogAvailability } from '../catalog/dto/public-catalog-facets.dto';
import { emptyCampaignProducts, type CampaignProductFilters } from './campaign-collection';
import { festivalLandingMemberQuery, storedFestivalMembership } from './festival-membership';
import type { readFestivalPublication } from './festival-publication';

type Publication = NonNullable<ReturnType<typeof readFestivalPublication>>;

export async function recordFestivalPublishedMembers(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  landing: CampaignLanding,
) {
  const members = festivalLandingMemberQuery(campaign, landing);
  await tx.$executeRaw`
    INSERT INTO festival_published_members ("campaignId", revision, "productId")
    SELECT ${campaign.id}::uuid, ${campaign.revision}, member.id FROM (${members}) member
    ON CONFLICT ("campaignId", revision, "productId") DO NOTHING
  `;
  return campaign.revision;
}

export async function readHistoricalFestivalCollection(
  catalog: CatalogService,
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  published: Publication | null,
  now: Date,
  page: number,
  pageSize: number,
  selected: Pick<CampaignProductFilters, 'scopeCategory' | 'maxPriceToman'>,
) {
  if (!published) return emptyCampaignProducts(page, pageSize);
  const { landing, membershipRevision } = published;
  const membership = storedFestivalMembership(landing.filters);
  const fixedIds =
    membership?.fixedIds ??
    (!membership && landing.collectionMode === 'MANUAL' ? landing.manualProductIds : undefined);
  // A pre-upgrade dynamic rule cannot prove the product IDs selected at publication.
  if (!membershipRevision && !fixedIds) return emptyCampaignProducts(page, pageSize);

  const members = membershipRevision
    ? Prisma.sql`SELECT "productId" AS id FROM festival_published_members
        WHERE "campaignId" = ${campaign.id}::uuid AND revision = ${membershipRevision}`
    : undefined;
  const includeUnavailable = membership?.config.showOutOfStock === true;

  return catalog.readCampaignCollection(
    tx,
    {
      ...selected,
      minPriceToman: 1,
      availability: includeUnavailable ? undefined : PublicCatalogAvailability.IN_STOCK,
    },
    {
      allProducts: true,
      productIds: [],
      categoryIds: [],
      minimumQuantity: 1,
      includeUnavailable,
      members,
      manualProductIds: fixedIds,
    },
    page,
    pageSize,
    { independentOffersAt: now },
  );
}
