import { Prisma, type Campaign, type CampaignLanding } from '../../generated/prisma/client';
import {
  buildCatalogStockCte,
  catalogActiveVariantCriteria,
  catalogProductStockSql,
  catalogVariantStockJoins,
  catalogVariantStockSql,
} from '../catalog/catalog-variant-filter';
import { campaignBasePriceSelect, effectiveCampaignPrice } from '../pricing/campaign-base-price';
import {
  committedCampaignIncentives,
  discountBudget,
  offerCommitmentStates,
  promotionUsage,
} from '../promotions/promotion-budget';
import { readV2PricingPolicy, resolveV2SpecialPrice } from '../promotions/promotion-v2-policy';
import { festivalDesignAssetIds, readFestivalDesign } from './festival-design.service';
import { activeFestivalPublication } from './festival-publication';
import type { CampaignHealthAlertDto } from './dto/campaign-operations-health.dto';

type Tx = Prisma.TransactionClient;
type SalesOffer = Prisma.CampaignGetPayload<{ include: { promotion: true } }>;

export async function quotaHealth(tx: Tx, ids: string[], threshold: number) {
  if (!ids.length) return [];
  const rows = await tx.$queryRaw<
    { code: CampaignHealthAlertDto['code']; count: bigint; offerId: string }[]
  >`
    WITH quotas AS MATERIALIZED (
      SELECT id, "campaignId", "productId", "variantId", "limit", "manualSold"
      FROM "campaign_quotas" WHERE "campaignId" IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ), usage AS (
      SELECT a."quotaId", SUM(a.quantity - a."returnedQuantity") AS units
      FROM quotas q JOIN "campaign_quota_allocations" a ON a."quotaId" = q.id
      WHERE a.state IN ('RESERVED', 'CAPTURED')
      GROUP BY a."quotaId"
    ), target_variants AS MATERIALIZED (
      SELECT variant.id
      FROM "product_variants" variant
      JOIN (SELECT DISTINCT "productId" FROM quotas) q ON q."productId" = variant."productId"
      WHERE variant."isActive" AND variant."deletedAt" IS NULL
    ), ${buildCatalogStockCte(
      true,
      Prisma.sql`SELECT id FROM target_variants
        UNION SELECT recipe."componentVariantId" FROM target_variants
        JOIN "product_variant_components" recipe ON recipe."bundleVariantId" = target_variants.id`,
    )}, balances AS (
      SELECT q."campaignId", q."productId", q."limit",
        GREATEST(q."limit" - q."manualSold" - COALESCE(usage.units, 0), 0) AS remaining,
        product.status = 'ACTIVE' AND product."deletedAt" IS NULL
          AND COALESCE(variant."salePriceToman", product."salePriceToman", 0) <= 0 AS "invalidPrice",
        CASE WHEN product.status <> 'ACTIVE' OR product."deletedAt" IS NOT NULL THEN 0
          WHEN q."variantId" IS NULL THEN ${catalogProductStockSql}
          WHEN TRUE ${catalogActiveVariantCriteria} THEN ${catalogVariantStockSql}
          ELSE 0 END AS "sellableStock"
      FROM quotas q
      JOIN "products" product ON product.id = q."productId"
      LEFT JOIN "product_variants" variant ON variant.id = q."variantId"
      ${catalogVariantStockJoins}
      LEFT JOIN usage ON usage."quotaId" = q.id
    )
    SELECT signal.code, COUNT(DISTINCT b."productId") AS count,
      MIN(b."campaignId"::text) AS "offerId"
    FROM balances b
    CROSS JOIN LATERAL (VALUES
      ('STOCK_SHORTFALL', b.remaining > b."sellableStock"),
      ('INVALID_PRICE', b."invalidPrice"),
      ('QUOTA_EXHAUSTED', b.remaining = 0),
      ('QUOTA_LOW', b.remaining > 0 AND b.remaining * 100 <= b."limit"::bigint * ${threshold})
    ) signal(code, active)
    WHERE signal.active GROUP BY signal.code
  `;
  return rows.map(({ count, ...row }) => ({ ...row, count: Number(count) }));
}

