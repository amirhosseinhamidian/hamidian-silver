import { ConflictException } from '@nestjs/common';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { Prisma, type CampaignQuota } from '../../generated/prisma/client';
import {
  availabilitySelect,
  productAvailableQuantity,
  variantAvailableQuantity,
} from '../catalog/catalog-public-availability';
import { isPromotionTarget } from '../promotions/promotion-engine';
import {
  committedDiscount,
  discountBudget,
  offerCommitmentUsage,
} from '../promotions/promotion-budget';
import { readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import type { BasketOfferAllocationDto } from '../promotions/dto/promotion.dto';
import type { PublicCampaignQuotaDto } from './dto/campaign-quota.dto';

export type QuotaReader = Pick<
  Prisma.TransactionClient,
  'campaignQuota' | 'campaignQuotaAllocation' | 'product'
>;
type QuotaAllocation = { quotaId: string; quantity: number };

export function orderOfferQuotaAllocations(
  offers: readonly BasketOfferAllocationDto[],
): QuotaAllocation[] {
  const quantities = new Map<string, number>();
  for (const offer of offers) {
    for (const { quotaId, quantity } of [...offer.items, ...(offer.shippingQualifiers ?? [])]) {
      if (quotaId) quantities.set(quotaId, (quantities.get(quotaId) ?? 0) + quantity);
    }
  }
  return [...quantities]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([quotaId, quantity]) => ({ quotaId, quantity }));
}
type QuotaTarget = { productId: string; variantId?: string | null };
type QuotaLine = QuotaTarget & { quantity: number };
type ProductQuotaGroup = { shared?: CampaignQuota; variants: Map<string, CampaignQuota> };

export function quotaTargetKey({ productId, variantId }: QuotaTarget) {
  return `${productId}/${variantId ?? ''}`;
}

function activeQuotaCampaign(now: Date) {
  return { status: 'ACTIVE', startsAt: { lte: now }, endsAt: { gt: now } } as const;
}

export async function campaignQuotaTotals(
  reader: Pick<QuotaReader, 'campaignQuota' | 'campaignQuotaAllocation'>,
  campaignId: string | string[],
) {
  const where = { campaignId: typeof campaignId === 'string' ? campaignId : { in: campaignId } };
  const products = await reader.campaignQuota.groupBy({
    by: ['productId'],
    where,
    _sum: { limit: true, manualSold: true },
  });
  const allocations = await reader.campaignQuotaAllocation.groupBy({
    by: ['state'],
    where: { quota: where, state: { in: ['RESERVED', 'CAPTURED'] } },
    _sum: { quantity: true, returnedQuantity: true },
  });
  const captured = allocations.find(({ state }) => state === 'CAPTURED')?._sum;
  const siteSold = (captured?.quantity ?? 0) - (captured?.returnedQuantity ?? 0);
  const reserved = allocations.find(({ state }) => state === 'RESERVED')?._sum.quantity ?? 0;
  const limit = products.reduce((sum, { _sum }) => sum + (_sum.limit ?? 0), 0);
  const manualSold = products.reduce((sum, { _sum }) => sum + (_sum.manualSold ?? 0), 0);
  return {
    products: products.length,
    limit,
    manualSold,
    siteSold,
    reserved,
    remaining: Math.max(0, limit - manualSold - siteSold - reserved),
  };
}

export async function quotaUsage(reader: QuotaReader, ids: string[]) {
  const rows = ids.length
    ? await reader.campaignQuotaAllocation.groupBy({
        by: ['quotaId', 'state'],
        where: { quotaId: { in: ids }, state: { in: ['RESERVED', 'CAPTURED'] } },
        _sum: { quantity: true, returnedQuantity: true },
      })
    : [];
  const usage = new Map<string, { siteSold: number; reserved: number }>();
  for (const row of rows) {
    const counts = usage.get(row.quotaId) ?? { siteSold: 0, reserved: 0 };
    counts[row.state === 'CAPTURED' ? 'siteSold' : 'reserved'] =
      (row._sum.quantity ?? 0) - (row._sum.returnedQuantity ?? 0);
    usage.set(row.quotaId, counts);
  }
  return usage;
}

