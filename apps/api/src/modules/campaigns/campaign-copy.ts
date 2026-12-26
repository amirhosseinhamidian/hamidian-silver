import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma, type Campaign } from '../../generated/prisma/client';
import { assertExclusiveQuotaWindow, quotaStockByTarget, quotaTargetKey } from './campaign-quota';
import { readFestivalPublication } from './festival-publication';
import { festivalDesignAssetIds, readFestivalDesign } from './festival-design.service';
import { formatTehranDate, parseTehranDate } from './campaign-calendar';
import {
  assertUnreservedCampaignPath,
  isV2SalesOffer,
  lockCampaignLandingPath,
} from './sales-campaign-page';

export async function copyCampaignConfiguration(
  tx: Prisma.TransactionClient,
  source: Campaign,
  draft: Campaign,
  actorUserId: string,
) {
  const [landing, promotion, quotas] = await Promise.all([
    tx.campaignLanding.findUnique({
      where: { campaignId: source.id },
      include: { placements: true },
    }),
    tx.campaignPromotion.findUnique({ where: { campaignId: source.id } }),
    tx.campaignQuota.findMany({
      where: { campaignId: source.id },
      select: { productId: true, variantId: true, limit: true },
    }),
  ]);
  let assetIds: string[] = [];
  if (landing) {
    await lockCampaignLandingPath(tx, draft.slug);
    await assertUnreservedCampaignPath(tx, draft.slug);
    if (
      await tx.campaignLanding.findFirst({
        where: {
          slug: draft.slug,
          ...(source.kind === 'FESTIVAL' || isV2SalesOffer(source)
            ? {}
            : { campaign: { managementPurpose: 'SALES', activityVersion: 2 } }),
        },
        select: { campaignId: true },
      })
    )
      throw new ConflictException('The landing path is already assigned.');
    const published =
      source.status === 'DRAFT' ? null : readFestivalPublication(landing.publication);
    const { title, story, seoMode, collectionMode, filters, manualProductIds, design } =
      published?.landing ?? landing;
    const shift = +draft.startsAt - +source.startsAt;
    const move = (date: Date | string) => {
      const shifted = new Date(+new Date(date) + shift);
      if (shifted < draft.startsAt || shifted > draft.endsAt)
        throw new BadRequestException('The copy window must include all timed festival content.');
      return shifted;
    };
    const rawDesign = readFestivalDesign(design);
    if (source.kind === 'FESTIVAL' && design && !rawDesign)
      throw new BadRequestException('The saved festival design is invalid.');
    const copiedDesign = rawDesign && {
      ...rawDesign,
      sections: rawDesign.sections.map(({ startsTehran, endsTehran, countdown, ...section }) => ({
        ...section,
        ...(countdown?.mode === 'CUSTOM' && countdown.endsTehran
          ? {
              countdown: {
                ...countdown,
                endsTehran: formatTehranDate(move(parseTehranDate(countdown.endsTehran))),
              },
            }
          : {}),
        ...(startsTehran
          ? { startsTehran: formatTehranDate(move(parseTehranDate(startsTehran))) }
          : {}),
        ...(endsTehran ? { endsTehran: formatTehranDate(move(parseTehranDate(endsTehran))) } : {}),
      })),
    };
    const placements = published?.placements ?? landing.placements;
    assetIds = [
      ...new Set(
        [
          ...festivalDesignAssetIds(copiedDesign?.sections ?? []),
          ...placements.flatMap(({ mediaId, mobileMediaId, stillMediaId }) => [
            mediaId,
            mobileMediaId,
            stillMediaId,
          ]),
        ].filter((id): id is string => Boolean(id)),
      ),
    ];
    await tx.campaignLanding.create({
      data: {
        campaignId: draft.id,
        slug: draft.slug,
        title,
        story,
        seoMode,
        collectionMode,
        manualProductIds,
        filters: filters === null ? Prisma.JsonNull : filters,
        design: copiedDesign
          ? (JSON.parse(JSON.stringify(copiedDesign)) as Prisma.InputJsonObject)
          : Prisma.DbNull,
        placements: {
          createMany: {
            data: placements.map((placement) => ({
              slot: placement.slot,
              targetId: placement.targetId,
              priority: placement.priority,
              startsAt: placement.startsAt ? move(placement.startsAt) : null,
              endsAt: placement.endsAt ? move(placement.endsAt) : null,
              mediaId: placement.mediaId,
              mobileMediaId: placement.mobileMediaId,
              stillMediaId: placement.stillMediaId,
              desktopHeight: placement.desktopHeight,
              mobileHeight: placement.mobileHeight,
              textColor: placement.textColor,
              navigationEffect: placement.navigationEffect,
              display: placement.display === null ? Prisma.DbNull : placement.display,
            })),
          },
        },
      },
    });
  }
  // Coupon identifiers are global. A coupon rule must be configured anew on the copy.
  if (promotion && !promotion.couponCode) {
    const {
      kind,
      value,
      percentageOverrides,
      minSubtotalToman,
      maxDiscountToman,
      maxDiscountBps,
      priority,
      bundleProductIds,
      maxUses,
      v2PricingPolicy,
    } = promotion;
    await tx.campaignPromotion.create({
      data: {
        campaignId: draft.id,
        actorUserId,
        kind,
        value,
        minSubtotalToman,
        maxDiscountToman,
        maxDiscountBps,
        priority,
        bundleProductIds,
        maxUses,
        percentageOverrides: percentageOverrides === null ? [] : percentageOverrides,
        v2PricingPolicy: v2PricingPolicy === null ? Prisma.DbNull : v2PricingPolicy,
      },
    });
  }
  if (quotas.length) {
    const ids = [...new Set(quotas.map(({ productId }) => productId))];
    if (draft.activityVersion !== 2) await assertExclusiveQuotaWindow(tx, draft.id, draft, ids);
    const available = await quotaStockByTarget(tx, ids);
    if (quotas.some((quota) => quota.limit > (available.get(quotaTargetKey(quota)) ?? 0)))
      throw new BadRequestException('The draft copy quota exceeds current sellable stock.');
    await tx.campaignQuota.createMany({
      data: quotas.map((quota) => ({ campaignId: draft.id, ...quota })),
    });
  }
  return { couponRuleRequiresSetup: Boolean(promotion?.couponCode), assetIds };
}
