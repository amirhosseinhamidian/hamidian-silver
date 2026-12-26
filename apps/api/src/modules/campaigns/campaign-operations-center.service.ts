import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Prisma, type Campaign, type CampaignLanding } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { buildCatalogStockCte, catalogProductStockSql } from '../catalog/catalog-variant-filter';
import { CatalogService } from '../catalog/catalog.service';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { confirmedCampaignDiscountSums } from '../growth-attribution/growth-campaign-performance-query';
import { confirmedGrowthOrders } from '../growth-attribution/growth-revenue-events';
import { readCampaignProducts } from './campaign-collection';
import {
  budgetHealth,
  invalidSpecialPrices,
  missingFestivalMedia,
  quotaHealth,
} from './campaign-operations-health';
import { scopedCampaignOrders } from './campaign-order-scope';
import { CampaignLandingsService } from './campaign-landings.service';
import {
  campaignQuotaTotals,
  quotaCounts,
  quotaStockByTarget,
  quotaTargetKey,
  quotaUsage,
} from './campaign-quota';
import type {
  CampaignOperationsCenterDto,
  CampaignOperationsQueryDto,
  CampaignOrderCountsDto,
  CampaignOrderOperationDto,
} from './dto/campaign-operations-center.dto';
import type {
  CampaignHealthAlertDto,
  CampaignHealthQueryDto,
  CampaignOperationsHealthDto,
} from './dto/campaign-operations-health.dto';

const pageSize = 25;
const variantPreviewSize = 5;
type OrderRow = Omit<CampaignOrderOperationDto, 'createdAt'> & { createdAt: Date };
type CountRow = { [Key in keyof CampaignOrderCountsDto]: bigint };

function asInteger(value: bigint) {
  const result = Number(value);
  if (!Number.isSafeInteger(result))
    throw new ServiceUnavailableException('Campaign metrics exceed the supported range.');
  return result;
}

function operationalOrders(campaign: Campaign) {
  const source =
    campaign.activityVersion !== 2 ? 'legacy' : campaign.kind === 'FESTIVAL' ? 'festival' : 'offer';
  return scopedCampaignOrders(campaign, source);
}

