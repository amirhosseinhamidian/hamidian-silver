import { Prisma, type Campaign } from '../../generated/prisma/client';
import {
  confirmedGrowthRefunds,
  growthReportPeriodSql,
} from '../growth-attribution/growth-revenue-events';
import { scopedCampaignOrders } from './campaign-order-scope';
import type { FestivalReportQuery } from './dto/festival-analytics.dto';

export function festivalReportScope(
  campaign: Campaign,
  query: FestivalReportQuery,
  members: Prisma.Sql,
) {
  const { id } = campaign;
  const { product, category, orderState } = query;
  const stateFilter =
    orderState === 'CONFIRMED'
      ? Prisma.sql`AND orders.confirmed`
      : orderState
        ? Prisma.sql`AND orders.state = ${orderState}`
        : Prisma.empty;
  const filtered = Boolean(product || category);
  const isFestival = campaign.kind === 'FESTIVAL';
  const scope = campaign.activityVersion !== 2 ? 'legacy' : isFestival ? 'festival' : 'offer';
  return Prisma.sql`
    WITH report_period AS MATERIALIZED (${growthReportPeriodSql(query)}),
    related_offers AS MATERIALIZED (
      SELECT id, "trackingId" FROM campaigns
      WHERE id = ${id}::uuid OR (${isFestival} AND "salesFestivalId" = ${id}::uuid AND "managementPurpose" = 'SALES' AND "activityVersion" = 2)
    ),
    tracking_ids AS MATERIALIZED (
      SELECT "trackingId" FROM related_offers
      UNION SELECT marketing."trackingId" FROM campaigns marketing
      WHERE marketing.kind = 'MARKETING'
        AND ((${isFestival} AND marketing."relatedFestivalId" = ${id}::uuid)
          OR marketing."relatedSalesCampaignId" IN (SELECT id FROM related_offers))
    ),
    refunds_in_period AS MATERIALIZED (
      SELECT refund.* FROM (${confirmedGrowthRefunds}) refund CROSS JOIN report_period period
      WHERE refund."confirmedAt" >= period.starts_at AND refund."confirmedAt" < period.ends_before
    ),
    returns_in_period AS MATERIALIZED (
      SELECT r.id, r."orderId", r."receivedAt" FROM order_returns r CROSS JOIN report_period period
      WHERE r.status = 'RECEIVED' AND r."receivedAt" >= period.starts_at AND r."receivedAt" < period.ends_before
    ),
    rewards_in_period AS MATERIALIZED (
      SELECT lot."orderId", lot.source, lot."grantedToman"
      FROM wallet_lots lot CROSS JOIN report_period period
      WHERE lot."createdAt" >= period.starts_at AND lot."createdAt" < period.ends_before
    ),
    activity_orders AS MATERIALIZED (
      SELECT id FROM orders CROSS JOIN report_period period WHERE "createdAt" >= period.starts_at AND "createdAt" < period.ends_before
      UNION SELECT id FROM orders CROSS JOIN report_period period WHERE "paidAt" >= period.starts_at AND "paidAt" < period.ends_before
      UNION SELECT "orderId" FROM refunds_in_period
      UNION SELECT "orderId" FROM returns_in_period
      UNION SELECT "orderId" FROM rewards_in_period
    ),
    published_members AS MATERIALIZED (${members}),
    member_orders AS MATERIALIZED (
      SELECT DISTINCT parent.id
      FROM activity_orders activity JOIN orders parent ON parent.id = activity.id
      JOIN order_items item ON item."orderId" = parent.id AND item."removedAt" IS NULL
      JOIN product_variants variant ON variant.id = item."variantId"
      JOIN published_members member ON member.id = variant."productId"
      WHERE parent."paidAt" IS NOT NULL AND parent."createdAt" >= member.starts AND parent."createdAt" < member.ends
    ),
    attributed_orders AS MATERIALIZED (
      SELECT attribution."orderId" AS id FROM order_attributions attribution
      JOIN tracking_ids identity ON identity."trackingId" = attribution."campaignId"
    ),
    classified AS (
      ${scopedCampaignOrders(campaign, scope, {
        members: Prisma.sql`SELECT id FROM member_orders`,
        attributed: Prisma.sql`SELECT id FROM attributed_orders`,
      })}
      SELECT * FROM classified
    ),
    candidates AS MATERIALIZED (
      SELECT orders.*, COALESCE(orders."paidAt", orders."createdAt") AS "occurredAt",
        parent."userId", parent."createdAt" AS "submittedAt", parent."merchandiseTotalToman" AS "wholeMerchandise",
        EXISTS (SELECT 1 FROM attributed_orders attributed WHERE attributed.id = orders.id) AS "attributed"
      FROM classified orders
      JOIN activity_orders activity ON activity.id = orders.id
      JOIN orders parent ON parent.id = orders.id
      WHERE TRUE ${stateFilter}
    ),
    original_commitments AS MATERIALIZED (
      SELECT commitment.*, quote.snapshot FROM candidates candidate
      JOIN campaign_offer_commitments commitment ON commitment."orderId" = candidate.id
      JOIN related_offers offer ON offer.id = commitment."campaignId"
      JOIN order_price_quotes quote ON quote."orderId" = candidate.id
      WHERE commitment.state = 'CAPTURED' OR (NOT candidate.confirmed AND commitment.state = 'RESERVED')
    ),
    offer_snapshots AS MATERIALIZED (
      SELECT commitment."orderId", commitment."campaignId", offer.contents
      FROM original_commitments commitment
      CROSS JOIN LATERAL jsonb_array_elements(
        CASE WHEN jsonb_typeof(commitment.snapshot #> '{offerPlan,offers}') = 'array'
          THEN commitment.snapshot #> '{offerPlan,offers}' ELSE '[]'::jsonb END
      ) AS offer(contents)
      WHERE offer.contents->>'campaignId' = commitment."campaignId"::text
    ),
    offer_units AS MATERIALIZED (
      SELECT offer."orderId", x."orderItemId" AS item_id, x.quantity,
        x."unitBaseToman" AS base, x."unitRegularToman" AS regular, x."discountToman" AS discount,
        FALSE AS shipping
      FROM offer_snapshots offer CROSS JOIN LATERAL jsonb_to_recordset(
        CASE WHEN jsonb_typeof(offer.contents->'items') = 'array' THEN offer.contents->'items' ELSE '[]'::jsonb END
      ) AS x("orderItemId" text, quantity integer, "unitBaseToman" integer, "unitRegularToman" integer, "discountToman" integer)
      WHERE x."discountToman" > 0 AND x.quantity > 0
      UNION ALL
      SELECT offer."orderId", x."orderItemId", x.quantity, x."unitBaseToman", x."unitRegularToman", 0, TRUE
      FROM offer_snapshots offer CROSS JOIN LATERAL jsonb_to_recordset(
        CASE WHEN jsonb_typeof(offer.contents->'shippingQualifiers') = 'array' THEN offer.contents->'shippingQualifiers' ELSE '[]'::jsonb END
      ) AS x("orderItemId" text, quantity integer, "unitBaseToman" integer, "unitRegularToman" integer)
      WHERE x.quantity > 0
    ),
    offer_lines AS MATERIALIZED (
      SELECT "orderId", item_id, GREATEST(
          COALESCE(SUM(quantity) FILTER (WHERE NOT shipping), 0),
          COALESCE(MAX(quantity) FILTER (WHERE shipping), 0)
        ) AS quantity,
        SUM(discount) AS discount,
        CASE WHEN BOOL_AND(base >= regular AND regular > 0 AND base IS NOT NULL AND regular IS NOT NULL)
          THEN SUM((base - regular)::bigint * quantity) FILTER (WHERE NOT shipping) END AS "merchandiseOrdinary",
        CASE WHEN BOOL_AND(base >= regular AND regular > 0 AND base IS NOT NULL AND regular IS NOT NULL)
          THEN MAX((base - regular)::bigint) FILTER (WHERE shipping) END AS "shippingOrdinary",
        COALESCE(SUM(quantity) FILTER (WHERE NOT shipping), 0) AS "merchandiseUnits"
      FROM offer_units GROUP BY "orderId", item_id
    ),
    item_scope AS MATERIALIZED (
      SELECT item.id, item."orderId", item.quantity,
        item."unitSalePriceToman"::bigint AS price, item."variantId", item."variantNameSnapshot", item."skuSnapshot",
        product.id AS "productId", item."productNameSnapshot" AS name, product.slug, product."brandId",
        EXISTS (SELECT 1 FROM published_members member WHERE member.id = product.id
          AND candidate."submittedAt" >= member.starts AND candidate."submittedAt" < member.ends) AS member,
        candidate."attributed",
        LEAST(item.quantity, COALESCE(offer.quantity,
          CASE WHEN quote."campaignId" = ${id}::uuid AND item."campaignIdSnapshot" = ${id}::uuid THEN item.quantity ELSE 0 END)) AS "offerQuantity",
        offer.discount,
        CASE WHEN offer."merchandiseUnits" > 0 AND offer."merchandiseOrdinary" IS NULL THEN NULL
          WHEN offer.quantity > offer."merchandiseUnits" AND offer."shippingOrdinary" IS NULL THEN NULL
          WHEN offer.quantity > 0 THEN COALESCE(offer."merchandiseOrdinary", 0) +
            GREATEST(0, offer.quantity - offer."merchandiseUnits") * COALESCE(offer."shippingOrdinary", 0)
        END AS "ordinaryDiscount",
        chosen_category.id AS "categoryId", chosen_category.name AS "categoryName", chosen_category.slug AS "categorySlug"
      FROM candidates candidate JOIN order_items item ON item."orderId" = candidate.id AND item."removedAt" IS NULL
      JOIN product_variants variant ON variant.id = item."variantId"
      JOIN products product ON product.id = variant."productId"
      LEFT JOIN order_price_quotes quote ON quote."orderId" = candidate.id
      LEFT JOIN offer_lines offer ON offer."orderId" = candidate.id AND offer.item_id = item.id::text
      LEFT JOIN LATERAL (
        SELECT taxonomy.id, taxonomy.name, taxonomy.slug
        FROM product_categories membership JOIN categories taxonomy ON taxonomy.id = membership."categoryId"
        WHERE membership."productId" = product.id
          ${category ? Prisma.sql`AND taxonomy.slug = ${category}` : Prisma.empty}
        ORDER BY membership."assignedAt", taxonomy.id
        LIMIT 1
      ) chosen_category ON TRUE
      WHERE TRUE
        ${product ? Prisma.sql`AND product.slug = ${product}` : Prisma.empty}
        ${category ? Prisma.sql`AND chosen_category.id IS NOT NULL` : Prisma.empty}
    ),
    related_items AS MATERIALIZED (
      SELECT item.*, CASE WHEN item.member OR item."attributed" THEN item.quantity ELSE item."offerQuantity" END AS "relatedQuantity"
      FROM item_scope item
      WHERE item.member OR item."attributed" OR item."offerQuantity" > 0
    ),
    matched_orders AS MATERIALIZED (
      SELECT orders.* FROM candidates orders
      WHERE ${!filtered} OR EXISTS (SELECT 1 FROM related_items item WHERE item."orderId" = orders.id)
    ),
    selected AS MATERIALIZED (
      SELECT orders.* FROM matched_orders orders CROSS JOIN report_period period
      WHERE orders."occurredAt" >= period.starts_at AND orders."occurredAt" < period.ends_before
    ),
    paid_orders AS MATERIALIZED (
      SELECT orders.*, COALESCE(finance."customerTotalToman", orders."amountToman") AS collected
      FROM selected orders
      LEFT JOIN order_finance_snapshots finance ON finance."orderId" = orders.id
      WHERE orders.confirmed
    ),
    sold_items AS MATERIALIZED (
      SELECT item.*, item."relatedQuantity" * item.price AS amount
      FROM related_items item JOIN paid_orders paid ON paid.id = item."orderId"
    )
  `;
}
