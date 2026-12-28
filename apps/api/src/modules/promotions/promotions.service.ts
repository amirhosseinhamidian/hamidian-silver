import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma, type Campaign, type CampaignPromotion } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  lockQuotaCampaigns,
  planQuotaAllocations,
  quotaStockByTarget,
  quotaTargetKey,
  type QuotaReader,
} from '../campaigns/campaign-quota';
import type { PublicCampaignQuotaDto } from '../campaigns/dto/campaign-quota.dto';
import { readBasketOffers } from '../campaigns/campaign-offer-pricing';
import { linkedFestivalMemberships, readFestivalMemberIds } from '../campaigns/festival-membership';
import { sellableFestivalOwner } from '../campaigns/festival-activities';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { calculateV2Promotion } from './promotion-engine-v2';
import { catalogCampaignConditions } from './promotion-presentation';
import {
  calculatePromotion,
  isPromotionTarget,
  matchesPromotionAudience,
  percentageDiscountWeights,
  readPercentageOverrides,
  type PromotionLine,
} from './promotion-engine';
import {
  committedCampaignIncentives,
  committedDiscount,
  countedPromotionOrders,
  discountBudget,
  offerCommitmentUsage,
  promotionUsage,
} from './promotion-budget';
import type {
  AdminPromotionDto,
  CatalogCampaignOfferDto,
  CampaignBatchPriceQueryDto,
  CampaignBatchPriceResultDto,
  CampaignProductPricePreviewDto,
  PromotionPercentageOverrideDto,
  PublicPromotionsDto,
  SavePromotionDto,
} from './dto/promotion.dto';
import {
  productPricePreviewSelect,
  projectProductPricePreview,
  proposeGroupPrices,
  variantLabel,
} from './promotion-price-preview';
import {
  chooseOfferCombination,
  maxOfferCandidates,
  offerCombinationLimitMessage,
  type BasketOfferLine,
} from './promotion-combinations';
import {
  hasV2SalesScope,
  matchesSalesScope,
  prepareV2PricingPolicy,
  v2PromotionReadiness,
} from './promotion-v2-scope';
import {
  isV2PromotionTarget,
  promotionPolicyDto,
  readV2PricingPolicy,
  v2RemainingBudget,
} from './promotion-v2-policy';
import { campaignBasePriceSelect, effectiveCampaignPrice } from '../pricing/campaign-base-price';

export function normalizeCoupon(value: string | undefined | null) {
  const coupon = value?.trim().toUpperCase() || null;
  if (coupon && !/^[A-Z0-9][A-Z0-9-]{1,31}$/.test(coupon)) {
    throw new BadRequestException('Enter a valid coupon code.');
  }
  return coupon;
}

@Injectable()
export class PromotionsService {
  constructor(
    private readonly db: PrismaService,
    @Optional() private readonly config?: ConfigService,
  ) {}

  async lockCampaign(tx: Prisma.TransactionClient, campaignId: string) {
    const [campaign] = await lockQuotaCampaigns(tx, [campaignId]);
    if (!campaign) throw new NotFoundException('Campaign not found.');
  }

  async adminRule(campaignId: string): Promise<AdminPromotionDto> {
    const rule = await this.db.campaignPromotion.findUnique({ where: { campaignId } });
    if (!rule) return { rule: null };
    const percentageOverrides = readPercentageOverrides(rule.percentageOverrides);
    const policy = readV2PricingPolicy(rule.v2PricingPolicy);
    const bundleProducts = await this.db.product.findMany({
      where: { id: { in: rule.bundleProductIds } },
      select: { slug: true },
      orderBy: { slug: 'asc' },
    });
    const targets = percentageOverrides.length
      ? await this.db.product.findMany({
          where: { id: { in: percentageOverrides.map(({ productId }) => productId) } },
          select: {
            id: true,
            name: true,
            variants: {
              where: {
                id: { in: percentageOverrides.flatMap(({ variantId }) => variantId ?? []) },
              },
              select: { id: true, name: true, sku: true },
            },
          },
        })
      : [];
    const productsById = new Map(targets.map((product) => [product.id, product]));
    return {
      rateTargets: percentageOverrides.map(({ productId, variantId }) => {
        const product = productsById.get(productId);
        const variant = product?.variants.find(({ id }) => id === variantId);
        return {
          productId,
          productName: product?.name ?? productId,
          variantId: variantId ?? null,
          variantLabel: variant ? variantLabel(variant) : (variantId ?? null),
        };
      }),
      rule: {
        kind: rule.kind,
        value: rule.value,
        percentageOverrides,
        minSubtotalToman: rule.minSubtotalToman,
        maxDiscountToman: rule.maxDiscountToman,
        maxDiscountBps: rule.maxDiscountBps,
        priority: rule.priority,
        bundleProductSlugs: bundleProducts.map(({ slug }) => slug),
        couponCode: rule.couponCode,
        maxUses: rule.maxUses,
        expectedVersion: rule.version,
        ...(policy ? { v2Policy: promotionPolicyDto(policy) } : {}),
      },
    };
  }

