import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  Prisma,
  type Campaign,
  type CampaignPromotion,
  type CampaignQuota,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent, sanitizeAuditText } from '../audit/audit-event';
import { isPromotionTarget } from '../promotions/promotion-engine';
import { isV2PromotionTarget, readV2PricingPolicy } from '../promotions/promotion-v2-policy';
import { matchesSalesScope } from '../promotions/promotion-v2-scope';
import { PromotionsService } from '../promotions/promotions.service';
import {
  assertExclusiveQuotaWindow,
  quotaCounts,
  quotaStockByTarget,
  quotaTargetKey,
  quotaUsage,
} from './campaign-quota';
import type {
  CampaignQuotaAdminDto,
  CampaignQuotaProductDto,
  SaveCampaignQuotaDto,
} from './dto/campaign-quota.dto';

const emptyQuota = { id: '', limit: 0, manualSold: 0 };

@Injectable()
export class CampaignQuotasService {
  constructor(
    private readonly db: PrismaService,
    private readonly promotions: PromotionsService,
  ) {}

  async get(campaignId: string, slug: string, variantId?: string): Promise<CampaignQuotaAdminDto> {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({
          where: { id: campaignId },
          select: { activityVersion: true },
        });
        if (!campaign) throw new NotFoundException('Campaign or product not found.');
        const target = await this.readTarget(
          tx,
          campaignId,
          { slug, variantId },
          campaign.activityVersion === 2,
        );
        const result = await this.describe(tx, target, target.current);
        if (!target.v2 || !target.current) return result;
        return { ...result, history: await this.history(tx, target.current.id) };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  async save(
    campaignId: string,
    input: SaveCampaignQuotaDto,
    actorUserId: string,
  ): Promise<CampaignQuotaAdminDto> {
    const [result] = await this.saveLocked(campaignId, [input], actorUserId);
    const { response, changes } = result;
    return changes
      ? attachHumanAuditEvent(response, {
          title: 'سهمیهٔ کمپین به‌روزرسانی شد.',
          entityName: response.name,
          operationType: 'UPDATE',
          changes,
        })
      : response;
  }

  async saveBatch(campaignId: string, items: SaveCampaignQuotaDto[], actorUserId: string) {
    const results = await this.saveLocked(campaignId, items, actorUserId, true);
    const changed = results.filter(({ changes }) => changes).length;
    const response = { items: results.map(({ response }) => response) };
    return changed
      ? attachHumanAuditEvent(response, {
          title: 'سهمیه‌های کمپین به‌صورت گروهی به‌روزرسانی شدند.',
          entityName: null,
          operationType: 'UPDATE',
          changes: [
            { field: 'quotas', label: 'تعداد سهمیه‌های تغییرکرده', before: null, after: changed },
          ],
        })
      : response;
  }

  private async saveLocked(
    campaignId: string,
    items: SaveCampaignQuotaDto[],
    actorUserId: string,
    batch = false,
  ) {
    const keys = items.map(({ slug, variantId }) => `${slug}/${variantId?.toLowerCase() ?? ''}`);
    if (new Set(keys).size !== items.length)
      throw new BadRequestException('Include each quota target only once.');
    return this.db.$transaction(
      async (tx) => {
        await this.promotions.lockCampaign(tx, campaignId);
        const campaign = await tx.campaign.findUniqueOrThrow({
          where: { id: campaignId },
          include: { promotion: true },
        });
        if (campaign.marketingDestinationPath)
          throw new BadRequestException(
            'Advertising campaigns use a separate advertising budget and destination.',
          );
        if (campaign.activityVersion === 2 && campaign.managementPurpose !== 'SALES')
          throw new BadRequestException('Configure the quota on a linked sales offer.');
        if (batch && campaign.activityVersion !== 2)
          throw new BadRequestException('Bulk quota changes require a version 2 sales offer.');
        const results = [];
        for (const input of items)
          results.push(await this.saveBucket(tx, campaign, input, actorUserId, !batch));
        return results;
      },
      { timeout: 15_000 },
    );
  }

  private async readTarget(
    tx: Prisma.TransactionClient,
    campaignId: string,
    { slug, variantId }: CampaignQuotaProductDto,
    v2: boolean,
  ) {
    if (!v2 && variantId)
      throw new BadRequestException('Variant quotas require a version 2 sales offer.');
    const product = await tx.product.findUnique({
      where: { slug },
      select: {
        id: true,
        name: true,
        slug: true,
        categories: {
          where: { category: { isActive: true, deletedAt: null } },
          select: { categoryId: true },
        },
        ...(v2
          ? {
              variants: {
                orderBy: { sku: 'asc' },
                select: { id: true, sku: true, name: true, isActive: true, deletedAt: true },
              },
            }
          : {}),
      },
    });
    if (!product) throw new NotFoundException('Campaign or product not found.');
    const buckets = await tx.campaignQuota.findMany({
      where: { campaignId, productId: product.id },
    });
    const requestedVariantId = variantId?.toLowerCase() ?? null;
    const current = buckets.find((quota) => quota.variantId === requestedVariantId);
    const mode = buckets.some((quota) => quota.variantId)
      ? ('VARIANT' as const)
      : buckets.length
        ? ('SHARED' as const)
        : ('UNCONFIGURED' as const);
    const variants = (product.variants ?? [])
      .map((variant) => ({
        id: variant.id,
        label: variant.name ? `${variant.name} · ${variant.sku}` : variant.sku,
        active: variant.isActive && !variant.deletedAt,
      }))
      .filter(
        (variant) => variant.active || buckets.some((quota) => quota.variantId === variant.id),
      );
    if (requestedVariantId && !variants.some(({ id }) => id === requestedVariantId))
      throw new NotFoundException('Choose an active variant of this product.');
    return { product, v2, current, mode, variants, variantId: requestedVariantId };
  }

  private async describe(
    tx: Prisma.TransactionClient,
    target: Awaited<ReturnType<CampaignQuotasService['readTarget']>>,
    quota?: CampaignQuota,
  ) {
    const usage = await quotaUsage(tx, quota ? [quota.id] : []);
    const stock = await quotaStockByTarget(tx, [target.product.id]);
    const sellableStock =
      stock.get(quotaTargetKey({ productId: target.product.id, variantId: target.variantId })) ?? 0;
    const counts = quotaCounts(quota ?? emptyQuota, usage);
    return {
      slug: target.product.slug,
      name: target.product.name,
      ...counts,
      revision: quota?.revision ?? 0,
      sellableStock,
      ...(target.v2
        ? {
            mode: target.mode,
            variantId: target.variantId,
            variantOptions: target.variants,
            availableQuota: Math.min(counts.remaining, sellableStock),
            quotaStockShortfall: Math.max(0, counts.remaining - sellableStock),
          }
        : {}),
    } satisfies CampaignQuotaAdminDto;
  }

  private async history(tx: Prisma.TransactionClient, quotaId: string) {
    const history = await tx.campaignQuotaChange.findMany({
      where: { quotaId },
      orderBy: { revision: 'desc' },
      take: 25,
      select: {
        revision: true,
        limit: true,
        manualSold: true,
        manualDelta: true,
        reason: true,
        recordedAt: true,
        actorUserId: true,
      },
    });
    return history.map((entry) => ({ ...entry, recordedAt: entry.recordedAt.toISOString() }));
  }

  private async saveBucket(
    tx: Prisma.TransactionClient,
    campaign: Campaign & { promotion: CampaignPromotion | null },
    input: SaveCampaignQuotaDto,
    actorUserId: string,
    includeHistory: boolean,
  ) {
    const v2 = campaign.activityVersion === 2;
    const target = await this.readTarget(tx, campaign.id, input, v2);
    const { current, product, variantId, mode } = target;
    if (v2 && (!input.requestId || !input.reason?.trim()))
      throw new BadRequestException(
        'Specify a request ID and reason for a version 2 quota change.',
      );
    const reason = input.reason ? sanitizeAuditText(input.reason.trim(), 500) : null;
    const requestId = input.requestId?.toLowerCase();
    if (v2 && current && requestId) {
      const prior = await tx.campaignQuotaChange.findUnique({
        where: { quotaId_requestId: { quotaId: current.id, requestId } },
      });
      if (prior) {
        if (
          prior.actorUserId !== actorUserId ||
          prior.revision !== input.expectedRevision + 1 ||
          prior.limit !== input.limit ||
          prior.manualSold !== input.manualSold ||
          prior.reason !== reason
        )
          throw new ConflictException('This quota request ID is already in use.');
        const response = await this.describe(tx, target, current);
        return {
          response: {
            ...response,
            ...(includeHistory ? { history: await this.history(tx, current.id) } : {}),
          },
        };
      }
    }
    if ((current?.revision ?? 0) !== input.expectedRevision)
      throw new ConflictException('The quota changed. Reload before saving.');
    if ((mode === 'SHARED' && variantId) || (mode === 'VARIANT' && !variantId))
      throw new ConflictException(
        'The product already uses a different quota mode in this campaign.',
      );

    const rule = campaign.promotion;
    const policy = readV2PricingPolicy(rule?.v2PricingPolicy);
    const productTarget = {
      productId: product.id,
      categoryIds: product.categories.map(({ categoryId }) => categoryId),
    };
    const eligible = v2
      ? policy &&
        matchesSalesScope(campaign, policy) &&
        isV2PromotionTarget(campaign, policy, productTarget)
      : isPromotionTarget(campaign, productTarget);
    const increases = input.limit > (current?.limit ?? 0);
    if (
      increases &&
      (!rule ||
        !eligible ||
        (rule.kind === 'BUNDLE' && !rule.bundleProductIds.includes(product.id)) ||
        campaign.status === 'ENDED' ||
        campaign.endsAt <= new Date())
    )
      throw new BadRequestException(
        'Set an eligible product and promotion for a current campaign.',
      );
    if (!current) {
      if (campaign.status === 'ACTIVE' || campaign.status === 'PAUSED')
        throw new ConflictException('Configure new product quotas before publishing the campaign.');
      if (!v2) await assertExclusiveQuotaWindow(tx, campaign.id, campaign, [product.id]);
    }
    const existing = await this.describe(tx, target, current);
    const used = existing.siteSold + existing.reserved + input.manualSold;
    if (used > input.limit)
      throw new BadRequestException(
        'The quota is below confirmed, manual, or reserved quantities.',
      );
    if (increases && input.limit - (current || v2 ? used : 0) > existing.sellableStock)
      throw new BadRequestException('The quota exceeds sellable stock.');
    const revision = input.expectedRevision + 1;
    const data = { limit: input.limit, manualSold: input.manualSold, revision };
    const saved = current
      ? await tx.campaignQuota.update({ where: { id: current.id }, data })
      : await tx.campaignQuota.create({
          data: { campaignId: campaign.id, productId: product.id, variantId, ...data },
        });
    await tx.campaignQuotaChange.create({
      data: {
        quotaId: saved.id,
        actorUserId,
        ...data,
        ...(v2 ? { manualDelta: input.manualSold - existing.manualSold, reason, requestId } : {}),
      },
    });
    const remaining = input.limit - used;
    return {
      response: {
        ...existing,
        ...data,
        remaining,
        ...(v2 && includeHistory ? { history: await this.history(tx, saved.id) } : {}),
        ...(v2
          ? {
              mode: variantId ? ('VARIANT' as const) : ('SHARED' as const),
              availableQuota: Math.min(remaining, existing.sellableStock),
              quotaStockShortfall: Math.max(0, remaining - existing.sellableStock),
            }
          : {}),
      },
      changes: [
        { field: 'limit', label: 'سقف سهمیه', before: existing.limit, after: input.limit },
        {
          field: 'manualSold',
          label: 'فروش دستی',
          before: existing.manualSold,
          after: input.manualSold,
        },
        ...(v2 ? [{ field: 'reason', label: 'دلیل تغییر', before: null, after: reason }] : []),
      ],
    };
  }
}