export function quotaCounts(
  { id, limit, manualSold }: Pick<CampaignQuota, 'id' | 'limit' | 'manualSold'>,
  usage: Awaited<ReturnType<typeof quotaUsage>>,
) {
  const { siteSold, reserved } = usage.get(id) ?? { siteSold: 0, reserved: 0 };
  return {
    limit,
    siteSold,
    manualSold,
    reserved,
    remaining: Math.max(0, limit - siteSold - manualSold - reserved),
  };
}

const defaultWarehouse = { warehouse: { isDefault: true, isActive: true, deletedAt: null } };
const defaultInventories = { ...availabilitySelect.inventories, where: defaultWarehouse };

export async function quotaStock(reader: QuotaReader, ids: string[]) {
  const stock = await quotaStockByTarget(reader, ids);
  return new Map(
    ids.map((productId) => [productId, stock.get(quotaTargetKey({ productId })) ?? 0]),
  );
}

export async function quotaStockByTarget(reader: QuotaReader, ids: string[]) {
  const stock = new Map<string, number>();
  if (!ids.length) return stock;
  const component = availabilitySelect.bundleComponents.select.componentVariant.select;
  const products = await reader.product.findMany({
    where: { id: { in: ids }, deletedAt: null, status: 'ACTIVE' },
    select: {
      id: true,
      purchaseMode: true,
      sizeMode: true,
      variants: {
        where: { isActive: true, deletedAt: null },
        select: {
          id: true,
          ...availabilitySelect,
          inventories: defaultInventories,
          bundleComponents: {
            select: {
              quantity: true,
              componentVariant: { select: { ...component, inventories: defaultInventories } },
            },
          },
        },
      },
    },
  });
  for (const product of products) {
    const quantities = product.variants.map((variant) => {
      const quantity = variantAvailableQuantity(variant, product.sizeMode);
      stock.set(quotaTargetKey({ productId: product.id, variantId: variant.id }), quantity);
      return quantity;
    });
    stock.set(
      quotaTargetKey({ productId: product.id }),
      productAvailableQuantity(product.purchaseMode, quantities),
    );
  }
  return stock;
}

export async function readPublicQuotas(
  reader: QuotaReader,
  ids: string[],
  now = new Date(),
  previewCampaignId?: string,
  independentOnly = false,
) {
  if (!ids.length) return new Map<string, PublicCampaignQuotaDto>();
  const configured = await reader.campaignQuota.findMany({
    where: {
      productId: { in: ids },
      variantId: null,
      campaign: {
        activityVersion: null,
        archivedAt: null,
        ...(independentOnly ? { kind: 'LEGACY', salesFestivalId: null } : {}),
        ...(previewCampaignId ? { id: previewCampaignId } : activeQuotaCampaign(now)),
      },
    },
    include: {
      campaign: {
        select: {
          name: true,
          endsAt: true,
          allProducts: true,
          productIds: true,
          categoryIds: true,
          promotion: { select: { kind: true, bundleProductIds: true } },
        },
      },
      product: {
        select: {
          categories: {
            where: { category: { isActive: true, deletedAt: null } },
            select: { categoryId: true },
          },
        },
      },
    },
  });
  const quotas = configured.filter(({ campaign, product, productId }) => {
    const rule = campaign.promotion;
    return (
      rule &&
      (rule.kind !== 'BUNDLE' || rule.bundleProductIds.includes(productId)) &&
      isPromotionTarget(campaign, {
        productId,
        categoryIds: product.categories.map(({ categoryId }) => categoryId),
      })
    );
  });
  const [usage, stock] = await Promise.all([
    quotaUsage(
      reader,
      quotas.map(({ id }) => id),
    ),
    quotaStock(
      reader,
      quotas.map(({ productId }) => productId),
    ),
  ]);
  return new Map(
    quotas.map((quota) => {
      const { limit, siteSold, manualSold, remaining } = quotaCounts(quota, usage);
      return [
        quota.productId,
        {
          campaignId: quota.campaignId,
          name: quota.campaign.name,
          endsAt: quota.campaign.endsAt.toISOString(),
          limit,
          sold: siteSold + manualSold,
          remaining: Math.min(remaining, stock.get(quota.productId) ?? 0),
          exhausted: remaining === 0,
        },
      ] as const;
    }),
  );
}