  async save(
    campaignId: string,
    input: SavePromotionDto,
    actorUserId: string,
  ): Promise<AdminPromotionDto> {
    try {
      return await this.db.$transaction(async (tx) => {
        await this.lockCampaign(tx, campaignId);
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
          include: {
            promotion: {
              select: { version: true, percentageOverrides: true, v2PricingPolicy: true },
            },
          },
        });
        const { data, previousPolicy, v2Policy, percentageOverrides } = await this.preparePromotion(
          tx,
          campaign,
          input,
        );
        const updated = await tx.campaignPromotion.upsert({
          where: { campaignId },
          create: { ...data, actorUserId, campaignId },
          update: { ...data, actorUserId, version: { increment: 1 } },
        });
        const { revision } = await tx.campaign.update({
          where: { id: campaignId },
          data: { revision: { increment: 1 } },
          select: { revision: true },
        });
        await tx.campaignRevision.create({
          data: {
            campaignId,
            version: revision,
            action: 'PROMOTION_EDIT',
            actorUserId,
            snapshot: {
              kind: updated.kind,
              value: updated.value,
              percentageOverrides: data.percentageOverrides,
              minSubtotalToman: updated.minSubtotalToman,
              maxDiscountToman: updated.maxDiscountToman,
              maxDiscountBps: updated.maxDiscountBps,
              priority: updated.priority,
              bundleProductIds: updated.bundleProductIds,
              hasCoupon: updated.couponCode !== null,
              maxUses: updated.maxUses,
              ...(v2Policy
                ? { previousV2PricingPolicy: previousPolicy, v2PricingPolicy: v2Policy }
                : {}),
              promotionVersion: updated.version,
            },
          },
        });
        return attachHumanAuditEvent(
          {
            rule: {
              ...input,
              value: updated.value,
              percentageOverrides,
              couponCode: data.couponCode,
              maxUses: data.maxUses,
              expectedVersion: updated.version,
              ...(v2Policy ? { v2Policy: promotionPolicyDto(v2Policy) } : {}),
            },
          },
          {
            title: 'قانون تخفیف کمپین ذخیره شد.',
            entityName: campaign.name,
            operationType: campaign.promotion ? 'PRICE_CHANGE' : 'CREATE',
            changes: [
              {
                field: 'version',
                label: 'نسخهٔ قانون',
                before: campaign.promotion?.version ?? null,
                after: updated.version,
              },
            ],
          },
        );
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new ConflictException('This coupon is already in use.');
      }
      throw error;
    }
  }

  private async preparePromotion(
    tx: Prisma.TransactionClient,
    campaign: Campaign & {
      promotion: Pick<
        CampaignPromotion,
        'version' | 'percentageOverrides' | 'v2PricingPolicy'
      > | null;
    },
    input: SavePromotionDto,
  ) {
    const couponCode = normalizeCoupon(input.couponCode);
    const maxUses = input.maxUses ?? null;
    if (
      input.kind === 'FREE_SHIPPING'
        ? input.value !== 0
        : input.kind !== 'FIXED_PRICE' && input.value <= 0
    ) {
      throw new BadRequestException('Enter a valid value for the promotion type.');
    }
    if (
      (input.kind === 'PERCENT' && input.value > 5_000) ||
      (input.kind === 'THRESHOLD' && input.minSubtotalToman <= 0)
    ) {
      throw new BadRequestException(
        'The percentage or purchase threshold is outside the allowed range.',
      );
    }
    if (
      input.kind === 'BUNDLE'
        ? input.bundleProductSlugs.length < 2
        : input.bundleProductSlugs.length > 0
    ) {
      throw new BadRequestException('A bundle needs at least two distinct products.');
    }
    if (campaign.status !== 'DRAFT')
      throw new ConflictException('Only draft promotions can be edited.');
    if (campaign.marketingDestinationPath)
      throw new BadRequestException(
        'Advertising campaigns use a separate advertising budget and destination.',
      );
    if (campaign.kind === 'FESTIVAL' && campaign.activityVersion === 2)
      throw new BadRequestException('Configure the promotion on a linked sales offer.');
    const v2 = campaign.activityVersion === 2 && campaign.managementPurpose === 'SALES';
    if (input.kind === 'FIXED_PRICE' && !v2)
      throw new BadRequestException('A fixed offer price requires a version 2 sales offer.');
    if (!v2 && input.v2Policy)
      throw new BadRequestException('A version 2 pricing policy requires a version 2 sales offer.');
    if (!v2 && couponCode && maxUses === null)
      throw new BadRequestException('A coupon needs a redemption limit.');
    const previousPolicy = readV2PricingPolicy(campaign.promotion?.v2PricingPolicy);
    if (v2 && !hasV2SalesScope(campaign))
      throw new BadRequestException('Configure an explicit scope for the version 2 sales offer.');
    if (v2 && !input.v2Policy && !previousPolicy)
      throw new BadRequestException('Choose a fixed or dynamic product scope.');
    if ((campaign.promotion?.version ?? 0) !== input.expectedVersion) {
      throw new ConflictException('The promotion changed. Reload the campaign.');
    }
    if (!v2 && discountBudget(campaign) <= 0)
      throw new BadRequestException('Set a campaign budget before configuring a promotion.');
    const v2Policy = input.v2Policy
      ? await prepareV2PricingPolicy(tx, campaign, input.v2Policy, input.kind, previousPolicy)
      : previousPolicy && input.kind !== 'FIXED_PRICE'
        ? { ...previousPolicy, specialPrices: [] }
        : previousPolicy;
    if (v2Policy && !matchesSalesScope(campaign, v2Policy))
      throw new BadRequestException('Save the promotion again to apply the updated sales scope.');
    if (
      v2Policy?.limitBudget &&
      committedDiscount(await offerCommitmentUsage(tx, campaign.id)) > discountBudget(campaign)
    )
      throw new BadRequestException('The discount budget is below existing commitments.');

    const allowsOverrides = campaign.kind === 'FESTIVAL' && input.kind === 'PERCENT';
    if (!allowsOverrides && input.percentageOverrides?.length)
      throw new BadRequestException('Individual rates require a percentage festival promotion.');

    const percentageOverrides = allowsOverrides
      ? input.percentageOverrides === undefined
        ? readPercentageOverrides(campaign.promotion?.percentageOverrides)
        : await this.validatePercentageOverrides(tx, campaign, input.percentageOverrides)
      : [];
    const products = await tx.product.findMany({
      where: { slug: { in: input.bundleProductSlugs }, status: 'ACTIVE', deletedAt: null },
      select: {
        id: true,
        categories: {
          where: { category: { isActive: true, deletedAt: null } },
          select: { categoryId: true },
        },
      },
      orderBy: { id: 'asc' },
    });
    if (
      products.length !== input.bundleProductSlugs.length ||
      products.some((product) => {
        const target = {
          productId: product.id,
          categoryIds: product.categories.map(({ categoryId }) => categoryId),
        };
        return !(v2Policy
          ? isV2PromotionTarget(campaign, v2Policy, target)
          : isPromotionTarget(campaign, target));
      })
    ) {
      throw new BadRequestException('Choose active bundle products in the campaign scope.');
    }
    const data = {
      kind: input.kind,
      value: input.kind === 'FIXED_PRICE' ? 0 : input.value,
      percentageOverrides: percentageOverrides.map(({ productId, variantId, rateBps }) => ({
        productId,
        variantId: variantId ?? null,
        rateBps,
      })),
      minSubtotalToman: input.minSubtotalToman,
      maxDiscountToman: input.maxDiscountToman,
      maxDiscountBps: input.maxDiscountBps,
      priority: input.priority,
      bundleProductIds: products.map(({ id }) => id),
      couponCode,
      maxUses,
      ...(v2Policy ? { v2PricingPolicy: v2Policy } : {}),
    };
    return { data, previousPolicy, v2Policy, percentageOverrides };
  }

  private async validatePercentageOverrides(
    tx: Prisma.TransactionClient,
    campaign: Parameters<typeof isPromotionTarget>[0],
    overrides: PromotionPercentageOverrideDto[],
  ) {
    if (overrides.length > 500) throw new BadRequestException('Set at most 500 individual rates.');
    const targets = new Map<string, PromotionPercentageOverrideDto>();
    for (const { productId, variantId, rateBps } of overrides) {
      if (!Number.isInteger(rateBps) || rateBps < 100 || rateBps > 5_000)
        throw new BadRequestException('Individual rates must be between 1 and 50 percent.');
      const product = productId.toLowerCase();
      const variant = variantId?.toLowerCase() ?? null;
      const key = variant ? `${product}/${variant}` : product;
      if (targets.has(key))
        throw new BadRequestException('Set only one individual rate for each product or variant.');
      targets.set(key, { productId: product, variantId: variant, rateBps });
    }
    if (!targets.size) return [];

    const sorted = [...targets.entries()]
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([, target]) => target);
    const products = await tx.product.findMany({
      where: {
        id: { in: sorted.map(({ productId }) => productId) },
        status: 'ACTIVE',
        deletedAt: null,
      },
      select: {
        id: true,
        categories: {
          where: { category: { isActive: true, deletedAt: null } },
          select: { categoryId: true },
        },
        variants: {
          where: {
            id: { in: sorted.flatMap(({ variantId }) => variantId ?? []) },
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        },
      },
    });
    const eligible = new Map(
      products
        .filter((product) =>
          isPromotionTarget(campaign, {
            productId: product.id,
            categoryIds: product.categories.map(({ categoryId }) => categoryId),
          }),
        )
        .map(({ id, variants }) => [id, new Set(variants.map((variant) => variant.id))]),
    );
    for (const { productId, variantId } of sorted) {
      const variants = eligible.get(productId);
      if (!variants || (variantId && !variants.has(variantId)))
        throw new BadRequestException('Choose active rate targets in the festival scope.');
    }
    return sorted;
  }

  async publicPromotions(now = new Date()): Promise<PublicPromotionsDto> {
    const available = await this.catalogPromotions(this.db, now);
    const checkoutV2 =
      available.length === 0 && this.checkoutV2Enabled()
        ? await this.db.campaign.findFirst({ where: this.activeSalesV2(now), select: { id: true } })
        : null;
    return {
      available: available.length > 0 || checkoutV2 !== null,
      items: available
        .filter(
          ({ couponCode, campaign }) =>
            couponCode === null && campaign.audience === 'ALL_CUSTOMERS',
        )
        .map(({ kind, campaign, bundleProductIds }) => ({
          name: campaign.name,
          kind,
          allProducts: kind !== 'BUNDLE' && campaign.allProducts,
          productIds: kind === 'BUNDLE' ? bundleProductIds : campaign.productIds,
          categoryIds: kind === 'BUNDLE' ? [] : campaign.categoryIds,
          endsAt: campaign.endsAt.toISOString(),
        })),
    };
  }

  async catalogPromotions(
    reader: Pick<Prisma.TransactionClient, 'campaignPromotion' | 'orderPriceQuote'>,
    now = new Date(),
    previewCampaignId?: string,
    independentOnly = false,
  ) {
    if (!previewCampaignId && this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false)
      return [];
    const candidates = await reader.campaignPromotion.findMany({
      where: {
        campaign: previewCampaignId
          ? { id: previewCampaignId, activityVersion: null }
          : {
              ...this.activeCampaign(now),
              ...(independentOnly ? { kind: 'LEGACY', salesFestivalId: null } : {}),
            },
      },
      orderBy: [{ priority: 'desc' }, { campaignId: 'asc' }],
      select: {
        couponCode: true,
        kind: true,
        value: true,
        percentageOverrides: true,
        minSubtotalToman: true,
        maxDiscountToman: true,
        maxDiscountBps: true,
        campaignId: true,
        maxUses: true,
        bundleProductIds: true,
        campaign: {
          select: {
            name: true,
            allProducts: true,
            productIds: true,
            categoryIds: true,
            budgetToman: true,
            plannedChannelCostToman: true,
            audience: true,
            endsAt: true,
          },
        },
      },
    });
    const usage = candidates.length
      ? await reader.orderPriceQuote.groupBy({
          by: ['campaignId'],
          where: {
            campaignId: { in: candidates.map(({ campaignId }) => campaignId) },
            order: countedPromotionOrders,
          },
          _sum: {
            merchandiseDiscountToman: true,
            shippingDiscountToman: true,
            referralRewardToman: true,
          },
          _count: { _all: true },
        })
      : [];
    const usedByCampaign = new Map(usage.map((row) => [row.campaignId, row]));
    return candidates.flatMap((rule) => {
      const used = usedByCampaign.get(rule.campaignId);
      const committed = used ? committedCampaignIncentives(used) : 0;
      const remainingToman = discountBudget(rule.campaign) - committed;
      if (
        remainingToman <= 0 ||
        (rule.maxUses !== null && (used?._count._all ?? 0) >= rule.maxUses)
      )
        return [];
      return [{ ...rule, remainingToman }];
    });
  }

  async productPricePreview(
    campaignId: string,
    slug: string,
  ): Promise<CampaignProductPricePreviewDto> {
    const {
      items: [item],
    } = await this.readPricePreview(campaignId, { productSlugs: [slug] }, false);
    return { productId: item.productId, name: item.name, prices: item.prices };
  }

  batchPricePreview(campaignId: string, input: CampaignBatchPriceQueryDto) {
    return this.readPricePreview(campaignId, input, true);
  }

  private readPricePreview(
    campaignId: string,
    { productSlugs, draft, adjustment }: CampaignBatchPriceQueryDto,
    batch: boolean,
  ): Promise<CampaignBatchPriceResultDto> {
    return this.db.$transaction(
      async (tx) => {
        const [campaign, products] = await Promise.all([
          tx.campaign.findUnique({ where: { id: campaignId }, include: { promotion: true } }),
          tx.product.findMany({
            where: { slug: { in: productSlugs }, deletedAt: null },
            select: productPricePreviewSelect,
          }),
        ]);
        if (!campaign || products.length !== productSlugs.length)
          throw new NotFoundException('Campaign or product not found.');
        const v2 = campaign.activityVersion === 2;
        if (batch && (!v2 || campaign.managementPurpose !== 'SALES'))
          throw new BadRequestException('Choose a version 2 sales offer.');
        if (adjustment && draft?.kind !== 'FIXED_PRICE')
          throw new BadRequestException(
            'A group price adjustment requires a fixed offer price draft.',
          );

        const prepared = draft ? await this.preparePromotion(tx, campaign, draft) : null;
        const rule = prepared ? { ...prepared.data, campaignId } : campaign.promotion;
        let policy = prepared
          ? prepared.v2Policy
          : readV2PricingPolicy(campaign.promotion?.v2PricingPolicy);
        const usage = rule
          ? await (v2 ? offerCommitmentUsage : promotionUsage)(tx, campaignId)
          : null;
        const remaining =
          discountBudget(campaign) -
          (usage ? (v2 ? committedDiscount(usage) : committedCampaignIncentives(usage)) : 0);
        const bySlug = new Map(products.map((product) => [product.slug, product]));
        const ordered = productSlugs.map((slug) => bySlug.get(slug)!);
        const membership =
          v2 && campaign.salesFestivalId
            ? (await linkedFestivalMemberships(tx, [campaign.salesFestivalId])).get(
                campaign.salesFestivalId,
              )
            : undefined;
        const included = membership
          ? await readFestivalMemberIds(
              tx,
              membership,
              ordered.map(({ id }) => id),
            )
          : undefined;
        if (adjustment && policy) {
          if (included && ordered.some(({ id }) => !included.has(id)))
            throw new BadRequestException(
              'Choose products eligible for both the sales offer and its festival.',
            );
          policy = {
            ...policy,
            specialPrices: proposeGroupPrices(campaign, ordered, policy, adjustment),
          };
        }
        const remainingToman = v2 ? v2RemainingBudget(remaining, policy) : remaining;
        const candidates =
          rule &&
          (!v2 || policy) &&
          (rule.maxUses === null || (usage?._count._all ?? 0) < rule.maxUses)
            ? [{ ...rule, campaign, remainingToman }]
            : [];
        return {
          items: ordered.map((product) =>
            projectProductPricePreview(
              product,
              campaign,
              rule?.kind,
              v2,
              policy,
              candidates,
              included?.has(product.id) ?? true,
            ),
          ),
          ...(adjustment && policy ? { specialPrices: policy.specialPrices } : {}),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async v2Readiness(campaignId: string) {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({
          where: { id: campaignId },
          include: { promotion: true },
        });
        if (!campaign) throw new NotFoundException('Campaign not found.');
        if (campaign.activityVersion !== 2 || campaign.managementPurpose !== 'SALES')
          throw new BadRequestException('Choose a version 2 sales offer.');
        return v2PromotionReadiness(tx, campaign, campaign.promotion);
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 15_000 },
    );
  }

  private activeSalesV2(now: Date): Prisma.CampaignWhereInput {
    return {
      activityVersion: 2,
      managementPurpose: 'SALES',
      status: 'ACTIVE',
      archivedAt: null,
      startsAt: { lte: now },
      endsAt: { gt: now },
      ...sellableFestivalOwner(now),
      promotion: { isNot: null },
    };
  }

  private checkoutV2Enabled() {
    return (
      this.config?.get<boolean>('CAMPAIGN_V2_CHECKOUT_ENABLED') === true &&
      this.config.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') !== false
    );
  }

  private checkoutSalesV2(now: Date, coupon: string | null): Prisma.CampaignWhereInput {
    return {
      ...this.activeSalesV2(now),
      promotion: {
        is: { OR: [{ couponCode: null }, ...(coupon ? [{ couponCode: coupon }] : [])] },
      },
    };
  }

  async catalogOfferPrices(
    tx: QuotaReader &
      Pick<
        Prisma.TransactionClient,
        'campaign' | 'campaignOfferCommitment' | 'campaignLanding' | '$queryRaw'
      >,
    productIds: readonly string[],
    independentOffersAt?: Date,
    festivalPreview?: { id: string; at: Date },
  ) {
    const products = new Map<string, CatalogCampaignOfferDto>();
    const variants = new Map<string, CatalogCampaignOfferDto>();
    const variantCardOffers = new Map<string, CatalogCampaignOfferDto>();
    const productQuotas = new Map<string, PublicCampaignQuotaDto>();
    const variantQuotas = new Map<string, PublicCampaignQuotaDto>();
    const conditionalVariants = new Map<string, CatalogCampaignOfferDto[]>();
    const result = {
      products,
      variants,
      variantCardOffers,
      productQuotas,
      variantQuotas,
      conditionalVariants,
    };
    if (!productIds.length || !this.checkoutV2Enabled()) return result;
    const now = festivalPreview?.at ?? independentOffersAt ?? new Date();
    const scope = festivalPreview
      ? { salesFestivalId: festivalPreview.id }
      : independentOffersAt
        ? { salesFestivalId: null }
        : {};
    const active = { ...this.activeSalesV2(now), ...scope };
    const offerQuery = {
      orderBy: [{ promotion: { priority: 'desc' } }, { id: 'asc' }],
      include: {
        promotion: true,
        salesFestival: { select: { endsAt: true } },
        landing: {
          select: {
            placements: {
              where: {
                slot: 'COUNTDOWN',
                AND: [
                  { OR: [{ startsAt: null }, { startsAt: { lte: now } }] },
                  { OR: [{ endsAt: null }, { endsAt: { gt: now } }] },
                ],
              },
              select: { endsAt: true },
            },
          },
        },
      },
    } satisfies Prisma.CampaignFindManyArgs;
    const [automatic, coupons] = await Promise.all([
      tx.campaign.findMany({
        ...offerQuery,
        where: { ...this.checkoutSalesV2(now, null), ...scope },
        take: maxOfferCandidates + 1,
      }),
      tx.campaign.findMany({
        ...offerQuery,
        where: { ...active, promotion: { is: { couponCode: { not: null } } } },
        take: maxOfferCandidates,
      }),
    ]);
    if (automatic.length > maxOfferCandidates) return result;
    const publicOffers = [...automatic, ...coupons];
    if (!publicOffers.length) return result;

    const [listed, stock] = await Promise.all([
      tx.product.findMany({
        where: { id: { in: [...productIds] }, status: 'ACTIVE', deletedAt: null },
        select: {
          ...campaignBasePriceSelect,
          categories: {
            where: { category: { isActive: true, deletedAt: null } },
            select: { categoryId: true },
          },
        },
      }),
      quotaStockByTarget(tx, [...productIds]),
    ]);
    const lines = listed.flatMap((product) =>
      product.variants.flatMap((variant) => {
        const target = { productId: product.id, variantId: variant.id };
        const price = effectiveCampaignPrice(product, variant, product.variants.length);
        if (!price.ordinaryToman || !stock.get(quotaTargetKey(target))) return [];
        return [
          {
            ...target,
            lineId: variant.id,
            quantity: 1,
            categoryIds: product.categories.map(({ categoryId }) => categoryId),
            activeVariantCount: product.variants.length,
            unitSalePriceToman: price.ordinaryToman,
            campaignBasePriceToman: price.baseToman,
          } satisfies BasketOfferLine,
        ];
      }),
    );
    const { candidates } = await readBasketOffers(tx, publicOffers, lines, { catalog: true });
    const details = new Map(publicOffers.map((offer) => [offer.id, offer]));
    for (const line of lines) {
      let chosen: CatalogCampaignOfferDto | undefined;
      let chosenQuota: PublicCampaignQuotaDto | undefined;
      let exhausted: PublicCampaignQuotaDto | undefined;
      for (const rule of candidates) {
        const eligible = rule.eligible.get(line.lineId);
        if (!eligible) continue;
        const activity = details.get(rule.campaignId)!;
        const end = Math.min(
          +activity.endsAt,
          activity.salesFestival ? +activity.salesFestival.endsAt : Infinity,
        );
        if (end <= +now) continue;
        const info = {
          campaignId: activity.id,
          name: activity.name,
          endsAt: new Date(end).toISOString(),
        };
        const quota = eligible.presentation ? { ...info, ...eligible.presentation } : undefined;
        if (!eligible.quantity || eligible.limits.some(({ limit }) => limit < 1)) {
          if (quota?.exhausted) exhausted ??= quota;
          continue;
        }
        if (rule.remainingToman <= 0) continue;
        const conditions = catalogCampaignConditions(activity, rule, rule.policy);
        if (conditions.length) {
          const conditional = conditionalVariants.get(line.variantId) ?? [];
          conditional.push({
            ...info,
            conditions,
            minimumToman: rule.minSubtotalToman || null,
            price: null,
          });
          conditionalVariants.set(line.variantId, conditional);
        }
        const amounts = conditions.length
          ? null
          : calculateV2Promotion(rule, [line], 0, rule.remainingToman, rule.policy);
        const discountToman = amounts?.merchandiseDiscountToman ?? 0;
        if (conditions.length ? chosen : discountToman <= (chosen?.price?.discountToman ?? 0))
          continue;
        const regularToman = line.unitSalePriceToman;
        const placement = activity.landing?.placements[0];
        const deadline = Math.min(end, placement?.endsAt ? +placement.endsAt : Infinity);
        chosen = {
          ...info,
          ...(placement ? { countdownEndsAt: new Date(deadline).toISOString() } : {}),
          conditions,
          minimumToman: rule.minSubtotalToman || null,
          price: conditions.length
            ? null
            : {
                regularToman,
                discountToman,
                discountPercent: Math.round((discountToman * 10_000) / regularToman) / 100,
                finalToman: regularToman - discountToman,
              },
        };
        chosenQuota = quota;
      }
      if (chosen) variants.set(line.variantId, chosen);
      if (line.activeVariantCount > 1 && chosen?.price) {
        const currentPrice = variantCardOffers.get(line.productId)?.price;
        if (!currentPrice || chosen.price.finalToman < currentPrice.finalToman) {
          variantCardOffers.set(line.productId, chosen);
        }
      }
      const quota = chosen ? chosenQuota : exhausted;
      if (quota) variantQuotas.set(line.variantId, quota);
    }
    for (const product of listed) {
      if (product.variants.length !== 1) continue;
      const variantId = product.variants[0].id;
      const offer = variants.get(variantId);
      const quota = variantQuotas.get(variantId);
      if (offer) products.set(product.id, offer);
      if (quota) productQuotas.set(product.id, quota);
    }
    return result;
  }

  async lockCheckoutOfferCampaigns(
    tx: Prisma.TransactionClient,
    legacyCampaignId: string | null,
    coupon: string | null,
  ) {
    const active = await tx.campaign.findMany({
      where: this.checkoutSalesV2(new Date(), coupon),
      orderBy: { id: 'asc' },
      take: maxOfferCandidates + 1,
      select: { id: true },
    });
    if (active.length > maxOfferCandidates)
      throw new UnprocessableEntityException(offerCombinationLimitMessage);
    return lockQuotaCampaigns(tx, [
      ...active.map(({ id }) => id),
      ...(legacyCampaignId ? [legacyCampaignId] : []),
    ]);
  }

  async checkoutOfferPlan(
    tx: Prisma.TransactionClient,
    lines: readonly BasketOfferLine[],
    shippingToman: number,
    now: Date,
    coupon: string | null,
    userId?: string,
  ) {
    if (!this.checkoutV2Enabled()) return null;
    const offers = await tx.campaign.findMany({
      where: this.checkoutSalesV2(now, coupon),
      include: { promotion: true },
      orderBy: { id: 'asc' },
      take: maxOfferCandidates + 1,
    });
    if (!offers.length) return null;
    if (offers.length > maxOfferCandidates)
      throw new UnprocessableEntityException(offerCombinationLimitMessage);
    const hasPaidOrder =
      Boolean(userId) &&
      offers.some(({ audience }) => audience !== 'ALL_CUSTOMERS') &&
      Boolean(
        await tx.order.findFirst({
          where: { userId, paidAt: { not: null } },
          select: { id: true },
        }),
      );
    const { candidates } = await readBasketOffers(
      tx,
      userId ? offers : offers.filter(({ audience }) => audience === 'ALL_CUSTOMERS'),
      lines,
      {
        coupon,
        hasPaidOrder,
        customerId: userId,
      },
    );
    return chooseOfferCombination(candidates, lines, shippingToman, coupon);
  }

  async apply(
    tx: Prisma.TransactionClient,
    lines: readonly PromotionLine[],
    shippingToman: number,
    now: Date,
    coupon: string | null,
    userId?: string,
  ) {
    if (this.config?.get<boolean>('CAMPAIGN_PROMOTIONS_ENABLED') === false) return null;
    const candidates = await tx.campaignPromotion.findMany({
      where: { campaign: this.activeCampaign(now), couponCode: coupon },
      include: { campaign: true },
      orderBy: [{ priority: 'desc' }, { campaignId: 'asc' }],
    });
    let hasPaidOrder: boolean | undefined;
    for (const rule of candidates) {
      const eligible = lines.filter((line) => isPromotionTarget(rule.campaign, line));
      if (eligible.length === 0) continue;
      if (rule.campaign.audience !== 'ALL_CUSTOMERS' && userId && hasPaidOrder === undefined) {
        hasPaidOrder = Boolean(
          await tx.order.findFirst({
            where: { userId, paidAt: { not: null } },
            select: { id: true },
          }),
        );
      }
      if (!matchesPromotionAudience(rule.campaign.audience, hasPaidOrder)) continue;
      const usage = await promotionUsage(tx, rule.campaignId);
      if (rule.maxUses !== null && usage._count._all >= rule.maxUses) continue;
      if (
        (coupon || rule.campaign.audience === 'FIRST_PURCHASE') &&
        userId &&
        (await tx.orderPriceQuote.count({
          where: { campaignId: rule.campaignId, order: { ...countedPromotionOrders, userId } },
        }))
      )
        continue;

      const remaining = discountBudget(rule.campaign) - committedCampaignIncentives(usage);
      const amounts = calculatePromotion(rule, eligible, shippingToman, remaining);
      if (amounts) {
        const quotaAllocations = await planQuotaAllocations(
          tx,
          rule.campaignId,
          rule.kind === 'BUNDLE'
            ? eligible.filter(({ productId }) => rule.bundleProductIds.includes(productId))
            : eligible,
        );
        if (!quotaAllocations) continue;
        const overrides =
          rule.kind === 'PERCENT' ? readPercentageOverrides(rule.percentageOverrides) : [];
        const eligibleLines = new Set(eligible);
        return {
          ...amounts,
          ...(overrides.length
            ? {
                merchandiseDiscountWeights: percentageDiscountWeights(
                  rule.value,
                  overrides,
                  lines,
                ).map((weight, index) => (eligibleLines.has(lines[index]) ? weight : 0)),
              }
            : {}),
          ...(quotaAllocations.length ? { quotaAllocations } : {}),
          campaignId: rule.campaignId,
          campaignName: rule.campaign.name,
          rule: {
            version: rule.version,
            campaignRevision: rule.campaign.revision,
            kind: rule.kind,
            value: rule.value,
            ...(overrides.length ? { percentageOverrides: overrides } : {}),
            minSubtotalToman: rule.minSubtotalToman,
            maxDiscountToman: rule.maxDiscountToman,
            maxDiscountBps: rule.maxDiscountBps,
            priority: rule.priority,
            bundleProductIds: rule.bundleProductIds,
            budgetToman: rule.campaign.budgetToman,
            ...(rule.campaign.plannedChannelCostToman === null
              ? {}
              : { plannedChannelCostToman: rule.campaign.plannedChannelCostToman }),
            ...(rule.campaign.audience === 'ALL_CUSTOMERS'
              ? {}
              : { audience: rule.campaign.audience }),
            maxUses: rule.maxUses,
            coupon: rule.couponCode !== null,
            eligibleProductIds: [...new Set(eligible.map(({ productId }) => productId))].sort(),
          },
        };
      }
    }
    return null;
  }

  private activeCampaign(now: Date): Prisma.CampaignWhereInput {
    return {
      activityVersion: null,
      status: 'ACTIVE',
      startsAt: { lte: now },
      endsAt: { gt: now },
      budgetToman: { gt: 0 },
      ...sellableFestivalOwner(now),
    };
  }
}
