import { BadRequestException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma, type Campaign, type CampaignLanding } from '../../generated/prisma/client';
import {
  buildPublicCatalogFacetsQuery,
  type CampaignCollectionSelection,
} from '../catalog/catalog-facets-query';
import type {
  CampaignCollectionFiltersDto,
  FestivalMembershipDto,
} from './dto/campaign-landing.dto';
import { activeFestivalPublication, readFestivalPublication } from './festival-publication';

type MembershipRule = {
  filters: CampaignCollectionFiltersDto;
  scope: Pick<
    CampaignCollectionSelection,
    'allProducts' | 'productIds' | 'categoryIds' | 'manualProductIds'
  >;
  included: string[];
  excluded: string[];
};
type Membership = { config: FestivalMembershipDto; rule: MembershipRule; fixedIds?: string[] };
const fixedLimit = 5_000;
const reader = (value: CampaignLanding['filters'] | Prisma.InputJsonObject) =>
  value as unknown as CampaignCollectionFiltersDto & { festivalMembership?: Membership };
const all = { allProducts: true, productIds: [], categoryIds: [] };
const idsSql = (ids: readonly string[]) =>
  ids.length ? Prisma.sql`ARRAY[${Prisma.join(ids)}]::uuid[]` : Prisma.sql`ARRAY[]::uuid[]`;

export function storedFestivalMembership(
  filters: CampaignLanding['filters'] | Prisma.InputJsonObject,
) {
  return reader(filters).festivalMembership;
}

export function collectionRules(filters: CampaignLanding['filters'] | Prisma.InputJsonObject) {
  const { festivalMembership: _membership, ...rules } = reader(filters);
  return rules;
}

export const defaultFestivalMembership: Membership = {
  config: {
    mode: 'ALL',
    stability: 'DYNAMIC',
    showOutOfStock: false,
    includeSlugs: [],
    excludeSlugs: [],
  },
  rule: { filters: {}, scope: all, included: [], excluded: [] },
};

export function festivalMembershipJson(membership: Membership): Prisma.InputJsonObject {
  const { attributes, ...filters } = membership.rule.filters;
  return {
    ...membership,
    config: { ...membership.config },
    rule: {
      ...membership.rule,
      filters: {
        ...filters,
        ...(attributes ? { attributes: attributes.map((item) => ({ ...item })) } : {}),
      },
    },
  };
}

function rulesQuery(rule: MembershipRule, candidates?: readonly string[]) {
  const { minimumQuantity: _threshold, ...filters } = rule.filters;
  const matches = buildPublicCatalogFacetsQuery(filters, undefined, {
    ...rule.scope,
    candidateIds: candidates,
    minimumQuantity: 0,
    includeUnavailable: true,
    idsOnly: true,
  });
  return Prisma.sql`
    SELECT product.id FROM "products" product
    WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL
      ${candidates ? Prisma.sql`AND product.id = ANY(${idsSql(candidates)})` : Prisma.empty}
      AND NOT (product.id = ANY(${idsSql(rule.excluded)}))
      AND (product.id = ANY(${idsSql(rule.included)}) OR product.id IN (${matches}))
  `;
}

export function festivalMemberQuery(membership: Membership, candidates?: readonly string[]) {
  return membership.fixedIds
    ? Prisma.sql`SELECT unnest(${idsSql(membership.fixedIds)}) AS id`
    : rulesQuery(membership.rule, candidates);
}