export async function planQuotaAllocations(
  reader: QuotaReader,
  campaignId: string,
  lines: readonly QuotaLine[],
): Promise<QuotaAllocation[] | null> {
  const plan = await planQuotaCapacity(reader, campaignId, lines);
  if (plan.some(({ quantity }, index) => quantity !== lines[index].quantity)) return null;
  const totals = new Map<string, number>();
  for (const { quotaId, quantity } of plan) {
    if (quotaId) totals.set(quotaId, (totals.get(quotaId) ?? 0) + quantity);
  }
  return [...totals]
    .map(([quotaId, quantity]) => ({ quotaId, quantity }))
    .sort((left, right) => left.quotaId.localeCompare(right.quotaId));
}

export async function planQuotaCapacity(
  reader: QuotaReader,
  campaignId: string,
  lines: readonly QuotaLine[],
  limitByStock = false,
): Promise<Array<{ quotaId: string | null; quantity: number }>> {
  const capacity = await readQuotaConstraints(reader, campaignId, lines, limitByStock);
  const remaining = new Map<string, number>();
  return capacity.map(({ quotaId, quantity, limits }) => {
    const available = Math.min(
      quantity,
      ...limits.map(({ key, limit }) => remaining.get(key) ?? limit),
    );
    for (const { key, limit } of limits)
      remaining.set(key, (remaining.get(key) ?? limit) - available);
    return { quotaId, quantity: available };
  });
}

export type QuotaConstraint = {
  quotaId: string | null;
  quantity: number;
  limits: readonly { key: string; limit: number }[];
  presentation?: Pick<PublicCampaignQuotaDto, 'limit' | 'sold' | 'remaining' | 'exhausted'>;
};

export async function readQuotaConstraints(
  reader: QuotaReader,
  campaignId: string,
  lines: readonly QuotaLine[],
  limitByStock = false,
  includePresentation = false,
): Promise<QuotaConstraint[]> {
  if (!lines.length) return [];
  const ids = [...new Set(lines.map(({ productId }) => productId))];
  const quotas = await reader.campaignQuota.findMany({
    where: { campaignId, productId: { in: ids } },
  });
  if (!quotas.length) return lines.map(({ quantity }) => ({ quotaId: null, quantity, limits: [] }));
  const usage = await quotaUsage(
    reader,
    quotas.map(({ id }) => id),
  );
  const stock = limitByStock ? await quotaStockByTarget(reader, ids) : null;
  const groups = new Map<string, ProductQuotaGroup>();
  const capacity = new Map<string, number>();
  for (const quota of quotas) {
    const group: ProductQuotaGroup = groups.get(quota.productId) ?? { variants: new Map() };
    if (quota.variantId) group.variants.set(quota.variantId, quota);
    else group.shared = quota;
    groups.set(quota.productId, group);
    capacity.set(
      quota.id,
      Math.min(
        quotaCounts(quota, usage).remaining,
        stock ? (stock.get(quotaTargetKey(quota)) ?? 0) : Infinity,
      ),
    );
  }
  return lines.map((line) => {
    const group = groups.get(line.productId);
    if (!group) return { quotaId: null, quantity: line.quantity, limits: [] };
    const bucket = group.variants.size ? group.variants.get(line.variantId ?? '') : group.shared;
    if (!bucket) return { quotaId: null, quantity: 0, limits: [] };
    const limits = [{ key: bucket.id, limit: capacity.get(bucket.id) ?? 0 }];
    if (stock && line.variantId) {
      const variantKey = quotaTargetKey(line);
      limits.push({ key: variantKey, limit: stock.get(variantKey) ?? 0 });
    }
    if (!includePresentation) return { quotaId: bucket.id, quantity: line.quantity, limits };
    const { limit, siteSold, manualSold, remaining } = quotaCounts(bucket, usage);
    return {
      quotaId: bucket.id,
      quantity: line.quantity,
      limits,
      presentation: {
        limit,
        sold: siteSold + manualSold,
        remaining: Math.min(...limits.map((constraint) => constraint.limit)),
        exhausted: remaining === 0,
      },
    };
  });
}

