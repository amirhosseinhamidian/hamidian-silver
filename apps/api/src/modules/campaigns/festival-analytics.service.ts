import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type Campaign } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { offerCommitmentStates } from '../promotions/promotion-budget';
import { CampaignOperationsCenterService } from './campaign-operations-center.service';
import { campaignBudget } from './campaign-operations';
import type {
  FestivalAnalyticsDto,
  FestivalAnalyticsQueryDto,
  FestivalComparisonDto,
  FestivalComparisonOptionDto,
} from './dto/festival-analytics.dto';
import { festivalAnalyticsQuery, festivalComparisonQuery } from './festival-analytics-query';
import { festivalReportPeriod } from './festival-report-period';
import { festivalReportMembership } from './festival-report-membership';
import type { CampaignBudgetDto } from './dto/campaign-operations.dto';

const defaultPageSize = 25;
type SalesRow = Pick<
  FestivalAnalyticsDto,
  | 'daily'
  | 'topProducts'
  | 'topCategories'
  | 'topSources'
  | 'states'
  | 'groups'
  | 'funnel'
  | 'adjustments'
> & {
  breakdown: Omit<FestivalAnalyticsDto['breakdown'], 'membershipBasis'>;
  finance: Omit<FestivalAnalyticsDto['finance'], 'netCollectedToman'>;
  audience: {
    newCustomers: number;
    returningCustomers: number;
    spend: number | null;
    net: number | null;
    adNew: number | null;
  };
  orderItems: FestivalAnalyticsDto['orders'];
  orders: bigint;
  confirmedOrders: bigint;
  units: bigint;
  collectedToman: bigint;
  discountToman: bigint;
  startedOrders: bigint;
  confirmedStarts: bigint;
};

function exactNumber(value: bigint | number) {
  const result = Number(value);
  if (!Number.isSafeInteger(result)) {
    throw new ServiceUnavailableException('Festival sales exceed the supported reporting range.');
  }
  return result;
}

function validateJsonNumbers(value: unknown): void {
  if (typeof value === 'number') exactNumber(value);
  else if (value && typeof value === 'object')
    for (const child of Object.values(value)) validateJsonNumbers(child);
}

