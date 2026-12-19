import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type Campaign } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { growthRevenuePeriod } from '../growth-attribution/growth-revenue.service';
import { offerCommitmentStates } from '../promotions/promotion-budget';
import { CampaignOperationsCenterService } from './campaign-operations-center.service';
import { campaignBudget } from './campaign-operations';
import type { FestivalAnalyticsDto, FestivalAnalyticsQueryDto } from './dto/festival-analytics.dto';
import { festivalAnalyticsQuery } from './festival-analytics-query';
import { festivalReportMembership } from './festival-report-membership';
import type { CampaignBudgetDto } from './dto/campaign-operations.dto';

const pageSize = 25;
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

@Injectable()
export class FestivalAnalyticsService {
  constructor(
    private readonly db: PrismaService,
    private readonly operations: CampaignOperationsCenterService,
  ) {}

  async read(id: string, query: FestivalAnalyticsQueryDto): Promise<FestivalAnalyticsDto> {
    const period = growthRevenuePeriod(query);
    if ([query.product, query.category].some((slug) => slug?.includes('\0'))) {
      throw new BadRequestException('Select a valid product or category.');
    }
    const page = query.page ?? 1;
    return this.db.$transaction(
      async (tx) => {
        const checkedAt = new Date().toISOString();
        const campaign = await tx.campaign.findFirst({
          where: { id, kind: 'FESTIVAL' },
          include: { promotion: true, landing: true },
        });
        if (!campaign) throw new NotFoundException('Festival not found.');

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
          ...charts
        } = sales;
        const count = exactNumber(confirmedOrders);
        const collected = exactNumber(collectedToman);
        const submitted = exactNumber(startedOrders);
        return {
          campaignId: id,
          name: campaign.name,
          checkedAt,
          period,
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