export async function assertExclusiveQuotaWindow(
  tx: Prisma.TransactionClient,
  campaignId: string,
  window: { startsAt: Date; endsAt: Date },
  productIds: string[],
) {
  if (!productIds.length) return;
  // Scheduling edits and quota setup must serialize across campaigns.
  await tx.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended('campaign-quota-window', 0))`;
  const overlap = await tx.campaignQuota.findFirst({
    where: {
      campaignId: { not: campaignId },
      productId: { in: productIds },
      campaign: {
        activityVersion: null,
        status: { not: 'ENDED' },
        startsAt: { lt: window.endsAt },
        endsAt: { gt: window.startsAt },
      },
    },
    select: { id: true },
  });
  if (overlap)
    throw new ConflictException(
      'Another campaign has a quota for this product in the same period.',
    );
}

export async function lockQuotaCampaigns(
  tx: Prisma.TransactionClient,
  campaignIds: readonly string[],
) {
  if (!campaignIds.length) return [];
  return tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM "campaigns"
    WHERE id IN (${Prisma.join([...new Set(campaignIds)].map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id FOR UPDATE
  `;
}

// Call under the order row lock. Campaign capacity is shared across all orders.
export async function reacquireCampaignQuota(tx: Prisma.TransactionClient, orderId: string) {
  const released = await tx.campaignQuotaAllocation.findMany({
    where: { orderId, state: 'RELEASED' },
    select: { quotaId: true, quota: { select: { campaignId: true } } },
  });
  const offers = await tx.campaignOfferCommitment.findMany({
    where: { orderId, state: 'RELEASED' },
  });
  if (!released.length && !offers.length) return;

  const campaignIds = [
    ...new Set([
      ...released.map(({ quota }) => quota.campaignId),
      ...offers.map(({ campaignId }) => campaignId),
    ]),
  ];
  await lockQuotaCampaigns(tx, campaignIds);
  const campaigns = await tx.campaign.findMany({
    where: { id: { in: campaignIds }, ...activeQuotaCampaign(new Date()) },
    include: { promotion: true },
  });
  const allocations = await tx.campaignQuotaAllocation.findMany({
    where: { orderId, state: 'RELEASED' },
    include: { quota: true },
  });
  const usage = await quotaUsage(
    tx,
    allocations.map(({ quotaId }) => quotaId),
  );
  if (
    campaigns.length !== campaignIds.length ||
    allocations.some(({ quota, quantity }) => quantity > quotaCounts(quota, usage).remaining)
  ) {
    throw unavailableCampaignFunding();
  }
  const owner = offers.length
    ? await tx.order.findUniqueOrThrow({ where: { id: orderId }, select: { userId: true } })
    : null;
  for (const offer of offers) {
    const campaign = campaigns.find(({ id }) => id === offer.campaignId)!;
    const rule = campaign.promotion;
    const policy = readV2PricingPolicy(rule?.v2PricingPolicy);
    if (!rule || !policy || campaign.archivedAt) throw unavailableCampaignFunding();
    const usage = await offerCommitmentUsage(tx, campaign.id);
    if (
      (policy.limitBudget &&
        discountedAmount(offer) > discountBudget(campaign) - committedDiscount(usage)) ||
      (rule.maxUses !== null && usage._count._all >= rule.maxUses)
    )
      throw unavailableCampaignFunding();
    if (policy.maxUsesPerCustomer !== null && owner) {
      const customerUsage = await offerCommitmentUsage(tx, campaign.id, { userId: owner.userId });
      if (customerUsage._count._all >= policy.maxUsesPerCustomer)
        throw unavailableCampaignFunding();
    }
  }
  await tx.campaignQuotaAllocation.updateMany({
    where: { orderId, state: 'RELEASED' },
    data: { state: 'RESERVED' },
  });
  if (offers.length)
    await tx.campaignOfferCommitment.updateMany({
      where: { orderId, state: 'RELEASED' },
      data: { state: 'RESERVED' },
    });
}

