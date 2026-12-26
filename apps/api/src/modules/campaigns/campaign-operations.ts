import { BadRequestException } from '@nestjs/common';
import { TOMAN_INT_MAX } from '../../common/toman';
import type { Campaign, CampaignPromotion, Prisma } from '../../generated/prisma/client';
import {
  committedCampaignIncentives,
  committedDiscount,
  discountBudget,
  offerCommitmentUsage,
  promotionUsage,
} from '../promotions/promotion-budget';
import {
  calculatePromotion,
  isPromotionTarget,
  matchesPromotionAudience,
  readPercentageOverrides,
} from '../promotions/promotion-engine';
import { isV2PromotionTarget, readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import { eligibleProducts } from '../promotions/promotion-v2-scope';
import { isV2SalesOffer, salesPageScope } from './sales-campaign-page';
import type {
  CampaignBudgetDto,
  CampaignSimulationDto,
  CampaignSimulationInputDto,
} from './dto/campaign-operations.dto';

const activeProduct = { status: 'ACTIVE', deletedAt: null } satisfies Prisma.ProductWhereInput;

type CampaignProduct = {
  id: string;
  slug: string;
  categories: Array<{ categoryId: string }>;
};

async function campaignProducts(tx: Prisma.TransactionClient, where: Prisma.ProductWhereInput) {
  return tx.product.findMany({
    where: { ...activeProduct, ...where },
    select: {
      id: true,
      slug: true,
      categories: {
        where: { category: { isActive: true, deletedAt: null } },
        select: { categoryId: true },
      },
    },
  });
}

function productTarget({ id, categories }: CampaignProduct) {
  return { productId: id, categoryIds: categories.map(({ categoryId }) => categoryId) };
}

export async function campaignBudget(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion | null,
  options: { warnings?: boolean } = {},
): Promise<CampaignBudgetDto> {
  const discountBudgetToman = discountBudget(campaign);
  const usage = rule
    ? await (campaign.activityVersion === 2 ? offerCommitmentUsage : promotionUsage)(
        tx,
        campaign.id,
      )
    : null;
  const committedDiscountToman = usage ? committedDiscount(usage) : 0;
  const committedReferralRewardToman = usage?._sum.referralRewardToman ?? 0;
  const policy = campaign.activityVersion === 2 ? readV2PricingPolicy(rule?.v2PricingPolicy) : null;
  const remainingDiscountToman = Math.max(
    0,
    discountBudgetToman -
      (campaign.activityVersion === 2
        ? committedDiscountToman
        : usage
          ? committedCampaignIncentives(usage)
          : 0),
  );
  const usedOrders = usage?._count._all ?? 0;
  const remainingUses = rule?.maxUses == null ? null : Math.max(0, rule.maxUses - usedOrders);
  const blockers: string[] = [];
  const warnings: string[] = [];

  if (!rule && campaign.managementPurpose === 'SALES')
    blockers.push('Configure a promotion for this sales offer.');
  else if (!rule && campaign.audience !== 'ALL_CUSTOMERS')
    blockers.push('Configure a promotion for the selected audience.');
  if (rule) {
    if (remainingDiscountToman === 0 && policy?.limitBudget !== false)
      blockers.push('No discount budget remains for this campaign.');
    if (remainingUses === 0) blockers.push('The promotion has reached its redemption limit.');
    if (rule.kind === 'BUNDLE') {
      const products = await campaignProducts(tx, { id: { in: rule.bundleProductIds } });
      if (
        products.length !== rule.bundleProductIds.length ||
        products.some(
          (product) =>
            !(policy
              ? isV2PromotionTarget(campaign, policy, productTarget(product))
              : isPromotionTarget(campaign, productTarget(product))),
        )
      )
        blockers.push('Choose active bundle products in the campaign scope.');
    }
    if (options.warnings) {
      if (
        policy?.limitBudget !== false &&
        policy?.limitOrderAmount !== false &&
        rule.maxDiscountToman > remainingDiscountToman
      )
        warnings.push('The remaining budget can reduce the discount below its per-order cap.');
      if (
        campaign.activityVersion !== 2 &&
        rule.kind === 'PERCENT' &&
        (rule.value > rule.maxDiscountBps ||
          readPercentageOverrides(rule.percentageOverrides).some(
            ({ rateBps }) => rateBps > rule.maxDiscountBps,
          ))
      )
        warnings.push('The percentage cap reduces the configured discount rate.');
      if (isV2SalesOffer(campaign)) {
        if (await hasOverlappingSalesScope(tx, campaign, rule))
          warnings.push(
            'Another sales offer overlaps this period and product scope. Checkout applies the eligible combination.',
          );
      } else if (rule.couponCode === null && (await hasConcurrentPromotion(tx, campaign))) {
        warnings.push('An automatic promotion overlaps this period. Only one rule can apply.');
      }
    }
  }
  return {
    ...(policy ? { budgetLimited: policy.limitBudget } : {}),
    discountBudgetToman,
    committedDiscountToman,
    ...(committedReferralRewardToman ? { committedReferralRewardToman } : {}),
    remainingDiscountToman,
    usedOrders,
    remainingUses,
    blockers,
    warnings,
  };
}

async function hasOverlappingSalesScope(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion,
) {
  const whereFor = (
    selected: Campaign,
    promotion: CampaignPromotion | null,
  ): Prisma.ProductWhereInput[] => {
    const scope = salesPageScope(selected, promotion);
    if (!scope) return [{ id: { in: [] } }];
    return [
      eligibleProducts(scope.campaign),
      ...(scope.candidateIds ? [{ id: { in: scope.candidateIds } }] : []),
    ];
  };
  const now = new Date();
  const candidates = await tx.campaign.findMany({
    where: {
      id: { not: campaign.id },
      managementPurpose: 'SALES',
      activityVersion: 2,
      archivedAt: null,
      status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE'] },
      startsAt: { lt: campaign.endsAt },
      endsAt: { gt: campaign.startsAt > now ? campaign.startsAt : now },
      ...(campaign.audience === 'ALL_CUSTOMERS'
        ? {}
        : { audience: { in: ['ALL_CUSTOMERS', campaign.audience] } }),
      promotion: { isNot: null },
    },
    include: { promotion: true },
  });
  return (
    candidates.length > 0 &&
    Boolean(
      await tx.product.findFirst({
        where: {
          AND: [
            ...whereFor(campaign, rule),
            {
              OR: candidates.map((candidate) => ({
                AND: whereFor(candidate, candidate.promotion),
              })),
            },
          ],
        },
        select: { id: true },
      }),
    )
  );
}

async function hasConcurrentPromotion(tx: Prisma.TransactionClient, campaign: Campaign) {
  return tx.campaignPromotion.findFirst({
    where: {
      couponCode: null,
      campaign: {
        id: { not: campaign.id },
        status: { in: ['APPROVED', 'SCHEDULED', 'ACTIVE'] },
        startsAt: { lt: campaign.endsAt },
        endsAt: { gt: campaign.startsAt },
        ...(campaign.audience === 'ALL_CUSTOMERS'
          ? {}
          : { audience: { in: ['ALL_CUSTOMERS', campaign.audience] } }),
      },
    },
    select: { campaignId: true },
  });
}

export async function simulateCampaign(
  tx: Prisma.TransactionClient,
  campaign: Campaign,
  rule: CampaignPromotion | null,
  input: CampaignSimulationInputDto,
): Promise<CampaignSimulationDto> {
  const merchandiseToman = input.items.reduce(
    (total, { quantity, unitSalePriceToman }) => total + quantity * unitSalePriceToman,
    0,
  );
  if (merchandiseToman + input.shippingToman > TOMAN_INT_MAX)
    throw new BadRequestException('The sample basket total exceeds the allowed amount.');
  const products = await campaignProducts(tx, {
    slug: { in: input.items.map(({ slug }) => slug) },
  });
  const bySlug = new Map(products.map((product) => [product.slug, product]));
  const lines = input.items.map(({ slug, quantity, unitSalePriceToman }) => {
    const product = bySlug.get(slug);
    if (!product) throw new BadRequestException('Choose available products for the sample basket.');
    return { ...productTarget(product), quantity, unitSalePriceToman };
  });
  const eligible = lines.filter((line) => isPromotionTarget(campaign, line));
  const eligibleSubtotalToman = eligible.reduce(
    (total, { quantity, unitSalePriceToman }) => total + quantity * unitSalePriceToman,
    0,
  );
  const budget = await campaignBudget(tx, campaign, rule);
  const reason =
    budget.blockers[0] ??
    (!rule
      ? 'No promotion has been saved for this campaign.'
      : !matchesPromotionAudience(campaign.audience, input.hasPaidOrder)
        ? 'The sample customer is outside the promotion audience.'
        : null);
  const amounts =
    rule && !reason
      ? calculatePromotion(rule, eligible, input.shippingToman, budget.remainingDiscountToman)
      : null;
  const merchandiseDiscountToman = amounts?.merchandiseDiscountToman ?? 0;
  const shippingDiscountToman = amounts?.shippingDiscountToman ?? 0;
  return {
    merchandiseToman,
    eligibleSubtotalToman,
    shippingToman: input.shippingToman,
    merchandiseDiscountToman,
    shippingDiscountToman,
    payableToman:
      merchandiseToman + input.shippingToman - merchandiseDiscountToman - shippingDiscountToman,
    reason: amounts
      ? null
      : (reason ?? 'The sample basket does not meet the promotion conditions.'),
  };
}