export async function invalidSpecialPrices(tx: Tx, offers: SalesOffer[]) {
  const configured = offers.flatMap((offer) => {
    const policy =
      offer.promotion?.kind === 'FIXED_PRICE'
        ? readV2PricingPolicy(offer.promotion.v2PricingPolicy)
        : null;
    return policy ? [{ id: offer.id, policy }] : [];
  });
  const ids = [
    ...new Set(
      configured.flatMap(({ policy }) =>
        policy.specialPrices.flatMap(({ priceToman, productId }) =>
          priceToman === null ? [] : [productId],
        ),
      ),
    ),
  ];
  if (!ids.length) return null;
  const products = await tx.product.findMany({
    where: { id: { in: ids }, status: 'ACTIVE', deletedAt: null },
    select: campaignBasePriceSelect,
  });
  const byId = new Map(products.map((product) => [product.id, product]));
  const invalid = new Set<string>();
  let offerId: string | undefined;
  for (const { id, policy } of configured) {
    for (const entry of policy.specialPrices) {
      if (entry.priceToman === null) continue;
      const product = byId.get(entry.productId);
      if (!product) continue;
      const variants = product.variants;
      const variant = entry.variantId
        ? variants.find(({ id: variantId }) => variantId === entry.variantId)
        : variants.length === 1
          ? variants[0]
          : undefined;
      const { ordinaryToman, baseToman } = effectiveCampaignPrice(
        product,
        variant,
        variants.length,
      );
      if (
        (entry.variantId !== null && (!variant || variants.length === 1)) ||
        resolveV2SpecialPrice(
          { ...policy, specialPrices: [entry] },
          {
            productId: entry.productId,
            variantId: entry.variantId,
            activeVariantCount: variants.length,
            unitSalePriceToman: ordinaryToman,
            campaignBasePriceToman: baseToman,
          },
        ).status === 'INVALID'
      ) {
        invalid.add(entry.productId);
        offerId ??= id;
      }
    }
  }
  return invalid.size > 0 ? { count: invalid.size, offerId } : null;
}

export async function budgetHealth(tx: Tx, offers: SalesOffer[], threshold: number) {
  const limited = offers.filter(
    ({ promotion }) =>
      promotion && readV2PricingPolicy(promotion.v2PricingPolicy)?.limitBudget !== false,
  );
  const v2 = limited.filter(({ activityVersion }) => activityVersion === 2);
  const usage = v2.length
    ? await tx.campaignOfferCommitment.groupBy({
        by: ['campaignId'],
        where: {
          campaignId: { in: v2.map(({ id }) => id) },
          state: { in: offerCommitmentStates },
          fullyReversedAt: null,
        },
        _sum: {
          merchandiseDiscountToman: true,
          shippingDiscountToman: true,
          reversedMerchandiseToman: true,
          reversedShippingToman: true,
        },
      })
    : [];
  const totals = new Map(
    usage.map(({ campaignId, _sum }) => [
      campaignId,
      committedCampaignIncentives({ _sum }) -
        (_sum.reversedMerchandiseToman ?? 0) -
        (_sum.reversedShippingToman ?? 0),
    ]),
  );
  const exhausted: string[] = [];
  const low: string[] = [];
  for (const offer of limited) {
    const limit = discountBudget(offer);
    const committed =
      offer.activityVersion === 2
        ? (totals.get(offer.id) ?? 0)
        : committedCampaignIncentives(await promotionUsage(tx, offer.id));
    if (committed >= limit) exhausted.push(offer.id);
    else if (committed * 100 >= limit * threshold) low.push(offer.id);
  }
  return { exhausted, low };
}

export async function missingFestivalMedia(tx: Tx, campaign: Campaign, landing: CampaignLanding) {
  const published = activeFestivalPublication(landing.publication, campaign.revision);
  const placementIds =
    published?.placements ??
    (await tx.campaignPlacement.findMany({
      where: { campaignId: campaign.id },
      select: { mediaId: true, mobileMediaId: true, stillMediaId: true },
    }));
  const ids = [
    ...new Set(
      [
        published ? published.presentation.mediaId : campaign.mediaId,
        ...festivalDesignAssetIds(
          readFestivalDesign((published?.landing ?? landing).design)?.sections ?? [],
        ),
        ...placementIds.flatMap(({ mediaId, mobileMediaId, stillMediaId }) => [
          mediaId,
          mobileMediaId,
          stillMediaId,
        ]),
      ].filter((id): id is string => Boolean(id)),
    ),
  ];
  if (!ids.length) return 0;
  const available = await tx.media.count({
    where: {
      id: { in: ids },
      deletedAt: null,
      OR: [{ mimeType: { startsWith: 'image/' } }, { mimeType: { startsWith: 'video/' } }],
    },
  });
  return ids.length - available;
}