function discountedAmount(offer: {
  merchandiseDiscountToman: number;
  shippingDiscountToman: number;
}) {
  return offer.merchandiseDiscountToman + offer.shippingDiscountToman;
}

function unavailableCampaignFunding() {
  return new DomainException(
    ErrorCode.CAMPAIGN_QUOTA_UNAVAILABLE,
    'سهمیه یا بودجهٔ کمپین برای این سفارش در دسترس نیست. برای خرید با قیمت جاری، سفارش قبلی را لغو کنید و از سبد خرید سفارش تازه ثبت کنید.',
  );
}

export async function releaseCampaignQuota(tx: Prisma.TransactionClient, orderId: string) {
  await tx.campaignQuotaAllocation.updateMany({
    where: { orderId, state: 'RESERVED' },
    data: { state: 'RELEASED' },
  });
  await tx.campaignOfferCommitment.updateMany({
    where: { orderId, state: 'RESERVED' },
    data: { state: 'RELEASED' },
  });
}

export const openCampaignFundingAttempts = [
  'CREATED',
  'REDIRECTED',
  'AWAITING_REVIEW',
  'VERIFIED',
  'RECONCILIATION_REQUIRED',
] as const;

export async function hasV2OfferCommitment(tx: Prisma.TransactionClient, orderId: string) {
  return Boolean(
    await tx.campaignOfferCommitment.findFirst({ where: { orderId }, select: { orderId: true } }),
  );
}

export async function hasOpenCampaignFundingAttempt(tx: Prisma.TransactionClient, orderId: string) {
  return Boolean(
    await tx.paymentAttempt.findFirst({
      where: {
        payment: { orderId },
        status: {
          in: [...openCampaignFundingAttempts],
        },
      },
      select: { id: true },
    }),
  );
}

export async function releaseQuotaAfterFailedAttempt(
  tx: Prisma.TransactionClient,
  orderId: string,
) {
  if (!(await hasOpenCampaignFundingAttempt(tx, orderId))) await releaseCampaignQuota(tx, orderId);
}

export async function captureCampaignQuota(tx: Prisma.TransactionClient, orderId: string) {
  const allocations = await tx.campaignQuotaAllocation.count({ where: { orderId } });
  const offers = await tx.campaignOfferCommitment.count({ where: { orderId } });
  const captured = await tx.campaignQuotaAllocation.updateMany({
    where: { orderId, state: 'RESERVED' },
    data: { state: 'CAPTURED' },
  });
  const capturedOffers = offers
    ? await tx.campaignOfferCommitment.updateMany({
        where: { orderId, state: 'RESERVED' },
        data: { state: 'CAPTURED' },
      })
    : { count: 0 };
  if (
    (!allocations && !offers) ||
    captured.count !== allocations ||
    capturedOffers.count !== offers
  )
    throw new ConflictException('Campaign quota is no longer reserved for this order.');
}