async function reportCapacity(
  tx: Prisma.TransactionClient,
  campaign: Campaign & {
    promotion: Parameters<typeof campaignBudget>[2];
  },
) {
  if (campaign.activityVersion !== 2)
    return {
      quotaScope: campaign.id,
      budget: await campaignBudget(tx, campaign, campaign.promotion),
    };
  const offers = await tx.campaign.findMany({
    where: {
      salesFestivalId: campaign.id,
      managementPurpose: 'SALES',
      activityVersion: 2,
      revisions: { none: { action: 'DISCARD_DRAFT' } },
    },
    include: { promotion: true },
  });
  const budget: CampaignBudgetDto = {
    discountBudgetToman: 0,
    committedDiscountToman: 0,
    remainingDiscountToman: 0,
    usedOrders: 0,
    remainingUses: null,
    blockers: [],
    warnings: [],
  };
  const limitedOfferIds: string[] = [];
  for (const offer of offers) {
    const state = await campaignBudget(tx, offer, offer.promotion);
    if (state.budgetLimited === false) continue;
    budget.discountBudgetToman += state.discountBudgetToman;
    budget.committedDiscountToman += state.committedDiscountToman;
    budget.remainingDiscountToman += state.remainingDiscountToman;
    if (offer.promotion) limitedOfferIds.push(offer.id);
  }
  if (limitedOfferIds.length) {
    const [{ count }] = await tx.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(DISTINCT "orderId") AS count FROM campaign_offer_commitments
      WHERE "campaignId" IN (${Prisma.join(limitedOfferIds.map((id) => Prisma.sql`${id}::uuid`))})
        AND state::text IN (${Prisma.join(offerCommitmentStates)}) AND "fullyReversedAt" IS NULL
    `;
    budget.usedOrders = exactNumber(count);
  }
  validateJsonNumbers(budget);
  return { quotaScope: offers.map(({ id }) => id), budget };
}

function comparisonOption(
  campaign: Pick<Campaign, 'id' | 'name' | 'kind'>,
): FestivalComparisonOptionDto {
  return {
    id: campaign.id,
    name: campaign.name,
    activityType: campaign.kind === 'LEGACY' ? 'SALES' : campaign.kind,
  };
}

async function readComparison(
  tx: Prisma.TransactionClient,
  campaign: Pick<Campaign, 'id'>,
  filters: FestivalAnalyticsQueryDto,
  now: Date,
) {
  const where: Prisma.CampaignWhereInput = {
    id: { not: campaign.id },
    status: { not: 'DRAFT' },
  };
  const choices = await tx.campaign.findMany({
    where,
    orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
    take: 50,
    select: { id: true, name: true, kind: true },
  });
  const comparisonOptions = choices.map(comparisonOption);
  if (!filters.compare) return { comparisonOptions, comparison: null };
  const peer = await tx.campaign.findFirst({
    where: { AND: [where, { id: filters.compare }] },
    include: { landing: true },
  });
  if (!peer) return { comparisonOptions, comparison: null };
  const option = comparisonOption(peer);
  if (!comparisonOptions.some(({ id }) => id === option.id)) comparisonOptions.push(option);
  const { period } = festivalReportPeriod(peer, now);
  const members =
    peer.kind === 'FESTIVAL'
      ? (await festivalReportMembership(tx, peer, peer.landing)).sql
      : Prisma.sql`SELECT NULL::uuid AS id, NULL::timestamptz AS starts, NULL::timestamptz AS ends WHERE FALSE`;
  type Metric = 'confirmedOrders' | 'collectedToman' | 'refundedToman' | 'discountToman';
  const [values] = await tx.$queryRaw<
    (Record<Metric, bigint> & Pick<FestivalComparisonDto, 'daily'>)[]
  >(festivalComparisonQuery(peer, { ...filters, ...period }, members));
  validateJsonNumbers(values.daily);
  return {
    comparisonOptions,
    comparison: {
      ...option,
      period,
      daily: values.daily,
      confirmedOrders: exactNumber(values.confirmedOrders),
      collectedToman: exactNumber(values.collectedToman),
      refundedToman: exactNumber(values.refundedToman),
      discountToman: exactNumber(values.discountToman),
    },
  };
}

@Injectable()
export class FestivalAnalyticsService {
  constructor(
    private readonly db: PrismaService,
    private readonly operations: CampaignOperationsCenterService,
  ) {}

  async read(id: string, filters: FestivalAnalyticsQueryDto): Promise<FestivalAnalyticsDto> {
    if ([filters.product, filters.category].some((slug) => slug?.includes('\0'))) {
      throw new BadRequestException('Select a valid product or category.');
    }
    const page = filters.page ?? 1;
    const pageSize = filters.limit ?? defaultPageSize;
    return this.db.$transaction(
      async (tx) => {
        const now = new Date();
        const campaign = await tx.campaign.findFirst({
          where: { id, kind: 'FESTIVAL' },
          include: { promotion: true, landing: true },
        });
        if (!campaign) throw new NotFoundException('Festival not found.');

        const { period, defaultPeriodCapped } = festivalReportPeriod(campaign, now, filters);
        const query = { ...filters, ...period };
        const membership = await festivalReportMembership(tx, campaign, campaign.landing);
        const [sales] = await tx.$queryRaw<SalesRow[]>(
          festivalAnalyticsQuery(campaign, query, page, pageSize, membership.sql),
        );
        validateJsonNumbers(sales);
        const { budget, quotaScope } = await reportCapacity(tx, campaign);
        const { quota, quotaItems, hasMoreQuotas } = await this.operations.readQuotas(
          tx,
          quotaScope,
          query.section === 'quotas' ? page : undefined,
          {
            sort: query.sortBy === 'remaining' ? (query.sort ?? 'desc') : undefined,
            product: query.product,
            category: query.category,
            size: pageSize,
          },
        );
        const {
          orderItems,
          orders,
          confirmedOrders,
          units,
          collectedToman,
          discountToman,
          startedOrders,
          confirmedStarts,
          groups,
          breakdown,
          finance,
          adjustments,
          audience,
          ...charts
        } = sales;
        const count = exactNumber(confirmedOrders);
        const collected = exactNumber(collectedToman);
        const submitted = exactNumber(startedOrders);
        return {
          campaignId: id,
          name: campaign.name,
          checkedAt: now.toISOString(),
          period,
          defaultPeriodCapped,
          ...(await readComparison(tx, campaign, filters, now)),
          audience: {
            newCustomers: audience.newCustomers,
            returningCustomers: audience.returningCustomers,
            cacToman:
              audience.spend && audience.adNew ? Math.round(audience.spend / audience.adNew) : null,
            roas: audience.spend && audience.net !== null ? audience.net / audience.spend : null,
          },
          totals: {
            orders: exactNumber(orders),
            confirmedOrders: count,
            units: exactNumber(units),
            collectedToman: collected,
            discountToman: exactNumber(discountToman),
            averageOrderToman: count ? Math.round(collected / count) : null,
            orderConfirmationPercent:
              !query.orderState && submitted
                ? (exactNumber(confirmedStarts) / submitted) * 100
                : null,
          },
          ...charts,
          breakdown: {
            ...breakdown,
            membershipBasis: membership.basis,
            ...(membership.basis === 'UNAVAILABLE'
              ? {
                  memberOrders: null,
                  memberUnits: null,
                  memberMerchandiseToman: null,
                }
              : {}),
          },
          finance: {
            ...finance,
            netCollectedToman: exactNumber(collected - finance.refundedToman),
          },
          budget,
          quota,
          groups: groups.slice(0, pageSize),
          orders: orderItems.slice(0, pageSize),
          adjustments: adjustments.slice(0, pageSize),
          quotaItems,
          page,
          hasMore:
            page < 1000 &&
            (hasMoreQuotas ||
              groups.length > pageSize ||
              orderItems.length > pageSize ||
              adjustments.length > pageSize),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }
}