export async function readFestivalMemberIds(
  tx: Pick<Prisma.TransactionClient, '$queryRaw'>,
  membership: Membership,
  candidates: readonly string[],
) {
  if (!candidates.length) return new Set<string>();
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM (${festivalMemberQuery(membership, candidates)}) members WHERE id = ANY(${idsSql(candidates)})
  `;
  return new Set(rows.map(({ id }) => id));
}

function storedRule(
  campaign: Pick<Campaign, 'allProducts' | 'productIds' | 'categoryIds'>,
  landing: Pick<CampaignLanding, 'filters' | 'collectionMode' | 'manualProductIds'>,
) {
  const membership = storedFestivalMembership(landing.filters);
  if (membership?.fixedIds) {
    return {
      filters: {},
      scope: { ...all, manualProductIds: membership.fixedIds },
      included: [],
      excluded: [],
    } satisfies MembershipRule;
  }
  return (
    membership?.rule ?? {
      filters: collectionRules(landing.filters),
      scope: {
        allProducts: campaign.allProducts,
        productIds: campaign.productIds,
        categoryIds: campaign.categoryIds,
        ...(landing.collectionMode === 'MANUAL'
          ? { manualProductIds: landing.manualProductIds }
          : {}),
      },
      included: [],
      excluded: [],
    }
  );
}

export function festivalManagementMemberQuery(campaign: Campaign, landing: CampaignLanding) {
  const publication =
    campaign.status === 'ENDED' || campaign.archivedAt
      ? readFestivalPublication(landing.publication)
      : activeFestivalPublication(landing.publication, campaign.revision);
  const savedLanding = publication?.landing ?? landing;
  return festivalLandingMemberQuery(campaign, savedLanding);
}

export function festivalLandingMemberQuery(
  campaign: Pick<Campaign, 'allProducts' | 'productIds' | 'categoryIds'>,
  savedLanding: Pick<CampaignLanding, 'filters' | 'collectionMode' | 'manualProductIds'>,
) {
  const membership = storedFestivalMembership(savedLanding.filters);
  return membership
    ? festivalMemberQuery(membership)
    : rulesQuery(storedRule(campaign, savedLanding));
}

export async function prepareFestivalMembership(
  tx: Pick<Prisma.TransactionClient, 'campaignLanding' | 'product' | '$queryRaw'>,
  campaign: Campaign,
  input: FestivalMembershipDto,
  filters: CampaignCollectionFiltersDto,
): Promise<Membership> {
  const config = {
    mode: input.mode,
    stability: input.stability,
    includeSlugs: input.includeSlugs,
    excludeSlugs: input.excludeSlugs,
    showOutOfStock: input.showOutOfStock,
    ...(input.sourceId ? { sourceId: input.sourceId.toLowerCase() } : {}),
  };
  if (campaign.kind !== 'FESTIVAL' || campaign.activityVersion !== 2)
    throw new BadRequestException('Festival membership requires a version 2 festival.');
  if ((config.mode === 'EXISTING') !== Boolean(config.sourceId) || config.sourceId === campaign.id)
    throw new BadRequestException('Choose an existing collection for the festival.');
  if (
    (config.mode === 'MANUAL' &&
      (!config.includeSlugs.length ||
        config.stability !== 'FIXED' ||
        config.excludeSlugs.length)) ||
    config.includeSlugs.some((slug) => config.excludeSlugs.includes(slug))
  )
    throw new BadRequestException('Choose valid festival members and exclusions.');
  const saved = await tx.campaignLanding.findUnique({
    where: { campaignId: campaign.id },
    select: { filters: true },
  });
  const previous = saved && storedFestivalMembership(saved.filters);
  const { showOutOfStock: _show, ...identity } = config;
  const { showOutOfStock: _previousShow, ...previousIdentity } = previous?.config ?? {};
  if (
    previous &&
    isDeepStrictEqual(identity, previousIdentity) &&
    (config.mode !== 'RULES' || isDeepStrictEqual(filters, previous.rule.filters))
  )
    return { ...previous, config };

  const slugs = [...config.includeSlugs, ...config.excludeSlugs];
  const products = slugs.length
    ? await tx.product.findMany({
        where: { slug: { in: slugs }, status: 'ACTIVE', deletedAt: null },
        select: { id: true, slug: true },
      })
    : [];
  if (products.length !== slugs.length)
    throw new BadRequestException('Choose available festival products.');
  const bySlug = new Map(products.map(({ id, slug }) => [slug, id]));
  let base: MembershipRule = {
    filters: config.mode === 'RULES' ? filters : {},
    scope: config.mode === 'MANUAL' ? { ...all, manualProductIds: [] } : all,
    included: [],
    excluded: [],
  };
  if (config.sourceId) {
    const source = await tx.campaignLanding.findFirst({
      where: {
        campaignId: config.sourceId,
        campaign: { archivedAt: null, managementPurpose: null, kind: { not: 'MARKETING' } },
      },
      include: { campaign: true },
    });
    if (!source) throw new BadRequestException('Choose an existing collection for the festival.');
    base = storedRule(source.campaign, source);
  }
  const included = config.includeSlugs.map((slug) => bySlug.get(slug)!);
  const excluded = [
    ...new Set([
      ...base.excluded.filter((id) => !included.includes(id)),
      ...config.excludeSlugs.map((slug) => bySlug.get(slug)!),
    ]),
  ];
  const rule = { ...base, included: [...new Set([...base.included, ...included])], excluded };
  if (config.stability !== 'FIXED') return { config, rule };
  const rows = await tx.$queryRaw<
    { id: string }[]
  >`${rulesQuery(rule)} ORDER BY product.id LIMIT ${fixedLimit + 1}`;
  if (rows.length > fixedLimit)
    throw new BadRequestException('Choose at most 5000 products for a fixed festival group.');
  return { config, rule, fixedIds: rows.map(({ id }) => id) };
}

export async function linkedFestivalMemberships(
  tx: Pick<Prisma.TransactionClient, 'campaignLanding'>,
  ids: readonly string[],
) {
  if (!ids.length) return new Map<string, Membership>();
  const rows = await tx.campaignLanding.findMany({
    where: { campaignId: { in: [...ids] } },
    select: {
      campaignId: true,
      publication: true,
      filters: true,
      campaign: { select: { revision: true } },
    },
  });
  return new Map(
    rows.flatMap(({ campaignId, publication, filters, campaign }) => {
      const published = activeFestivalPublication(publication, campaign.revision);
      const membership = storedFestivalMembership(published?.landing.filters ?? filters);
      return membership ? [[campaignId, membership] as const] : [];
    }),
  );
}