async function quotaPageSelector(
  tx: Prisma.TransactionClient,
  campaignId: string | string[],
  page: number | undefined,
  {
    sort,
    size = pageSize,
    product,
    category,
  }: { product?: string; category?: string; sort?: 'asc' | 'desc'; size?: number },
): Promise<{
  selector: Omit<Prisma.CampaignQuotaFindManyArgs, 'select' | 'include' | 'omit'>;
  ids?: string[];
}> {
  const offset = ((page ?? 1) - 1) * size;
  const campaignIds = typeof campaignId === 'string' ? [campaignId] : campaignId;
  const orderBy = [
    { campaignId: 'asc' },
    { productId: 'asc' },
    { variantId: 'asc' },
    { id: 'asc' },
  ] satisfies Prisma.CampaignQuotaOrderByWithRelationInput[];
  if (!sort || !page || !campaignIds.length) {
    return {
      selector: {
        where: {
          campaignId: { in: campaignIds },
          ...(product || category
            ? {
                product: {
                  slug: product,
                  ...(category ? { categories: { some: { category: { slug: category } } } } : {}),
                },
              }
            : {}),
        },
        orderBy,
        skip: offset,
        take: size + 1,
      },
    };
  }
  const direction = sort === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT q.id FROM campaign_quotas q
    ${product ? Prisma.sql`JOIN products p ON p.id = q."productId" AND p.slug = ${product}` : Prisma.empty}
    LEFT JOIN LATERAL (
      SELECT SUM(allocation.quantity::bigint - allocation."returnedQuantity") AS used
      FROM campaign_quota_allocations allocation
      WHERE allocation."quotaId" = q.id AND allocation.state IN ('RESERVED', 'CAPTURED')
    ) allocation ON TRUE
    WHERE q."campaignId" IN (${Prisma.join(campaignIds.map((id) => Prisma.sql`${id}::uuid`))})
    ${
      category
        ? Prisma.sql`AND EXISTS (
      SELECT 1 FROM product_categories binding JOIN categories c ON c.id = binding."categoryId"
      WHERE binding."productId" = q."productId" AND c.slug = ${category}
    )`
        : Prisma.empty
    }
    ORDER BY GREATEST(0, q.limit::bigint - q."manualSold" - COALESCE(allocation.used, 0)) ${direction}, q.id
    LIMIT ${size + 1} OFFSET ${offset}
  `;
  const ids = rows.map(({ id }) => id);
  return { selector: { where: { id: { in: ids } } }, ids };
}

@Injectable()
export class CampaignOperationsCenterService {
  constructor(
    private readonly db: PrismaService,
    private readonly catalog: CatalogService,
    private readonly landings: CampaignLandingsService,
    private readonly mediaUrls: PublicMediaUrlService,
  ) {}

  async readHealth(
    campaignId: string,
    query: CampaignHealthQueryDto,
    canReadBudget: boolean,
    now = new Date(),
  ): Promise<CampaignOperationsHealthDto> {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({
          where: { id: campaignId },
          include: { landing: true, promotion: true },
        });
        if (!campaign) throw new NotFoundException('Campaign not found.');

        const current = !campaign.archivedAt && campaign.endsAt > now;
        const active = current && campaign.status === 'ACTIVE' && campaign.startsAt <= now;
        const liveOffer = current && ['SCHEDULED', 'ACTIVE', 'PAUSED'].includes(campaign.status);
        const isFestival = campaign.kind === 'FESTIVAL';
        const linked = isFestival && campaign.activityVersion === 2;
        const offers =
          linked && liveOffer
            ? await tx.campaign.findMany({
                where: {
                  salesFestivalId: campaignId,
                  managementPurpose: 'SALES',
                  activityVersion: 2,
                  archivedAt: null,
                  endsAt: { gt: now },
                  status: { in: ['SCHEDULED', 'ACTIVE', 'PAUSED'] },
                },
                include: { promotion: true },
                orderBy: { id: 'asc' },
              })
            : liveOffer && !linked
              ? [campaign]
              : [];
        const counts = await this.orderCounts(tx, operationalOrders(campaign), now);
        const alerts: CampaignHealthAlertDto[] = [];
        function add(
          code: CampaignHealthAlertDto['code'],
          severity: CampaignHealthAlertDto['severity'],
          count: number,
          detail?: Pick<CampaignHealthAlertDto, 'eventAt' | 'offerId'>,
        ) {
          if (count > 0) alerts.push({ code, severity, count, ...detail });
        }

        add('RECONCILIATION', 'CRITICAL', counts.reconciliation);
        add('OVERDUE_RESERVATION', 'CRITICAL', counts.overdueReservations);
        add('RECEIPT_REVIEW', 'BUSINESS', counts.awaitingReceipt);
        add('RECEIPT_REJECTED', 'BUSINESS', counts.rejectedReceipt);
        add('PAYMENT_FAILED', 'BUSINESS', counts.paymentFailed);

        if (
          (isFestival || campaign.landing) &&
          current &&
          ['ACTIVE', 'PAUSED', 'SCHEDULED', 'APPROVED'].includes(campaign.status)
        ) {
          const blocked = await this.publicationBlock(tx, campaign);
          const publication =
            active && campaign.landing
              ? isFestival
                ? (
                    await this.landings.operationsVisibility(
                      tx,
                      campaign,
                      campaign.landing,
                      now,
                      false,
                    )
                  ).publication
                : await this.publication(tx, campaign, campaign.landing, now)
              : null;
          if (blocked || !campaign.landing || (publication && publication !== 'LIVE'))
            add('PUBLICATION', 'CRITICAL', 1, { eventAt: blocked?.recordedAt.toISOString() });
          if (campaign.landing)
            add(
              'MISSING_MEDIA',
              'BUSINESS',
              await missingFestivalMedia(tx, campaign, campaign.landing),
            );
        }

        for (const { code, count, offerId } of await quotaHealth(
          tx,
          offers.map(({ id }) => id),
          query.quotaPercent,
        )) {
          const severity =
            code === 'INVALID_PRICE' || code === 'QUOTA_EXHAUSTED' ? 'CRITICAL' : 'BUSINESS';
          add(code, severity, count, { offerId: linked ? offerId : undefined });
        }
        const specialPrice = await invalidSpecialPrices(tx, offers);
        if (specialPrice)
          add('INVALID_SPECIAL_PRICE', 'CRITICAL', specialPrice.count, {
            offerId: linked ? specialPrice.offerId : undefined,
          });
        if (canReadBudget) {
          const { exhausted, low } = await budgetHealth(tx, offers, query.budgetPercent);
          add('BUDGET_EXHAUSTED', 'CRITICAL', exhausted.length, {
            offerId: linked ? exhausted[0] : undefined,
          });
          add('BUDGET_LOW', 'BUSINESS', low.length, { offerId: linked ? low[0] : undefined });
        }
        if (active && +campaign.endsAt - +now <= 24 * 60 * 60_000)
          add('ENDING_SOON', 'INFO', 1, { eventAt: campaign.endsAt.toISOString() });

        const priority = { CRITICAL: 0, BUSINESS: 1, INFO: 2 };
        return {
          checkedAt: now.toISOString(),
          canReadBudget,
          alerts: alerts.sort(
            (a, b) => priority[a.severity] - priority[b.severity] || a.code.localeCompare(b.code),
          ),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 10_000 },
    );
  }

  async read(
    campaignId: string,
    query: CampaignOperationsQueryDto,
    includeFinance: boolean,
    now = new Date(),
  ): Promise<CampaignOperationsCenterDto> {
    return this.db.$transaction(
      async (tx) => {
        const campaign = await tx.campaign.findUnique({
          where: { id: campaignId },
          include: { landing: true, promotion: { select: { campaignId: true } } },
        });
        if (!campaign) throw new NotFoundException('Campaign not found.');

        const orderPage = query.orderPage ?? 1;
        const quotaPage = query.quotaPage ?? 1;
        const orders = await this.orders(tx, campaign, orderPage, query, now);
        const quotas = await this.readQuotas(tx, campaignId, quotaPage);
        const finance = includeFinance ? await this.finance(tx, campaign) : null;
        const landing = campaign.managementPurpose === 'SALES' ? null : campaign.landing;
        const status =
          campaign.kind === 'FESTIVAL'
            ? await this.festivalStatus(tx, campaign, landing, now)
            : {
                publication: await this.publication(tx, campaign, landing, now),
                festival: null,
              };

        return {
          ...orders,
          ...quotas,
          orderPage,
          quotaPage,
          finance,
          salesRuleConfigured: campaign.promotion !== null,
          ...status,
          landingSlug: landing?.slug ?? null,
          checkedAt: now.toISOString(),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 10_000 },
    );
  }

  private overdue(now: Date) {
    return Prisma.sql`"waitingForPayment" AND "reservationExpiresAt" <= ${now}`;
  }

  private async orderCounts(tx: Prisma.TransactionClient, scope: Prisma.Sql, now: Date) {
    const [counts] = await tx.$queryRaw<CountRow[]>`
        ${scope}
        SELECT COUNT(*) AS registered,
          COUNT(*) FILTER (WHERE confirmed) AS confirmed,
          COUNT(*) FILTER (WHERE state = 'RECEIPT_REVIEW') AS "awaitingReceipt",
          COUNT(*) FILTER (WHERE state = 'RECEIPT_REJECTED') AS "rejectedReceipt",
          COUNT(*) FILTER (WHERE state = 'PENDING') AS pending,
          COUNT(*) FILTER (WHERE state = 'PAYMENT_FAILED') AS "paymentFailed",
          COUNT(*) FILTER (WHERE state = 'RECONCILIATION') AS reconciliation,
          COUNT(*) FILTER (WHERE state = 'CANCELLED') AS cancelled,
          COUNT(*) FILTER (WHERE state = 'EXPIRED') AS expired,
          COUNT(*) FILTER (WHERE ${this.overdue(now)}) AS "overdueReservations"
        FROM classified
      `;
    return {
      registered: asInteger(counts.registered),
      confirmed: asInteger(counts.confirmed),
      awaitingReceipt: asInteger(counts.awaitingReceipt),
      rejectedReceipt: asInteger(counts.rejectedReceipt),
      pending: asInteger(counts.pending),
      paymentFailed: asInteger(counts.paymentFailed),
      reconciliation: asInteger(counts.reconciliation),
      cancelled: asInteger(counts.cancelled),
      expired: asInteger(counts.expired),
      overdueReservations: asInteger(counts.overdueReservations),
    };
  }

  private async orders(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    page: number,
    { orderState: state, orderSort }: CampaignOperationsQueryDto,
    now: Date,
  ) {
    const scope = operationalOrders(campaign);
    const sort = orderSort === 'oldest' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
    const orders = await this.orderCounts(tx, scope, now);
    const rows = await tx.$queryRaw<OrderRow[]>`
        ${scope}
        SELECT id, number, "createdAt", state, "discountApplied" FROM classified
        ${
          state === 'CONFIRMED'
            ? Prisma.sql`WHERE confirmed`
            : state === 'OVERDUE_RESERVATION'
              ? Prisma.sql`WHERE ${this.overdue(now)}`
              : state
                ? Prisma.sql`WHERE state = ${state}`
                : Prisma.empty
        }
        ORDER BY "createdAt" ${sort}, id ${sort}
        LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}
      `;
    return {
      orders,
      hasMoreOrders: rows.length > pageSize,
      orderItems: rows
        .slice(0, pageSize)
        .map(({ createdAt, ...row }) => ({ ...row, createdAt: createdAt.toISOString() })),
    };
  }

  async readQuotas(
    tx: Prisma.TransactionClient,
    campaignId: string | string[],
    page?: number,
    options: { product?: string; category?: string; sort?: 'asc' | 'desc'; size?: number } = {},
  ) {
    const { selector, ids } = await quotaPageSelector(tx, campaignId, page, options);
    const size = options.size ?? pageSize;
    const rows =
      page === undefined
        ? []
        : await tx.campaignQuota.findMany({
            ...selector,
            select: {
              id: true,
              campaignId: true,
              campaign: { select: { managementPurpose: true, name: true } },
              productId: true,
              variantId: true,
              variant: { select: { sku: true, name: true, salePriceToman: true } },
              limit: true,
              manualSold: true,
              revision: true,
              product: {
                select: {
                  slug: true,
                  name: true,
                  status: true,
                  deletedAt: true,
                  salePriceToman: true,
                  media: {
                    where: { media: { deletedAt: null, mimeType: { startsWith: 'image/' } } },
                    orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { mediaId: 'asc' }],
                    take: 1,
                    select: { media: { select: { storageKey: true } } },
                  },
                  variants: {
                    where: { deletedAt: null, isActive: true },
                    orderBy: { sku: 'asc' },
                    take: variantPreviewSize + 1,
                    select: { sku: true, name: true, salePriceToman: true },
                  },
                },
              },
            },
          });
    const quota = await campaignQuotaTotals(tx, campaignId);

    const rowsById = new Map(rows.map((row) => [row.id, row]));
    const ordered = ids
      ? ids.flatMap((id) => {
          const row = rowsById.get(id);
          return row ? [row] : [];
        })
      : rows;
    const items = ordered.slice(0, size);
    const usage = await quotaUsage(
      tx,
      items.map(({ id }) => id),
    );
    const stock = await quotaStockByTarget(
      tx,
      items.map(({ productId }) => productId),
    );
    return {
      quota,
      hasMoreQuotas: rows.length > size,
      quotaItems: items.map((row) => {
        const counts = quotaCounts(row, usage);
        const sellableStock = stock.get(quotaTargetKey(row)) ?? 0;
        const { product } = row;
        const image = product.media[0]?.media;
        return {
          ...(row.campaign.managementPurpose === 'SALES'
            ? {
                offerId: row.campaignId,
                offerName: row.campaign.name,
              }
            : {}),
          slug: product.slug,
          name: product.name,
          productStatus: product.deletedAt ? ('DELETED' as const) : product.status,
          defaultPriceToman: row.variant?.salePriceToman ?? product.salePriceToman,
          imageUrl: image ? this.mediaUrls.resolve(image.storageKey) : null,
          variants: (row.variant
            ? [row.variant]
            : product.variants.slice(0, variantPreviewSize)
          ).map((variant) => ({
            sku: variant.sku,
            name: variant.name,
            priceToman: variant.salePriceToman ?? product.salePriceToman,
          })),
          hasMoreVariants: !row.variant && product.variants.length > variantPreviewSize,
          productId: row.productId,
          ...(row.variantId ? { variantId: row.variantId } : {}),
          revision: row.revision,
          ...counts,
          sellableStock,
          stockShortfall: Math.max(0, counts.remaining - sellableStock),
        };
      }),
    };
  }

  private async finance(tx: Prisma.TransactionClient, campaign: Campaign) {
    const source =
      campaign.activityVersion === 2
        ? Prisma.sql`"campaign_offer_commitments" quote`
        : Prisma.sql`"order_price_quotes" quote`;
    const [amounts] = await tx.$queryRaw<
      Array<{ merchandiseDiscountToman: bigint; shippingDiscountToman: bigint }>
    >`
      WITH confirmed_orders AS NOT MATERIALIZED (${confirmedGrowthOrders})
      SELECT ${confirmedCampaignDiscountSums}
      FROM ${source}
      JOIN confirmed_orders paid ON paid.id = quote."orderId"
      WHERE quote."campaignId" = ${campaign.id}::uuid
        ${campaign.activityVersion === 2 ? Prisma.sql`AND quote.state = 'CAPTURED'` : Prisma.empty}
    `;
    return {
      confirmedMerchandiseDiscountToman: asInteger(amounts.merchandiseDiscountToman),
      confirmedShippingDiscountToman: asInteger(amounts.shippingDiscountToman),
    };
  }

  private publicationBlock(tx: Prisma.TransactionClient, campaign: Campaign) {
    return campaign.status === 'PAUSED'
      ? tx.campaignRevision.findFirst({
          where: {
            campaignId: campaign.id,
            version: campaign.revision,
            action: 'PUBLICATION_BLOCKED',
          },
          select: { snapshot: true, recordedAt: true },
        })
      : null;
  }

  private async festivalStatus(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding | null,
    now: Date,
  ) {
    const { publication, ...visibility } = landing
      ? await this.landings.operationsVisibility(tx, campaign, landing, now)
      : {
          publication: 'NO_LANDING' as const,
          version: null,
          navigation: false,
          announcement: false,
        };
    const blocked = await this.publicationBlock(tx, campaign);
    const snapshot = blocked?.snapshot;
    const reason =
      snapshot && typeof snapshot === 'object' && !Array.isArray(snapshot)
        ? snapshot.publicationError
        : null;
    const [health] = await tx.$queryRaw<
      { stockShortfallProducts: bigint; missingDefaultPriceProducts: bigint }[]
    >`
      WITH quotas AS MATERIALIZED (
        SELECT id, "productId", "limit", "manualSold"
        FROM "campaign_quotas" WHERE "campaignId" = ${campaign.id}::uuid
      ), usage AS (
        SELECT a."quotaId", SUM(a.quantity - a."returnedQuantity") AS units
        FROM quotas q JOIN "campaign_quota_allocations" a ON a."quotaId" = q.id
        WHERE a.state IN ('RESERVED', 'CAPTURED')
        GROUP BY a."quotaId"
      ), variants AS MATERIALIZED (
        SELECT v.id FROM quotas q JOIN "product_variants" v ON v."productId" = q."productId"
        WHERE v."isActive" AND v."deletedAt" IS NULL
      ), ${buildCatalogStockCte(
        true,
        Prisma.sql`SELECT id FROM variants UNION
          SELECT recipe."componentVariantId" FROM variants v
          JOIN "product_variant_components" recipe ON recipe."bundleVariantId" = v.id`,
      )}
      SELECT COUNT(*) FILTER (
        WHERE q."limit" - q."manualSold" - COALESCE(usage.units, 0) >
          CASE WHEN product.status = 'ACTIVE' AND product."deletedAt" IS NULL
            THEN ${catalogProductStockSql} ELSE 0 END
      ) AS "stockShortfallProducts",
      COUNT(*) FILTER (
        WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL
          AND COALESCE(product."salePriceToman", 0) <= 0
      ) AS "missingDefaultPriceProducts"
      FROM quotas q
      JOIN "products" product ON product.id = q."productId"
      LEFT JOIN usage ON usage."quotaId" = q.id
    `;
    return {
      publication,
      festival: {
        ...visibility,
        publicationError: typeof reason === 'string' ? reason : null,
        stockShortfallProducts: asInteger(health.stockShortfallProducts),
        missingDefaultPriceProducts: asInteger(health.missingDefaultPriceProducts),
      },
    };
  }

  private async publication(
    tx: Prisma.TransactionClient,
    campaign: Campaign,
    landing: CampaignLanding | null,
    now: Date,
  ) {
    if (!landing) return 'NO_LANDING' as const;
    if (campaign.status !== 'ACTIVE' || campaign.startsAt > now || campaign.endsAt <= now)
      return 'INACTIVE' as const;
    try {
      const { total } = await readCampaignProducts(this.catalog, tx, campaign, landing, 1, 0);
      return total > 0 ? ('LIVE' as const) : ('EMPTY' as const);
    } catch (error) {
      if (error instanceof BadRequestException) return 'UNKNOWN' as const;
      throw error;
    }
  }
}
