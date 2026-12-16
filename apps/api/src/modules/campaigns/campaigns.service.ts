import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { createHash, randomUUID } from 'node:crypto';
import { Prisma, type Campaign, type Media } from '../../generated/prisma/client';
import { attachHumanAuditEvent, sanitizeAuditText } from '../audit/audit-event';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { normalizeAttributionToken } from '../growth-attribution/attribution';
import {
  ensureCampaignLinkIdentity,
  parseCampaignDestination,
} from '../growth-attribution/campaign-links.service';
import {
  committedCampaignIncentives,
  committedDiscount,
  discountBudget,
  offerCommitmentUsage,
  promotionUsage,
} from '../promotions/promotion-budget';
import { readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import { v2PromotionReadiness } from '../promotions/promotion-v2-scope';
import {
  campaignActivityRole,
  campaignDraftDiscardAction,
  describeCampaignRelationships,
  prepareSalesFestivalId,
  salesFestivalSelection,
} from './campaign-activity-relations';
import { formatTehranDate, parseTehranDate } from './campaign-calendar';
import { campaignTransition, type CampaignAction } from './campaign-lifecycle';
import {
  festivalOfferCoverage,
  missingFestivalScope,
  outsideFestivalScope,
} from './festival-offer-scope';
import { isV2SalesOffer, lockCampaignLandingPath } from './sales-campaign-page';
import { checkFestivalPublication } from './festival-publication-checks';
import { copyCampaignConfiguration } from './campaign-copy';
import { campaignRevisionChanges, readCampaignSnapshot } from './campaign-history';
import { readCampaignOverview } from './campaign-overview';
import {
  assertFestivalWindowAvailable,
  excludeOtherFestivals,
  lockFestivalWindow,
  visibleFestivalId,
} from './festival-window';
import { assertExclusiveQuotaWindow, lockQuotaCampaigns } from './campaign-quota';
import { CampaignLandingsService } from './campaign-landings.service';
import { campaignBudget, simulateCampaign } from './campaign-operations';
import { simulateV2Campaign } from './campaign-pricing-simulation';
import { campaignTaxonomy, selectCampaignProducts } from './campaign-selection';
import { legacyCampaignSelectionLimit } from './campaign-selection-limits';
import {
  assertFestivalActivityAvailable,
  festivalActivities,
  overlappingActivityWindow,
} from './festival-activities';
import {
  prepareMarketingRelationships,
  prepareMarketingSettings,
  salesCampaignFilter,
  validateMarketingDestination,
  validMarketingChannel,
} from './marketing-campaign';
import type {
  CampaignProductQueryDto,
  CampaignSimulationInputDto,
} from './dto/campaign-operations.dto';
import type { CampaignOverviewQueryDto } from './dto/campaign-overview.dto';
import type {
  CampaignDetailDto,
  CampaignDraftCommandDto,
  CampaignDraftDto,
  CampaignListDto,
  CampaignListQueryDto,
  CampaignListView,
  CampaignRelatedActivitiesDto,
  CampaignRelatedActivitiesQueryDto,
  CampaignRelationshipsUpdateDto,
  CampaignSummaryDto,
  CampaignTransitionDto,
  CreateCampaignDto,
  PublicCampaignDto,
  UpdateCampaignDto,
} from './dto/campaign.dto';
import type {
  CampaignLiveEditDto,
  CampaignLiveEditPreviewDto,
  CampaignPublicationGateDto,
  CampaignPublicationGateQueryDto,
  CopyCampaignDraftDto,
  FestivalPublicationIssueDto,
  PublishCampaignLiveEditDto,
} from './dto/campaign-publication.dto';

const pageSize = 25;
const canonicalOrigin = 'https://campaign.invalid';
const relationshipAction = 'EDIT_RELATIONSHIPS';
const liveEditAction = 'LIVE_EDIT';
const copyDraftAction = 'COPY_DRAFT';
const relationshipLabels = {
  salesFestivalId: 'جشنوارهٔ مالک فروش',
  relatedFestivalId: 'جشنوارهٔ مرتبط با بازاریابی',
  relatedSalesCampaignId: 'کمپین فروش مرتبط با بازاریابی',
} as const;
const relationshipFields = Object.keys(relationshipLabels) as Array<
  keyof typeof relationshipLabels
>;

function campaignCommandFingerprint(input: CampaignDraftCommandDto, links?: unknown) {
  return createHash('sha256')
    .update(JSON.stringify([input.expectedRevision, input.reason, links]))
    .digest('hex');
}

function dedicatedActivity(campaign: Campaign) {
  return (
    campaign.kind === 'FESTIVAL' ||
    campaign.managementPurpose === 'SALES' ||
    Boolean(campaign.marketingDestinationPath)
  );
}

function discardableDraft(campaign: Campaign) {
  return (
    campaign.status === 'DRAFT' &&
    !campaign.archivedAt &&
    (campaign.activityVersion === 2 || Boolean(campaign.marketingDestinationPath))
  );
}

function campaignRelationshipChanges(before: Campaign, after: Campaign) {
  return relationshipFields
    .filter((field) => before[field] !== after[field])
    .map((field) => ({
      field,
      label: relationshipLabels[field],
      before: before[field],
      after: after[field],
    }));
}

const listFilters: Record<CampaignListView, Prisma.CampaignWhereInput> = {
  festivals: { kind: 'FESTIVAL' },
  sales: salesCampaignFilter,
  marketing: {
    kind: { not: 'FESTIVAL' },
    managementPurpose: null,
    OR: [
      { kind: 'MARKETING' },
      { plannedChannelCostToman: { gt: 0 } },
      { tracking: { costs: { some: { amountToman: { gt: 0 } } } } },
    ],
  },
};

function summarize(campaign: Campaign): CampaignSummaryDto {
  return {
    id: campaign.id,
    slug: campaign.slug,
    name: campaign.name,
    ownerId: campaign.ownerId,
    kind: campaign.kind,
    activityRole: campaignActivityRole(campaign),
    ...(campaign.managementPurpose ? { managementPurpose: campaign.managementPurpose } : {}),
    ...(campaign.activityVersion === 2 ? { activityVersion: 2 } : {}),
    ...(campaign.managementPurpose === 'SALES'
      ? { salesFestivalId: campaign.salesFestivalId }
      : {}),
    status: campaign.status,
    archivedAt: campaign.archivedAt?.toISOString() ?? null,
    revision: campaign.revision,
    startsAt: campaign.startsAt.toISOString(),
    endsAt: campaign.endsAt.toISOString(),
    startsTehran: formatTehranDate(campaign.startsAt),
    endsTehran: formatTehranDate(campaign.endsAt),
  };
}

@Injectable()
export class CampaignsService {
  private readonly logger = new Logger(CampaignsService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly mediaUrls: PublicMediaUrlService,
    @Optional() private readonly landings?: CampaignLandingsService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async list({
    page = 1,
    view,
    q,
    status,
    fromTehran,
    toTehran,
    sort,
    salesKind,
    festivalId,
    activityVersion,
    management,
  }: CampaignListQueryDto = {}): Promise<CampaignListDto> {
    if (q?.includes('\0')) throw new BadRequestException('Invalid campaign search.');
    const from = fromTehran ? parseTehranDate(fromTehran) : null;
    const to = toTehran ? parseTehranDate(toTehran) : null;
    if (from && to && from >= to)
      throw new BadRequestException('The end time must follow the start time.');
    const direction = sort === 'oldest' ? 'asc' : 'desc';
    const query = {
      where: {
        ...(view ? listFilters[view] : {}),
        revisions: { none: { action: campaignDraftDiscardAction } },
        ...(activityVersion ? { activityVersion } : {}),
        ...(festivalId ? { AND: [festivalActivities(festivalId)] } : {}),
        ...(view === 'sales' && salesKind
          ? { managementPurpose: salesKind === 'offers' ? 'SALES' : null }
          : {}),
        ...(q ? { name: { contains: q.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' } } : {}),
        ...(status ? { status } : {}),
        ...(from ? { endsAt: { gt: from } } : {}),
        ...(to ? { startsAt: { lt: to } } : {}),
      },
      orderBy: [{ startsAt: direction }, { id: direction }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    } satisfies Prisma.CampaignFindManyArgs;
    type ListRow = Campaign & { _count?: { quotas: number } };
    const readRows = (db: Prisma.TransactionClient): Promise<ListRow[]> =>
      view === 'sales'
        ? db.campaign.findMany({
            ...query,
            include: { _count: { select: { quotas: true } } },
          })
        : db.campaign.findMany(query);
    function listPage(rows: ListRow[]) {
      return {
        items: rows.slice(0, pageSize).map((campaign) => ({
          ...summarize(campaign),
          ...(campaign._count
            ? {
                salesDetails: {
                  allProducts: campaign.allProducts,
                  selectedProducts: campaign.productIds.length,
                  selectedCategories: campaign.categoryIds.length,
                  discountBudgetToman: discountBudget(campaign),
                  quotaProducts: campaign._count.quotas,
                },
              }
            : {}),
        })),
        page,
        hasMore: rows.length > pageSize,
      };
    }
    if (!management) return listPage(await readRows(this.db));
    return this.db.$transaction(
      async (tx) => {
        const [rows, groups] = await Promise.all([
          readRows(tx),
          tx.campaign.groupBy({ by: ['status'], where: query.where, _count: { _all: true } }),
        ]);
        const eligible = await this.discardableDraftIds(tx, rows.slice(0, pageSize));
        const result = listPage(rows);
        const counts = new Map(groups.map(({ status, _count }) => [status, _count._all]));
        return {
          ...result,
          items: result.items.map((row) => ({ ...row, mayDiscardDraft: eligible.has(row.id) })),
          counts: {
            total: groups.reduce((sum, group) => sum + group._count._all, 0),
            active: counts.get('ACTIVE') ?? 0,
            drafts: counts.get('DRAFT') ?? 0,
          },
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  overview(filters: CampaignOverviewQueryDto, now = new Date()) {
    return readCampaignOverview(
      this.db,
      filters,
      filters.view ? listFilters[filters.view] : undefined,
      now,
    );
  }

  async relatedActivities(
    id: string,
    page: number,
    options: CampaignRelatedActivitiesQueryDto = {},
    canReadFinance = false,
  ): Promise<CampaignRelatedActivitiesDto> {
    return this.db.$transaction(
      async (tx) => {
        const source = await tx.campaign.findUnique({
          where: { id },
          include: { relatedSalesCampaign: salesFestivalSelection },
        });
        if (!source) throw new NotFoundException('Campaign not found.');
        const festivalV2 = source.kind === 'FESTIVAL' && source.activityVersion === 2;
        const available = options.selection === 'available';
        if (available && (!festivalV2 || !options.role))
          throw new BadRequestException('Choose a festival activity role.');
        if (options.q?.includes('\0')) throw new BadRequestException('Invalid campaign search.');
        const linkedIds = [
          source.salesFestivalId,
          source.relatedFestivalId,
          source.relatedSalesCampaignId,
          source.relatedSalesCampaign?.salesFestivalId,
        ].filter((value): value is string => Boolean(value));
        const relationshipWhere = {
          id: { not: id },
          OR: [
            { id: { in: linkedIds } },
            ...festivalActivities(id).OR,
            { relatedSalesCampaignId: id },
          ],
        } satisfies Prisma.CampaignWhereInput;
        const roleWhere =
          options.role === 'SALES'
            ? { managementPurpose: 'SALES' as const }
            : options.role === 'MARKETING'
              ? { marketingDestinationPath: { not: null } }
              : {};
        const availableWhere: Prisma.CampaignWhereInput = {
          status: 'DRAFT',
          archivedAt: null,
          activityVersion: 2,
          ...(options.role === 'SALES'
            ? { salesFestivalId: null }
            : { relatedFestivalId: null, relatedSalesCampaignId: null }),
        };
        const related = await tx.campaign.findMany({
          where: {
            ...(available ? availableWhere : relationshipWhere),
            ...roleWhere,
            ...(options.q?.trim()
              ? { name: { contains: options.q.trim(), mode: 'insensitive' } }
              : {}),
          },
          include: { relatedSalesCampaign: salesFestivalSelection },
          orderBy: [{ startsAt: 'desc' }, { id: 'asc' }],
          skip: (page - 1) * pageSize,
          take: pageSize + 1,
        });
        let totals: CampaignRelatedActivitiesDto['totals'];
        if (festivalV2 && !available) {
          const sums = await tx.campaign.groupBy({
            by: ['managementPurpose', 'kind'],
            where: { ...relationshipWhere, archivedAt: null },
            _sum: { budgetToman: true, plannedChannelCostToman: true },
          });
          totals = {
            salesBudgetToman:
              sums.find(({ managementPurpose }) => managementPurpose === 'SALES')?._sum
                .budgetToman ?? 0,
            plannedMarketingCostToman:
              sums.find(({ kind }) => kind === 'MARKETING')?._sum.plannedChannelCostToman ?? 0,
          };
          if (canReadFinance) {
            const costs = await tx.growthCampaignCost.aggregate({
              where: {
                campaign: {
                  lifecycle: { is: { ...relationshipWhere, archivedAt: null, kind: 'MARKETING' } },
                },
              },
              _sum: { amountToman: true },
            });
            totals.recordedMarketingCostToman = costs._sum.amountToman;
          }
        }
        return {
          items: related.slice(0, pageSize).map((activity) => ({
            ...summarize(activity),
            relationships: describeCampaignRelationships(source, activity),
            ...(festivalV2
              ? {
                  warnings: !overlappingActivityWindow(activity, source, source.startsAt)
                    ? ['The activity dates do not overlap the festival.']
                    : [],
                }
              : {}),
          })),
          page,
          hasMore: related.length > pageSize,
          ...(totals ? { totals } : {}),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async detail(id: string, historyPage: number): Promise<CampaignDetailDto> {
    const campaign = await this.db.campaign.findUnique({
      where: { id },
      include: {
        tracking: { select: { campaign: true } },
        media: true,
        promotion: true,
        revisions: {
          include: { actor: { select: { firstName: true, lastName: true } } },
          orderBy: { version: 'desc' },
          skip: (historyPage - 1) * pageSize,
          take: pageSize + 1,
        },
      },
    });
    if (!campaign) throw new NotFoundException('Campaign not found.');
    const [products, categories, budget, mayDiscardDraft, quotaProducts] = await Promise.all([
      this.db.product.findMany({
        where: { id: { in: campaign.productIds } },
        select: { slug: true },
        orderBy: { slug: 'asc' },
      }),
      this.db.category.findMany({
        where: { id: { in: campaign.categoryIds } },
        select: { slug: true },
        orderBy: { slug: 'asc' },
      }),
      campaignBudget(this.db, campaign, campaign.promotion, { warnings: true }),
      this.mayDiscardDraft(this.db, campaign),
      isV2SalesOffer(campaign)
        ? this.db.campaignQuota.groupBy({ by: ['productId'], where: { campaignId: id } })
        : null,
    ]);
    return {
      ...summarize(campaign),
      goal: campaign.goal,
      channel: campaign.channel,
      trackingId: campaign.trackingId,
      trackingLabel: campaign.tracking.campaign,
      ...(campaign.marketingDestinationPath
        ? {
            marketing: {
              destinationPath: campaign.marketingDestinationPath,
              relatedFestivalId: campaign.relatedFestivalId,
              relatedSalesCampaignId: campaign.relatedSalesCampaignId,
            },
          }
        : {}),
      allProducts: campaign.allProducts,
      ...(quotaProducts
        ? {
            salesScopeMode: campaign.salesScopeMode,
            salesDetails: {
              allProducts: campaign.allProducts,
              selectedProducts: campaign.productIds.length,
              selectedCategories: campaign.categoryIds.length,
              discountBudgetToman: budget.discountBudgetToman,
              quotaProducts: quotaProducts.length,
            },
          }
        : {}),
      productSlugs: products.map(({ slug }) => slug),
      categorySlugs: categories.map(({ slug }) => slug),
      budgetToman: campaign.budgetToman,
      plannedChannelCostToman: campaign.plannedChannelCostToman,
      audience: campaign.audience,
      budget,
      mayDiscardDraft,
      message: campaign.message,
      bannerEnabled: campaign.bannerEnabled,
      bannerPriority: campaign.bannerPriority,
      ctaPath: campaign.ctaPath,
      ctaLabel: campaign.ctaLabel,
      media: this.media(campaign.media),
      history: campaign.revisions
        .slice(0, pageSize)
        .map(({ version, action, actorUserId, actor, snapshot, recordedAt }, index) => {
          const historySnapshot = { ...readCampaignSnapshot(snapshot) };
          delete historySnapshot.commandFingerprint;
          const actorName = [actor?.firstName, actor?.lastName].filter(Boolean).join(' ');
          return {
            version,
            action,
            actorUserId,
            ...(actorName ? { actorName } : {}),
            recordedAt: recordedAt.toISOString(),
            snapshot: historySnapshot,
            displayChanges: campaignRevisionChanges(
              action,
              historySnapshot,
              campaign.revisions.slice(index + 1),
            ),
          };
        }),
      historyPage,
      hasMoreHistory: campaign.revisions.length > pageSize,
    };
  }

  selectProducts(query: CampaignProductQueryDto | string) {
    const filters = typeof query === 'string' ? { q: query } : query;
    return this.db.$transaction((tx) => selectCampaignProducts(tx, this.mediaUrls, filters), {
      isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
      timeout: 10_000,
    });
  }

  selectionTaxonomy() {
    return campaignTaxonomy(this.db);
  }

  async selectCollections(q?: string, page = 1, visibility?: 'live' | 'library', now = new Date()) {
    if (q?.includes('\0')) throw new BadRequestException('Invalid collection search.');
    const liveFestival = visibility === 'live' ? await visibleFestivalId(this.db, now) : undefined;
    const rows = await this.db.campaignLanding.findMany({
      where: {
        ...(visibility ? {} : { collectionMode: 'FILTERED' }),
        campaign: {
          kind: { not: 'MARKETING' },
          managementPurpose: null,
          archivedAt: null,
          ...(visibility === 'live'
            ? {
                status: 'ACTIVE',
                startsAt: { lte: now },
                endsAt: { gt: now },
                ...excludeOtherFestivals(liveFestival),
              }
            : {}),
        },
        ...(q
          ? {
              OR: [
                { title: { contains: q, mode: 'insensitive' } },
                { slug: { contains: q, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      select: { campaignId: true, slug: true, title: true },
      orderBy: [{ updatedAt: 'desc' }, { campaignId: 'asc' }],
      skip: (page - 1) * 20,
      take: 21,
    });
    return {
      page,
      hasMore: rows.length > 20,
      items: rows
        .slice(0, 20)
        .map(({ campaignId, slug, title }) => ({ id: campaignId, slug, name: title })),
    };
  }

  async simulate(id: string, input: CampaignSimulationInputDto) {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({
          where: { id },
          include: { promotion: true },
        });
        if (!campaign) throw new NotFoundException('Campaign not found.');
        this.assertRevision(campaign, input.expectedRevision);
        if (campaign.activityVersion === 2)
          return simulateV2Campaign(tx, campaign, campaign.promotion, input);
        if (
          input.candidateCampaignIds?.length ||
          input.couponCode !== undefined ||
          input.customerId ||
          input.items.some(({ variantId }) => variantId)
        )
          throw new BadRequestException(
            'Use version 2 offer options only with a version 2 sales offer.',
          );
        return simulateCampaign(tx, campaign, campaign.promotion, input);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async create(input: CreateCampaignDto, actorUserId: string): Promise<CampaignSummaryDto> {
    const kind = input.kind ?? 'LEGACY';
    const managementPurpose = input.managementPurpose ?? null;
    const activityVersion = input.activityVersion ?? null;
    const isSalesOffer = managementPurpose === 'SALES';
    if (input.festivalPage && input.festivalPage.slug !== input.slug)
      throw new BadRequestException('Use one slug for the festival and its public page.');
    if (isSalesOffer && (kind !== 'LEGACY' || input.trackingId || input.trackingLabel))
      throw new BadRequestException('Sales offers use an internal campaign identity.');
    if (activityVersion === 2 && kind !== 'FESTIVAL' && !isSalesOffer && !input.marketing)
      throw new BadRequestException('Choose a dedicated campaign activity.');
    const identityPrefix = input.marketing
      ? 'marketing'
      : isSalesOffer
        ? 'sales'
        : kind === 'FESTIVAL'
          ? 'festival'
          : null;
    const internalIdentity = identityPrefix ? `${identityPrefix}-${randomUUID()}` : null;
    const trackingId = internalIdentity ?? normalizeAttributionToken(input.trackingId, 64);
    const trackingLabel = internalIdentity ?? normalizeAttributionToken(input.trackingLabel);
    if (!trackingId || !trackingLabel)
      throw new BadRequestException('Enter valid campaign tracking labels.');

    try {
      return await this.db.$transaction(async (tx) => {
        if (input.salesFestivalId || input.marketing) await lockFestivalWindow(tx);
        const draft = await this.prepareDraft(tx, input, kind, managementPurpose, activityVersion);
        await ensureCampaignLinkIdentity(tx, trackingId, trackingLabel);
        let slug = input.slug;
        if (input.festivalPage?.seoMode === 'RECURRING') {
          await lockCampaignLandingPath(tx, slug);
          const previous = await tx.campaign.findUnique({
            where: { slug },
            select: { landing: { select: { slug: true, seoMode: true } } },
          });
          if (previous?.landing?.slug === slug && previous.landing.seoMode === 'RECURRING') {
            slug = trackingId;
          }
        }
        const campaign = await tx.campaign.create({
          data: {
            ...draft,
            kind,
            managementPurpose,
            activityVersion,
            slug,
            trackingId,
            ownerId: actorUserId,
          },
        });
        const page = await this.saveFestivalPageIdentity(tx, campaign, input);
        await this.recordRevision(
          tx,
          campaign,
          'CREATE',
          actorUserId,
          page ? { details: { festivalPage: page } } : undefined,
        );
        return summarize(campaign);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This campaign slug or tracking identifier is already in use.');
      }
      throw error;
    }
  }

  async update(
    id: string,
    input: UpdateCampaignDto,
    actorUserId: string,
  ): Promise<CampaignSummaryDto> {
    return this.db.$transaction(async (tx) => {
      await lockFestivalWindow(tx);
      const current = await this.lockCampaign(tx, id);
      this.assertRevision(current, input.expectedRevision);
      if (current.status !== 'DRAFT')
        throw new ConflictException('Only draft campaigns can be edited.');

      const kind = input.kind ?? current.kind;
      if (kind !== current.kind && (current.kind !== 'LEGACY' || current.managementPurpose)) {
        throw new ConflictException('Only a legacy draft can be classified as a festival.');
      }
      const draft = await this.prepareDraft(
        tx,
        input,
        kind,
        current.managementPurpose,
        current.activityVersion,
        current,
      );
      const windowChanged =
        draft.startsAt.getTime() !== current.startsAt.getTime() ||
        draft.endsAt.getTime() !== current.endsAt.getTime();
      if (discountBudget(draft) < discountBudget(current)) {
        const usage = await (current.activityVersion === 2 ? offerCommitmentUsage : promotionUsage)(
          tx,
          id,
        );
        const rule =
          current.activityVersion === 2
            ? await tx.campaignPromotion.findUnique({
                where: { campaignId: id },
                select: { v2PricingPolicy: true },
              })
            : null;
        const committed =
          current.activityVersion === 2
            ? committedDiscount(usage)
            : committedCampaignIncentives(usage);
        if (
          readV2PricingPolicy(rule?.v2PricingPolicy)?.limitBudget !== false &&
          discountBudget(draft) < committed
        )
          throw new BadRequestException('The discount budget is below existing commitments.');
      }
      if (current.activityVersion !== 2 && windowChanged) {
        const quotas = await tx.campaignQuota.findMany({
          where: { campaignId: id },
          select: { productId: true },
        });
        await assertExclusiveQuotaWindow(
          tx,
          id,
          draft,
          quotas.map(({ productId }) => productId),
        );
      }
      const campaign = await tx.campaign.update({
        where: { id },
        data: { ...draft, kind, revision: { increment: 1 } },
      });
      const page = await this.saveFestivalPageIdentity(tx, campaign, input);
      await this.recordRevision(
        tx,
        campaign,
        kind === current.kind ? 'EDIT' : 'CLASSIFY_FESTIVAL',
        actorUserId,
        page ? { details: { festivalPage: page } } : undefined,
      );
      const changes = campaignRelationshipChanges(current, campaign);
      const summary = summarize(campaign);
      return changes.length
        ? attachHumanAuditEvent(summary, {
            title: `روابط کمپین «${campaign.name}» تغییر کرد.`,
            entityName: campaign.name,
            operationType: 'UPDATE',
            changes,
          })
        : summary;
    });
  }

  private async saveFestivalPageIdentity(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    input: CampaignDraftDto,
  ) {
    if (!input.festivalPage) return null;
    if (campaign.kind !== 'FESTIVAL' || !this.landings)
      throw new BadRequestException('Public festival identity requires a festival.');
    return this.landings.saveFestivalPageIdentity(
      tx,
      campaign.id,
      input.festivalPage,
      campaign.activityVersion === 2,
    );
  }

  async updateRelationships(
    id: string,
    input: CampaignRelationshipsUpdateDto,
    actorUserId: string,
  ) {
    const links = {
      salesFestivalId: input.salesFestivalId?.toLowerCase() ?? input.salesFestivalId,
      relatedFestivalId: input.relatedFestivalId?.toLowerCase() ?? input.relatedFestivalId,
      relatedSalesCampaignId:
        input.relatedSalesCampaignId?.toLowerCase() ?? input.relatedSalesCampaignId,
    };
    const fingerprint = campaignCommandFingerprint(input, links);
    return this.db.$transaction(async (tx) => {
      await lockFestivalWindow(tx);
      const current = await this.lockCampaign(tx, id);
      if (
        await this.replayedDraftCommand(
          tx,
          id,
          input.requestId,
          relationshipAction,
          actorUserId,
          fingerprint,
        )
      )
        return summarize(current);
      this.assertRevision(current, input.expectedRevision);
      if (current.status !== 'DRAFT' || current.archivedAt)
        throw new ConflictException('Only draft campaign relationships can be edited.');

      const editsSales = links.salesFestivalId !== undefined;
      const editsMarketing =
        links.relatedFestivalId !== undefined || links.relatedSalesCampaignId !== undefined;
      const role = campaignActivityRole(current);
      if (editsSales === editsMarketing || (editsSales ? role !== 'SALES' : role !== 'MARKETING'))
        throw new BadRequestException('Supply relationships for the current campaign role.');
      const data: Partial<Pick<Campaign, (typeof relationshipFields)[number]>> = editsSales
        ? { salesFestivalId: await prepareSalesFestivalId(tx, links.salesFestivalId, current) }
        : await prepareMarketingRelationships(tx, links, current.activityVersion, current);
      if (
        relationshipFields.every(
          (field) => data[field] === undefined || data[field] === current[field],
        )
      )
        throw new BadRequestException('Choose a different relationship.');
      const updated = await tx.campaign.update({
        where: { id },
        data: { ...data, revision: { increment: 1 } },
      });
      const reason = sanitizeAuditText(input.reason, 500);
      await this.recordRevision(tx, updated, relationshipAction, actorUserId, {
        requestId: input.requestId,
        command: { reason, fingerprint },
      });
      return attachHumanAuditEvent(summarize(updated), {
        title: `روابط کمپین «${updated.name}» تغییر کرد.`,
        entityName: updated.name,
        operationType: 'UPDATE',
        changes: [
          ...campaignRelationshipChanges(current, updated),
          { field: 'reason', label: 'دلیل تغییر', before: null, after: reason },
        ],
      });
    });
  }

  async discardDraft(id: string, input: CampaignDraftCommandDto, actorUserId: string) {
    const fingerprint = campaignCommandFingerprint(input);
    return this.db.$transaction(async (tx) => {
      const current = await this.lockCampaign(tx, id);
      if (
        await this.replayedDraftCommand(
          tx,
          id,
          input.requestId,
          campaignDraftDiscardAction,
          actorUserId,
          fingerprint,
        )
      )
        return summarize(current);
      this.assertRevision(current, input.expectedRevision);
      if (!discardableDraft(current))
        throw new ConflictException(
          'Only dedicated marketing or version 2 drafts can be discarded.',
        );
      if (!(await this.mayDiscardDraft(tx, current)))
        throw new ConflictException(
          'Drafts with relationships, usage, or prior operations cannot be discarded.',
        );
      const updated = await tx.campaign.update({
        where: { id },
        data: { status: 'ENDED', revision: { increment: 1 } },
      });
      const reason = sanitizeAuditText(input.reason, 500);
      await this.recordRevision(tx, updated, campaignDraftDiscardAction, actorUserId, {
        requestId: input.requestId,
        command: { reason, fingerprint },
      });
      return attachHumanAuditEvent(summarize(updated), {
        title: `پیش‌نویس «${updated.name}» کنار گذاشته شد.`,
        entityName: updated.name,
        operationType: 'DELETE',
        changes: [
          { field: 'status', label: 'وضعیت کمپین', before: current.status, after: updated.status },
          { field: 'reason', label: 'دلیل کنارگذاری', before: null, after: reason },
        ],
      });
    });
  }

  private async mayDiscardDraft(tx: Prisma.TransactionClient, campaign: Campaign) {
    return (await this.discardableDraftIds(tx, [campaign])).has(campaign.id);
  }

  private async discardableDraftIds(tx: Prisma.TransactionClient, campaigns: Campaign[]) {
    const ids = campaigns.filter(discardableDraft).map(({ id }) => id);
    if (!ids.length) return new Set<string>();
    const drafts = await tx.campaign.findMany({
      where: {
        id: { in: ids },
        relatedFestivalId: null,
        relatedSalesCampaignId: null,
        salesFestivalId: null,
        festivalMarketing: { none: {} },
        salesMarketing: { none: {} },
        festivalSales: { none: {} },
        promotion: null,
        landing: null,
        quotas: { none: {} },
        orderQuotes: { none: {} },
        offerCommitments: { none: {} },
        tracking: { costs: { none: {} } },
        revisions: { every: { action: { in: ['CREATE', 'EDIT', copyDraftAction] } } },
      },
      select: { id: true, trackingId: true },
    });
    if (!drafts.length) return new Set<string>();
    const where = { campaignId: { in: drafts.map(({ trackingId }) => trackingId) } };
    const [trackedOrder, trackedEvent] = await Promise.all([
      tx.orderAttribution.groupBy({ by: ['campaignId'], where }),
      tx.growthFunnelEvent.groupBy({ by: ['campaignId'], where }),
    ]);
    const used = new Set([...trackedOrder, ...trackedEvent].map(({ campaignId }) => campaignId));
    return new Set(drafts.filter(({ trackingId }) => !used.has(trackingId)).map(({ id }) => id));
  }

  async copyDraft(
    id: string,
    input: CopyCampaignDraftDto,
    actorUserId: string,
  ): Promise<CampaignSummaryDto> {
    const startsAt = parseTehranDate(input.startsTehran);
    const endsAt = parseTehranDate(input.endsTehran);
    if (startsAt >= endsAt)
      throw new BadRequestException('The end time must follow the start time.');
    const slug = `copy-${createHash('sha256').update(`${id}:${input.requestId}`).digest('hex').slice(0, 40)}`;
    const fingerprint = createHash('sha256')
      .update(JSON.stringify([id, input.expectedRevision, startsAt, endsAt]))
      .digest('hex');
    return this.db.$transaction(
      async (tx) => {
        const current = await this.lockCampaign(tx, id);
        const existing = await tx.campaign.findUnique({ where: { slug } });
        if (existing) {
          if (
            await this.replayedDraftCommand(
              tx,
              existing.id,
              input.requestId,
              copyDraftAction,
              actorUserId,
              fingerprint,
            )
          )
            return summarize(existing);
          throw new ConflictException('This campaign copy identifier is already in use.');
        }
        this.assertRevision(current, input.expectedRevision);
        if (
          !dedicatedActivity(current) ||
          (await tx.campaignRevision.findFirst({
            where: { campaignId: id, action: campaignDraftDiscardAction },
            select: { version: true },
          }))
        )
          throw new ConflictException('This activity cannot be copied.');
        if (endsAt <= new Date())
          throw new BadRequestException('The campaign end time has passed.');
        await this.validateScope(tx, current);
        if (current.mediaId) await this.checkMedia(tx, current.mediaId);
        if (current.marketingDestinationPath)
          await validateMarketingDestination(tx, current.marketingDestinationPath, new Date());
        await ensureCampaignLinkIdentity(tx, slug, slug);
        const draft = await tx.campaign.create({
          data: {
            slug,
            trackingId: slug,
            ownerId: actorUserId,
            name: `نسخهٔ جدید ${current.name}`.slice(0, 150),
            startsAt,
            endsAt,
            kind: current.kind,
            managementPurpose: current.managementPurpose,
            activityVersion: current.activityVersion,
            salesScopeMode: current.salesScopeMode,
            goal: current.goal,
            message: current.message,
            channel: current.channel,
            allProducts: current.allProducts,
            productIds: current.productIds,
            categoryIds: current.categoryIds,
            budgetToman: current.budgetToman,
            plannedChannelCostToman: current.plannedChannelCostToman,
            audience: current.audience,
            marketingDestinationPath: current.marketingDestinationPath,
            bannerEnabled: current.bannerEnabled,
            bannerPriority: current.bannerPriority,
            mediaId: current.mediaId,
            ctaPath: current.ctaPath,
            ctaLabel: current.ctaLabel,
          },
        });
        const { assetIds, ...copyDetails } = await copyCampaignConfiguration(
          tx,
          current,
          draft,
          actorUserId,
        );
        if (draft.kind === 'FESTIVAL') await this.landings?.validateFestivalCopy(tx, draft);
        await this.recordRevision(tx, draft, copyDraftAction, actorUserId, {
          requestId: input.requestId,
          command: { reason: 'تکثیر تنظیمات فعالیت', fingerprint },
          details: { copiedFrom: id, ...copyDetails },
          assetIds,
        });
        return summarize(draft);
      },
      { timeout: 10_000 },
    );
  }

  async previewLiveEdit(
    id: string,
    input: CampaignLiveEditDto,
  ): Promise<CampaignLiveEditPreviewDto> {
    return this.db.$transaction(async (tx) => {
      await lockFestivalWindow(tx);
      const current = await this.lockCampaign(tx, id);
      const { changes, previewFingerprint } = await this.prepareLiveEdit(tx, current, input);
      return { changes, previewFingerprint };
    });
  }

  async publishLiveEdit(
    id: string,
    input: PublishCampaignLiveEditDto,
    actorUserId: string,
  ): Promise<CampaignSummaryDto> {
    const reason = sanitizeAuditText(input.reason, 500);
    if (!reason) throw new BadRequestException('Enter the reason for publishing this change.');
    const fingerprint = createHash('sha256')
      .update(
        JSON.stringify([
          input.expectedRevision,
          reason,
          input.previewFingerprint,
          input.name.trim(),
          input.goal.trim(),
          input.message.trim(),
        ]),
      )
      .digest('hex');
    return this.db.$transaction(
      async (tx) => {
        await lockFestivalWindow(tx);
        const current = await this.lockCampaign(tx, id);
        if (
          await this.replayedDraftCommand(
            tx,
            id,
            input.requestId,
            liveEditAction,
            actorUserId,
            fingerprint,
          )
        )
          return summarize(current);
        const { changes, data, previewFingerprint } = await this.prepareLiveEdit(
          tx,
          current,
          input,
        );
        if (input.previewFingerprint !== previewFingerprint)
          throw new ConflictException('Preview the current changes again before publishing.');
        const updated = await tx.campaign.update({
          where: { id },
          data: { ...data, revision: { increment: 1 } },
        });
        const publication =
          updated.kind === 'FESTIVAL'
            ? await this.landings?.recordPublication(tx, updated, 'live-edit')
            : undefined;
        await this.recordRevision(tx, updated, liveEditAction, actorUserId, {
          requestId: input.requestId,
          publication,
          command: { reason, fingerprint },
          details: { changes },
        });
        const labels = { name: 'نام', goal: 'هدف', message: 'توضیحات یا پیام' };
        return attachHumanAuditEvent(summarize(updated), {
          title: `تغییرات «${updated.name}» منتشر شد.`,
          entityName: updated.name,
          operationType: 'UPDATE',
          changes: changes.map((item) => ({ ...item, label: labels[item.field] })),
        });
      },
      { timeout: 10_000 },
    );
  }

  private async prepareLiveEdit(
    tx: Prisma.TransactionClient,
    current: Campaign,
    input: CampaignLiveEditDto,
  ) {
    this.assertRevision(current, input.expectedRevision);
    const now = new Date();
    if (
      !dedicatedActivity(current) ||
      current.archivedAt ||
      current.status !== 'ACTIVE' ||
      current.startsAt > now ||
      current.endsAt <= now
    )
      throw new ConflictException('Live editing is only available during an active campaign.');
    const data = {
      name: input.name.trim(),
      goal: input.goal.trim(),
      message: input.message.trim(),
    };
    if (
      !data.name ||
      (!current.marketingDestinationPath &&
        ((!data.goal && current.kind !== 'FESTIVAL') || !data.message))
    )
      throw new BadRequestException('Enter the required campaign name and description.');
    const changes = (['name', 'goal', 'message'] as const)
      .filter((field) => data[field] !== current[field])
      .map((field) => ({ field, before: current[field], after: data[field] }));
    if (!changes.length) throw new BadRequestException('Change at least one campaign field first.');
    await this.validatePublication(tx, { ...current, ...data }, now, true);
    const previewFingerprint = createHash('sha256')
      .update(JSON.stringify([current.id, current.revision, data]))
      .digest('hex');
    return { data, changes, previewFingerprint };
  }

  async publicationGate(
    id: string,
    action: CampaignPublicationGateQueryDto['action'],
  ): Promise<CampaignPublicationGateDto> {
    return this.db.$transaction(
      async (tx) => {
        const current = await tx.campaign.findUnique({
          where: { id },
          include: { promotion: true },
        });
        if (!current) throw new NotFoundException('Campaign not found.');
        const blockers: string[] = [];
        const scopeWarnings: string[] = [];
        const festivalIssues: FestivalPublicationIssueDto[] | undefined =
          current.kind === 'FESTIVAL' ? [] : undefined;
        try {
          await this.assertPublicationAction(
            tx,
            current,
            action,
            new Date(),
            blockers,
            scopeWarnings,
            festivalIssues,
          );
        } catch (error) {
          if (!(error instanceof BadRequestException || error instanceof ConflictException))
            throw error;
          if (festivalIssues)
            festivalIssues.push({ step: 'basics', severity: 'BLOCKER', message: error.message });
          else blockers.push(error.message);
        }
        const { warnings, blockers: budgetBlockers } = await campaignBudget(
          tx,
          current,
          current.promotion,
          {
            warnings: true,
          },
        );
        if (festivalIssues) {
          for (const message of warnings)
            festivalIssues.push({ step: 'promotion', severity: 'WARNING', message });
        }
        const reviewBlockers = festivalIssues
          ? [
              ...new Set(
                festivalIssues
                  .filter(({ severity }) => severity === 'BLOCKER')
                  .map(({ message }) => message),
              ),
            ]
          : isV2SalesOffer(current)
            ? [
                ...new Set([
                  ...blockers,
                  ...budgetBlockers.filter(
                    (message) => message !== 'Configure a promotion for this sales offer.',
                  ),
                ]),
              ]
            : blockers;
        return {
          revision: current.revision,
          ready: reviewBlockers.length === 0,
          blockers: reviewBlockers,
          warnings: festivalIssues
            ? [
                ...new Set(
                  festivalIssues
                    .filter(({ severity }) => severity === 'WARNING')
                    .map(({ message }) => message),
                ),
              ]
            : [...warnings, ...scopeWarnings],
          ...(festivalIssues ? { festivalIssues } : {}),
        };
      },
      { timeout: 10_000 },
    );
  }

  private async assertPublicationAction(
    tx: Prisma.TransactionClient,
    current: Campaign,
    action: Exclude<CampaignAction, 'ARCHIVE' | 'EXTEND'>,
    now: Date,
    reviewBlockers?: string[],
    reviewWarnings?: string[],
    festivalIssues?: FestivalPublicationIssueDto[],
  ) {
    const directSale = current.status === 'DRAFT' && isV2SalesOffer(current);
    const status =
      directSale && action === 'PUBLISH_NOW'
        ? 'ACTIVE'
        : directSale && action === 'SCHEDULE'
          ? 'SCHEDULED'
          : campaignTransition(current.status, action);
    if (!status || current.archivedAt)
      throw new ConflictException(
        'This transition is unavailable for the current campaign status.',
      );
    if (status === current.status) return status;
    if (action === 'PUBLISH_NOW' && !dedicatedActivity(current))
      throw new ConflictException(
        'Immediate publication is only available for dedicated campaign activities.',
      );
    const timeBlocker =
      action === 'PUBLISH_NOW' && current.startsAt > now
        ? 'The campaign start time has not arrived.'
        : directSale && action === 'SCHEDULE' && current.startsAt <= now
          ? 'Choose a future start time to schedule this sales offer.'
          : null;
    if (timeBlocker) {
      if (festivalIssues)
        festivalIssues.push({ step: 'basics', severity: 'BLOCKER', message: timeBlocker });
      else if (reviewBlockers && isV2SalesOffer(current)) reviewBlockers.push(timeBlocker);
      else throw new BadRequestException(timeBlocker);
    }
    if (status === 'APPROVED' || status === 'SCHEDULED' || status === 'ACTIVE')
      await this.validatePublication(
        tx,
        current,
        now,
        status === 'ACTIVE',
        reviewBlockers,
        reviewWarnings,
        festivalIssues,
      );
    return status;
  }

  private async replayedDraftCommand(
    tx: Prisma.TransactionClient,
    id: string,
    requestId: string,
    action: string,
    actorUserId: string,
    fingerprint: string,
  ) {
    const revision = await tx.campaignRevision.findUnique({
      where: { campaignId_requestId: { campaignId: id, requestId } },
      select: { action: true, actorUserId: true, snapshot: true },
    });
    if (!revision) return false;
    const snapshot = revision.snapshot;
    if (
      revision.action !== action ||
      revision.actorUserId !== actorUserId ||
      !snapshot ||
      typeof snapshot !== 'object' ||
      Array.isArray(snapshot) ||
      snapshot.commandFingerprint !== fingerprint
    )
      throw new ConflictException('This campaign request was already used.');
    return true;
  }

  async transition(
    id: string,
    input: CampaignTransitionDto,
    actorUserId: string,
  ): Promise<CampaignSummaryDto> {
    const { action, requestId, endsTehran } = input;
    if (action !== 'EXTEND' && endsTehran !== undefined)
      throw new BadRequestException('Provide a new end time only when extending a festival.');
    const newEnd = endsTehran === undefined ? undefined : parseTehranDate(endsTehran);
    return this.db.$transaction(
      async (tx) => {
        // Lock the graph before rows so edits, the scheduler, and a festival cascade serialize.
        await lockFestivalWindow(tx);
        const current = await this.lockCampaign(tx, id);
        const previous = await tx.campaignRevision.findUnique({
          where: { campaignId_requestId: { campaignId: id, requestId: input.requestId } },
          select: { action: true, actorUserId: true, snapshot: true },
        });
        if (previous) {
          if (
            previous.action !== action ||
            previous.actorUserId !== actorUserId ||
            (newEnd && (previous.snapshot as Prisma.JsonObject).endsAt !== newEnd.toISOString())
          ) {
            throw new ConflictException('This transition request was already used.');
          }
          return summarize(current);
        }
        this.assertRevision(current, input.expectedRevision);
        const now = new Date();
        if (action === 'EXTEND') {
          if (!newEnd)
            throw new BadRequestException('Provide a new end time only when extending a festival.');
          return this.extendFestival(tx, current, newEnd, now, actorUserId, requestId);
        }
        if (action === 'ARCHIVE') {
          if (!dedicatedActivity(current))
            throw new ConflictException('Only dedicated campaign activities can be archived.');
          if (current.status !== 'ENDED') {
            throw new ConflictException('Archiving is unavailable until the activity ends.');
          }
          if (current.archivedAt) return summarize(current);
          const discarded = await tx.campaignRevision.findFirst({
            where: { campaignId: id, action: campaignDraftDiscardAction },
            select: { version: true },
          });
          if (discarded) throw new ConflictException('This draft was already discarded.');
          const archived = await tx.campaign.update({
            where: { id },
            data: { archivedAt: now, revision: { increment: 1 } },
          });
          await this.recordRevision(tx, archived, action, actorUserId, { requestId });
          return attachHumanAuditEvent(summarize(archived), {
            title: `«${current.name}» بایگانی شد.`,
            entityName: current.name,
            operationType: 'STATUS_CHANGE',
            changes: [
              {
                field: 'archivedAt',
                label: 'زمان بایگانی',
                before: null,
                after: now.toISOString(),
              },
            ],
          });
        }
        const status = await this.assertPublicationAction(tx, current, action, now);
        if (status === current.status) return summarize(current);
        const changed = await this.setStatus(tx, current, status, action, actorUserId, requestId);
        if (
          current.kind === 'FESTIVAL' &&
          (action === 'PAUSE' || action === 'RESUME' || action === 'END')
        )
          await this.applyFestivalTransition(tx, changed, action, now, actorUserId);
        const updated = summarize(changed);
        const directlyScheduled =
          action === 'SCHEDULE' && current.status === 'DRAFT' && isV2SalesOffer(current);
        if (action !== 'PAUSE' && action !== 'PUBLISH_NOW' && !directlyScheduled) return updated;
        return attachHumanAuditEvent(updated, {
          title:
            action === 'PAUSE'
              ? `کمپین «${current.name}» متوقف شد.`
              : directlyScheduled
                ? `«${current.name}» زمان‌بندی شد.`
                : `«${current.name}» منتشر شد.`,
          entityName: current.name,
          operationType: 'STATUS_CHANGE',
          changes: [
            { field: 'status', label: 'وضعیت کمپین', before: current.status, after: status },
          ],
        });
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted },
    );
  }

  async advance(now = new Date()): Promise<number> {
    const dueWindow = Prisma.sql`
      ("status" IN ('SCHEDULED', 'ACTIVE', 'PAUSED') AND "endsAt" <= ${now})
      OR ("kind" = 'FESTIVAL' AND "status" = 'APPROVED' AND "endsAt" <= ${now})
      OR ("status" = 'SCHEDULED' AND "startsAt" <= ${now} AND (
        "salesFestivalId" IS NULL OR EXISTS (
          SELECT 1 FROM "campaigns" festival
          WHERE festival.id = candidate."salesFestivalId"
            AND festival.status = 'ACTIVE' AND festival."archivedAt" IS NULL
            AND festival."startsAt" <= ${now} AND festival."endsAt" > ${now}
        )
      ))
    `;
    const due = await this.db.$queryRaw<Array<{ id: string }>>`
      SELECT id FROM "campaigns" candidate WHERE ${dueWindow}
      ORDER BY "endsAt", id LIMIT 25
    `;
    let advanced = 0;
    for (const { id } of due) {
      try {
        const changed = await this.db.$transaction(
          async (tx) => {
            await lockFestivalWindow(tx);
            const [locked] = await tx.$queryRaw<Array<{ id: string }>>`
              SELECT id FROM "campaigns" candidate WHERE id = ${id}::uuid AND (${dueWindow})
              FOR UPDATE SKIP LOCKED
            `;
            if (!locked) return false;
            const campaign = await tx.campaign.findUniqueOrThrow({ where: { id } });
            if (campaign.endsAt <= now) {
              const ended = await this.setStatus(tx, campaign, 'ENDED', 'EXPIRE', null);
              if (campaign.kind === 'FESTIVAL')
                await this.applyFestivalTransition(tx, ended, 'END', now, null);
              return true;
            }
            if (
              campaign.kind === 'FESTIVAL' ||
              campaign.managementPurpose === 'SALES' ||
              campaign.marketingDestinationPath
            ) {
              try {
                await this.validatePublication(tx, campaign, now, true);
              } catch (error) {
                if (!(error instanceof BadRequestException || error instanceof ConflictException)) {
                  throw error;
                }
                await this.setStatus(
                  tx,
                  campaign,
                  'PAUSED',
                  'PUBLICATION_BLOCKED',
                  null,
                  undefined,
                  error.message,
                );
                return true;
              }
            }
            await this.setStatus(tx, campaign, 'ACTIVE', 'PUBLISH', null);
            return true;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted, timeout: 10_000 },
        );
        if (changed) advanced++;
      } catch (error) {
        const category = error instanceof Error ? error.name : 'UnknownError';
        this.logger.warn(`Campaign ${id} could not advance (${category}).`);
      }
    }
    return advanced;
  }

  private async applyFestivalTransition(
    tx: Prisma.TransactionClient,
    festival: Campaign,
    action: 'PAUSE' | 'RESUME' | 'END',
    now: Date,
    actorUserId: string | null,
  ) {
    const status = { PAUSE: 'PAUSED', RESUME: 'SCHEDULED', END: 'ENDED' } as const;
    const cascade = {
      PAUSE: 'FESTIVAL_PAUSE',
      RESUME: 'FESTIVAL_RESUME',
      END: 'FESTIVAL_END',
    } as const;
    const candidates = await tx.campaign.findMany({
      where: {
        ...festivalActivities(festival.id),
        status: {
          in:
            action === 'PAUSE'
              ? ['ACTIVE', 'SCHEDULED']
              : action === 'RESUME'
                ? ['PAUSED']
                : ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'],
        },
        ...(action === 'END' ? {} : { endsAt: { gt: now } }),
      },
      select: { id: true },
    });
    if (!candidates.length) return;
    await lockQuotaCampaigns(
      tx,
      candidates.map(({ id }) => id),
    );
    const pausedAt =
      action === 'RESUME'
        ? await tx.campaignRevision.findFirst({
            where: { campaignId: festival.id, action: 'PAUSE' },
            orderBy: { version: 'desc' },
            select: { version: true },
          })
        : null;
    const activities = await tx.campaign.findMany({
      where: { id: { in: candidates.map(({ id }) => id) } },
      include: {
        revisions: {
          orderBy: { version: 'desc' },
          take: 1,
          select: { action: true, snapshot: true },
        },
      },
      orderBy: { id: 'asc' },
    });
    for (const activity of activities) {
      if (action === 'RESUME') {
        const [latest] = activity.revisions ?? [];
        const snapshot = latest?.snapshot as Prisma.JsonObject | undefined;
        if (
          !pausedAt ||
          latest?.action !== 'FESTIVAL_PAUSE' ||
          snapshot?.festivalId !== festival.id ||
          snapshot.festivalRevision !== pausedAt.version
        )
          continue;
        try {
          await this.validatePublication(tx, activity, now);
        } catch (error) {
          if (error instanceof BadRequestException || error instanceof ConflictException) continue;
          throw error;
        }
      }
      await this.setStatus(
        tx,
        activity,
        status[action],
        cascade[action],
        actorUserId,
        undefined,
        undefined,
        {
          festivalId: festival.id,
          festivalRevision: festival.revision,
          previousStatus: activity.status,
        },
      );
    }
  }

  private async extendFestival(
    tx: Prisma.TransactionClient,
    current: Campaign,
    endsAt: Date,
    now: Date,
    actorUserId: string,
    requestId: string,
  ) {
    if (
      current.kind !== 'FESTIVAL' ||
      current.archivedAt ||
      !['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'].includes(current.status) ||
      current.endsAt <= now
    )
      throw new ConflictException('Only a festival before its end can be extended.');
    if (endsAt <= current.endsAt)
      throw new BadRequestException('The new end time must be later than the current end time.');

    const extended = { ...current, endsAt };
    await this.validatePublication(tx, extended, now);
    const sales = await tx.campaign.findMany({
      where: {
        salesFestivalId: current.id,
        status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED'] },
        endsAt: { gt: now },
      },
      select: { startsAt: true, endsAt: true },
    });
    if (sales.some((activity) => !overlappingActivityWindow(activity, extended, now)))
      throw new ConflictException(
        'Align the scheduled sales offers with the extended festival window.',
      );

    const updated = await tx.campaign.update({
      where: { id: current.id },
      data: { endsAt, revision: { increment: 1 } },
    });
    const publication =
      updated.status === 'ACTIVE'
        ? await this.landings?.recordPublication(tx, updated, 'extend')
        : undefined;
    await this.recordRevision(tx, updated, 'EXTEND', actorUserId, { requestId, publication });
    return attachHumanAuditEvent(summarize(updated), {
      title: `مهلت جشنوارهٔ «${current.name}» تمدید شد.`,
      entityName: current.name,
      operationType: 'UPDATE',
      changes: [
        {
          field: 'endsAt',
          label: 'زمان پایان',
          before: current.endsAt.toISOString(),
          after: endsAt.toISOString(),
        },
      ],
    });
  }

  async publicActivity(now = new Date()) {
    if (this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false)
      return { activeIds: [] };
    const festivalId = await visibleFestivalId(this.db, now);
    const campaigns = await this.db.campaign.findMany({
      where: {
        status: 'ACTIVE',
        startsAt: { lte: now },
        endsAt: { gt: now },
        archivedAt: null,
        AND: [
          excludeOtherFestivals(festivalId),
          {
            OR: [
              { bannerEnabled: true },
              { promotion: { isNot: null } },
              { landing: { design: { not: Prisma.DbNull } } },
              { landing: { publication: { not: Prisma.DbNull } } },
            ],
          },
        ],
      },
      select: { id: true, kind: true, revision: true },
    });
    const festivalVersions = campaigns.flatMap(({ id, kind, revision }) =>
      kind === 'FESTIVAL' ? [[id, revision] as const] : [],
    );
    return {
      activeIds: campaigns.map(({ id }) => id),
      ...(festivalVersions.length
        ? { festivalVersions: Object.fromEntries(festivalVersions) }
        : {}),
    };
  }

  async publicBanner(now = new Date()): Promise<PublicCampaignDto> {
    if (this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false) return { banner: null };
    const [campaign, placement] = await Promise.all([
      this.db.campaign.findFirst({
        where: {
          kind: { not: 'FESTIVAL' },
          status: 'ACTIVE',
          bannerEnabled: true,
          startsAt: { lte: now },
          endsAt: { gt: now },
          landing: null,
        },
        orderBy: [{ bannerPriority: 'desc' }, { startsAt: 'desc' }, { id: 'asc' }],
        select: {
          id: true,
          startsAt: true,
          bannerPriority: true,
          name: true,
          message: true,
          ctaPath: true,
          ctaLabel: true,
          media: true,
          endsAt: true,
        },
      }),
      this.landings?.placement('HOME', undefined, now),
    ]);
    if (
      placement &&
      (!campaign ||
        placement.priority > campaign.bannerPriority ||
        (placement.priority === campaign.bannerPriority &&
          (placement.startsAt > campaign.startsAt ||
            (placement.startsAt.getTime() === campaign.startsAt.getTime() &&
              placement.campaignId < campaign.id))))
    ) {
      return { banner: placement.banner };
    }
    return {
      banner: campaign && {
        campaignId: campaign.id,
        name: campaign.name,
        message: campaign.message,
        ctaPath: campaign.ctaPath,
        ctaLabel: campaign.ctaLabel,
        endsAt: campaign.endsAt.toISOString(),
        media: this.media(campaign.media),
      },
    };
  }

  private async prepareDraft(
    tx: Prisma.TransactionClient,
    input: CampaignDraftDto,
    kind: Campaign['kind'],
    managementPurpose: Campaign['managementPurpose'],
    activityVersion: Campaign['activityVersion'],
    current?: Campaign,
  ) {
    const startsAt = parseTehranDate(input.startsTehran);
    const endsAt = parseTehranDate(input.endsTehran);
    if (startsAt >= endsAt)
      throw new BadRequestException('The end time must follow the start time.');
    const isSalesOffer = managementPurpose === 'SALES';
    if (!isSalesOffer && input.salesFestivalId != null)
      throw new BadRequestException('Only a sales offer can belong to a festival.');
    if (
      kind === 'FESTIVAL' &&
      activityVersion === 2 &&
      (input.budgetToman !== 0 || input.plannedChannelCostToman != null)
    )
      throw new BadRequestException('Festival budgets belong to the linked campaign activities.');
    const marketing = input.marketing;
    if (
      marketing &&
      (kind !== 'MARKETING' ||
        Boolean(managementPurpose) ||
        (current && !current.marketingDestinationPath))
    )
      throw new BadRequestException('Marketing settings require a dedicated marketing campaign.');
    if (!marketing && current?.marketingDestinationPath)
      throw new BadRequestException('Provide the campaign destination and marketing settings.');
    const goal = input.goal?.trim() ?? '';
    const message = input.message?.trim() ?? '';
    if (!marketing && ((!goal && kind !== 'FESTIVAL') || !message))
      throw new BadRequestException('Enter the campaign goal and message.');
    if (
      marketing &&
      (!input.allProducts ||
        input.productSlugs.length ||
        input.categorySlugs.length ||
        (input.audience && input.audience !== 'ALL_CUSTOMERS') ||
        input.bannerEnabled ||
        input.bannerPriority ||
        input.mediaId ||
        input.ctaPath ||
        input.ctaLabel ||
        (input.plannedChannelCostToman != null &&
          input.plannedChannelCostToman !== input.budgetToman))
    )
      throw new BadRequestException(
        'Advertising campaigns use a separate advertising budget and destination.',
      );
    if (
      isSalesOffer &&
      (input.bannerEnabled ||
        input.bannerPriority ||
        input.mediaId ||
        input.ctaPath ||
        input.ctaLabel ||
        input.plannedChannelCostToman != null ||
        (input.channel && input.channel !== 'sales'))
    )
      throw new BadRequestException(
        'Sales offers do not use campaign banners or channel settings.',
      );
    const channel = isSalesOffer
      ? 'sales'
      : kind === 'FESTIVAL'
        ? (current?.channel ?? 'festival')
        : normalizeAttributionToken(input.channel);
    if (!channel) throw new BadRequestException('Enter a valid campaign channel.');
    if (marketing && activityVersion === 2 && !validMarketingChannel(channel, current?.channel))
      throw new BadRequestException('Choose an existing marketing channel.');
    const plannedChannelCostToman = marketing
      ? input.budgetToman
      : input.plannedChannelCostToman === undefined || (current && current.kind !== kind)
        ? (current?.plannedChannelCostToman ?? null)
        : input.plannedChannelCostToman;
    if (plannedChannelCostToman !== null && plannedChannelCostToman > input.budgetToman)
      throw new BadRequestException('The planned channel cost exceeds the campaign budget.');

    const productSlugs = [...new Set(input.productSlugs)];
    const categorySlugs = [...new Set(input.categorySlugs)];
    const hasSelection = productSlugs.length + categorySlugs.length > 0;
    const isV2SalesOffer = isSalesOffer && activityVersion === 2;
    const salesScopeMode = input.salesScopeMode ?? current?.salesScopeMode ?? null;
    if (!isV2SalesOffer && input.salesScopeMode !== undefined) {
      throw new BadRequestException('Sales scope mode requires a version 2 sales offer.');
    }
    if (!isV2SalesOffer && input.productSlugs.length > legacyCampaignSelectionLimit) {
      throw new BadRequestException('Choose no more than 50 products for this campaign.');
    }
    const scopePending =
      isV2SalesOffer &&
      !salesScopeMode &&
      ((!current && input.salesScopeMode === null) ||
        (current &&
          !current.allProducts &&
          !current.productIds.length &&
          !current.categoryIds.length));
    if (
      (input.allProducts && hasSelection) ||
      (!input.allProducts && !hasSelection && !scopePending)
    ) {
      throw new BadRequestException(
        'Choose all products or select active products and categories.',
      );
    }
    if (salesScopeMode && productSlugs.length && categorySlugs.length) {
      throw new BadRequestException('Choose a product list or categories for the sales scope.');
    }

    const [products, categories] = await Promise.all([
      tx.product.findMany({
        where: { slug: { in: productSlugs }, status: 'ACTIVE', deletedAt: null },
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
      tx.category.findMany({
        where: { slug: { in: categorySlugs }, isActive: true, deletedAt: null },
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
    ]);
    if (products.length !== productSlugs.length || categories.length !== categorySlugs.length) {
      throw new BadRequestException(
        'Some products or categories in the campaign scope are unavailable.',
      );
    }
    if (input.mediaId) await this.checkMedia(tx, input.mediaId);
    if (Boolean(input.ctaPath) !== Boolean(input.ctaLabel)) {
      throw new BadRequestException('Supply both the banner link and its label.');
    }
    const destination = input.ctaPath && parseCampaignDestination(canonicalOrigin, input.ctaPath);
    const ctaPath = destination ? destination.href.slice(canonicalOrigin.length) : null;
    if (ctaPath && ctaPath.length > 1000)
      throw new BadRequestException('The encoded banner link is too long.');

    return {
      name: input.name,
      goal,
      channel,
      allProducts: input.allProducts,
      salesScopeMode,
      productIds: products.map(({ id }) => id),
      categoryIds: categories.map(({ id }) => id),
      startsAt,
      endsAt,
      budgetToman: input.budgetToman,
      plannedChannelCostToman,
      ...(isSalesOffer
        ? { salesFestivalId: await prepareSalesFestivalId(tx, input.salesFestivalId, current) }
        : {}),
      ...(marketing ? await prepareMarketingSettings(tx, marketing, activityVersion, current) : {}),
      audience: input.audience ?? current?.audience ?? 'ALL_CUSTOMERS',
      message,
      bannerEnabled: input.bannerEnabled,
      bannerPriority: input.bannerPriority,
      mediaId: input.mediaId ?? null,
      ctaPath,
      ctaLabel: input.ctaLabel ?? null,
    };
  }

  private async validatePublication(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    now: Date,
    publishing = false,
    reviewBlockers?: string[],
    reviewWarnings?: string[],
    festivalIssues?: FestivalPublicationIssueDto[],
  ) {
    if (isV2SalesOffer(campaign)) {
      const blocking = (message: string) => {
        if (!reviewBlockers) throw new BadRequestException(message);
        reviewBlockers.push(message);
      };
      const check = async (validate: () => Promise<unknown>) => {
        try {
          await validate();
        } catch (error) {
          if (
            !reviewBlockers ||
            !(error instanceof BadRequestException || error instanceof ConflictException)
          )
            throw error;
          reviewBlockers.push(error.message);
        }
      };
      if (campaign.endsAt <= now) blocking('The campaign end time has passed.');
      await check(() => assertFestivalActivityAvailable(tx, campaign, now, publishing));
      const rule = await tx.campaignPromotion.findUnique({ where: { campaignId: campaign.id } });
      const readiness = await v2PromotionReadiness(tx, campaign, rule);
      for (const reason of readiness.blockers) blocking(reason);
      const coverage = await festivalOfferCoverage(tx, campaign, rule);
      if (
        coverage &&
        (!coverage.shared || (rule?.kind === 'BUNDLE' && coverage.shared < coverage.total))
      )
        blocking(missingFestivalScope);
      else if (coverage && coverage.shared < coverage.total)
        reviewWarnings?.push(outsideFestivalScope);
      if (
        this.config?.get<boolean>('CAMPAIGN_V2_CHECKOUT_ENABLED') !== true ||
        this.config.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false
      )
        await check(async () => {
          throw new ConflictException(
            'Version 2 sales offers cannot be activated in this environment.',
          );
        });
      await check(async () => this.landings?.validateSalesPageForPublication(tx, campaign, rule));
      return;
    }
    await checkFestivalPublication(
      'basics',
      async () => {
        if (campaign.endsAt <= now)
          throw new BadRequestException('The campaign end time has passed.');
        if (campaign.kind === 'FESTIVAL') await assertFestivalWindowAvailable(tx, campaign, now);
      },
      festivalIssues,
    );
    await checkFestivalPublication(
      'marketing',
      () => assertFestivalActivityAvailable(tx, campaign, now, publishing),
      festivalIssues,
    );
    if (campaign.marketingDestinationPath) {
      await validateMarketingDestination(tx, campaign.marketingDestinationPath, now);
      return;
    }
    await checkFestivalPublication(
      'products',
      () => this.validateScope(tx, campaign),
      festivalIssues,
    );
    const mediaId = campaign.mediaId;
    if (mediaId)
      await checkFestivalPublication(
        'placements',
        () => this.checkMedia(tx, mediaId),
        festivalIssues,
      );
    if (this.landings)
      await this.landings.validateForPublication(tx, campaign, now, festivalIssues);
    else if (campaign.kind === 'FESTIVAL')
      await checkFestivalPublication(
        'landing',
        () => {
          throw new BadRequestException('A festival needs a landing before publication.');
        },
        festivalIssues,
      );
    await checkFestivalPublication(
      'promotion',
      async () => {
        const rule = await tx.campaignPromotion.findUnique({ where: { campaignId: campaign.id } });
        const budget = await campaignBudget(tx, campaign, rule);
        if (festivalIssues) {
          for (const message of budget.blockers)
            festivalIssues.push({ step: 'promotion', severity: 'BLOCKER', message });
        } else if (budget.blockers.length) throw new BadRequestException(budget.blockers[0]);
      },
      festivalIssues,
    );
    if (festivalIssues && campaign.activityVersion === 2) {
      const remainingStart = campaign.startsAt > now ? campaign.startsAt : now;
      const outsideWindow = await tx.campaign.findFirst({
        where: {
          archivedAt: null,
          status: { not: 'ENDED' },
          AND: [
            festivalActivities(campaign.id),
            {
              OR: [{ endsAt: { lte: remainingStart } }, { startsAt: { gte: campaign.endsAt } }],
            },
          ],
        },
        select: { managementPurpose: true },
        orderBy: { id: 'asc' },
      });
      if (outsideWindow)
        festivalIssues.push({
          step: outsideWindow.managementPurpose === 'SALES' ? 'promotion' : 'marketing',
          severity: 'WARNING',
          message: 'A linked activity has no remaining time within the festival window.',
        });
    }
  }

  private async validateScope(tx: Prisma.TransactionClient, campaign: Campaign) {
    const [products, categories] = await Promise.all([
      tx.product.count({
        where: { id: { in: campaign.productIds }, status: 'ACTIVE', deletedAt: null },
      }),
      tx.category.count({
        where: { id: { in: campaign.categoryIds }, isActive: true, deletedAt: null },
      }),
    ]);
    if (products !== campaign.productIds.length || categories !== campaign.categoryIds.length) {
      throw new BadRequestException(
        'Some products or categories in the campaign scope are unavailable.',
      );
    }
  }

  private async checkMedia(tx: Prisma.TransactionClient, id: string) {
    const media = await tx.media.findFirst({
      where: { id, deletedAt: null, mimeType: { startsWith: 'image/', not: 'image/gif' } },
      select: { id: true },
    });
    if (!media) throw new BadRequestException('Choose an available campaign image.');
  }

  private media(media: Media | null) {
    if (!media || media.deletedAt) return null;
    return {
      id: media.id,
      mimeType: media.mimeType,
      url: this.mediaUrls.resolve(media.storageKey),
      altText: media.altText,
    };
  }

  private async lockCampaign(tx: Prisma.TransactionClient, id: string) {
    const [locked] = await tx.$queryRaw<
      Array<{ id: string }>
    >`SELECT id FROM "campaigns" WHERE id = ${id}::uuid FOR UPDATE`;
    if (!locked) throw new NotFoundException('Campaign not found.');
    return tx.campaign.findUniqueOrThrow({ where: { id: locked.id } });
  }

  private assertRevision(campaign: Campaign, expectedRevision: number) {
    if (campaign.revision !== expectedRevision) {
      throw new ConflictException('The campaign changed. Reload it before submitting.');
    }
  }

  private async setStatus(
    tx: Prisma.TransactionClient,
    current: Campaign,
    status: Campaign['status'],
    action: string,
    actorUserId: string | null,
    requestId?: string,
    publicationError?: string,
    festivalTransition?: {
      festivalId: string;
      festivalRevision: number;
      previousStatus: Campaign['status'];
    },
  ) {
    const campaign = await tx.campaign.update({
      where: { id: current.id },
      data: { status, revision: { increment: 1 } },
    });
    const publication =
      status === 'ACTIVE' && campaign.kind === 'FESTIVAL'
        ? await this.landings?.recordPublication(tx, campaign)
        : undefined;
    await this.recordRevision(tx, campaign, action, actorUserId, {
      requestId,
      publicationError,
      publication,
      festivalTransition,
      details: { previousStatus: current.status },
    });
    return campaign;
  }

  private async recordRevision(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    action: string,
    actorUserId: string | null,
    {
      requestId,
      publicationError,
      publication,
      command,
      festivalTransition,
      details,
      assetIds = publication?.mediaIds ?? [],
    }: {
      requestId?: string;
      publicationError?: string;
      publication?: Awaited<ReturnType<CampaignLandingsService['recordPublication']>>;
      command?: { reason: string; fingerprint: string };
      festivalTransition?: {
        festivalId: string;
        festivalRevision: number;
        previousStatus: Campaign['status'];
      };
      details?: Prisma.InputJsonObject;
      assetIds?: string[];
    } = {},
  ) {
    const {
      managementPurpose,
      activityVersion,
      salesScopeMode,
      salesFestivalId,
      marketingDestinationPath,
      relatedFestivalId,
      relatedSalesCampaignId,
      ...campaignSnapshot
    } = campaign;
    await tx.campaignRevision.create({
      data: {
        campaignId: campaign.id,
        version: campaign.revision,
        action,
        actorUserId,
        requestId,
        snapshot: {
          ...campaignSnapshot,
          ...(managementPurpose ? { managementPurpose } : {}),
          ...(activityVersion === 2 ? { activityVersion } : {}),
          ...(salesScopeMode ? { salesScopeMode } : {}),
          ...(managementPurpose === 'SALES' ? { salesFestivalId } : {}),
          ...(marketingDestinationPath
            ? { marketingDestinationPath, relatedFestivalId, relatedSalesCampaignId }
            : {}),
          archivedAt: campaign.archivedAt?.toISOString() ?? null,
          startsAt: campaign.startsAt.toISOString(),
          endsAt: campaign.endsAt.toISOString(),
          createdAt: campaign.createdAt.toISOString(),
          updatedAt: campaign.updatedAt.toISOString(),
          ...(publicationError ? { publicationError } : {}),
          ...(publication ? { publishedLanding: publication.publishedLanding } : {}),
          ...(command ? { reason: command.reason, commandFingerprint: command.fingerprint } : {}),
          ...festivalTransition,
          ...details,
        },
        ...(assetIds.length
          ? {
              festivalAssets: {
                createMany: { data: assetIds.map((mediaId) => ({ mediaId })) },
              },
            }
          : {}),
      },
    });
  }
}
