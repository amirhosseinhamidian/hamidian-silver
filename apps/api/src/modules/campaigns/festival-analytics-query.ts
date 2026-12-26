import { Prisma, type Campaign } from '../../generated/prisma/client';
import type { FestivalReportQuery } from './dto/festival-analytics.dto';
import { festivalAudience } from './festival-report-audience';
import { festivalFinance } from './festival-report-finance';
import { festivalReportScope } from './festival-report-scope';

function reportGroups(section: FestivalReportQuery['section']) {
  switch (section) {
    case 'variants':
      return Prisma.sql`
        SELECT "variantId"::text AS key, COALESCE(MAX("variantNameSnapshot"), MAX("skuSnapshot")) AS label,
          MAX(slug) AS slug, MAX("skuSnapshot") AS sku, COUNT(DISTINCT "orderId") AS orders,
          SUM("relatedQuantity") AS units, SUM(amount) AS "amountToman",
          CASE WHEN NOT BOOL_OR("offerQuantity" > 0 AND discount IS NULL)
            THEN COALESCE(SUM(discount), 0) END AS "extraDiscountToman"
        FROM sold_items GROUP BY "variantId"
      `;
    case 'categories':
      return Prisma.sql`SELECT * FROM category_groups`;
    case 'brands':
      return Prisma.sql`
        SELECT COALESCE(brand.id::text, '') AS key, COALESCE(brand.name, 'بدون برند') AS label,
          NULL::text AS slug, COUNT(DISTINCT item."orderId") AS orders, SUM(item."relatedQuantity") AS units,
          SUM(item.amount) AS "amountToman"
        FROM sold_items item LEFT JOIN brands brand ON brand.id = item."brandId"
        GROUP BY brand.id, brand.name
      `;
    case 'offers':
      return Prisma.sql`
        SELECT identity.key, identity.label,
          NULL::text AS slug, COUNT(DISTINCT discount."orderId") AS orders,
          NULL::bigint AS units,
          SUM(discount.merchandise::bigint + discount.shipping) AS "amountToman"
        FROM recorded_discounts discount JOIN campaigns offer ON offer.id = discount."campaignId"
        JOIN order_price_quotes quote ON quote."orderId" = discount."orderId"
        LEFT JOIN LATERAL (
          SELECT contents FROM offer_snapshots s
          WHERE s."orderId" = discount."orderId" AND s."campaignId" = discount."campaignId"
          LIMIT 1
        ) snapshot ON TRUE
        CROSS JOIN LATERAL (SELECT
          CASE WHEN offer."managementPurpose" = 'SALES'
            THEN offer.id::text || '/' || COALESCE(snapshot.contents->>'ruleVersion', '')
            ELSE COALESCE(quote.snapshot #>> '{rule,kind}', 'UNKNOWN') || '/' || COALESCE(quote.snapshot #>> '{rule,version}', '') END AS key,
          CASE WHEN offer."managementPurpose" = 'SALES' THEN COALESCE(snapshot.contents->>'name', offer.name)
            ELSE COALESCE(quote.snapshot #>> '{rule,kind}', 'UNKNOWN') END AS label
        ) identity GROUP BY identity.key, identity.label
      `;
    case 'sources':
      return Prisma.sql`SELECT * FROM source_groups`;
    case 'orders':
    case 'quotas':
    case 'adjustments':
      return Prisma.sql`SELECT * FROM product_groups WHERE FALSE`;
    default:
      return Prisma.sql`SELECT * FROM product_groups`;
  }
}

export function festivalAnalyticsQuery(
  campaign: Campaign,
  query: FestivalReportQuery,
  page: number,
  pageSize: number,
  members: Prisma.Sql,
) {
  const { category, product, orderState, section } = query;
  const direction = query.sort === 'asc' ? Prisma.sql`ASC` : Prisma.sql`DESC`;
  const metric =
    query.sortBy === 'amount'
      ? Prisma.sql`"amountToman"`
      : query.sortBy === 'discount' &&
          (!section || section === 'products' || section === 'variants' || section === 'categories')
        ? Prisma.sql`"extraDiscountToman"`
        : Prisma.sql`COALESCE(units, orders)`;
  const groupOrder = Prisma.sql`${metric} ${direction} NULLS LAST, key ASC`;
  const orderSort = Prisma.sql`"occurredAt" ${direction}, id ${direction}`;
  const filtered = Boolean(category || product || orderState);
  const limit = Prisma.sql`LIMIT ${pageSize + 1} OFFSET ${(page - 1) * pageSize}`;
  return Prisma.sql`
    ${festivalReportScope(campaign, query, members)}
    ${festivalFinance(Boolean(category || product), filtered)},
    product_groups AS (
      SELECT "productId"::text AS key, MAX(name) AS label, MAX(slug) AS slug,
        COUNT(DISTINCT "orderId") AS orders, SUM("relatedQuantity") AS units, SUM(amount) AS "amountToman",
        CASE WHEN NOT BOOL_OR("offerQuantity" > 0 AND discount IS NULL)
          THEN COALESCE(SUM(discount), 0) END AS "extraDiscountToman"
      FROM sold_items GROUP BY "productId"
    ),
    category_groups AS (
      SELECT COALESCE(item."categoryId"::text, '') AS key,
        COALESCE(item."categoryName", 'بدون دسته') AS label, item."categorySlug" AS slug,
        COUNT(DISTINCT item."orderId") AS orders, SUM(item."relatedQuantity") AS units,
        SUM(item.amount) AS "amountToman",
        CASE WHEN NOT BOOL_OR(item."offerQuantity" > 0 AND item.discount IS NULL)
          THEN COALESCE(SUM(item.discount), 0) END AS "extraDiscountToman"
      FROM sold_items item GROUP BY item."categoryId", item."categoryName", item."categorySlug"
    ),
    source_groups AS (
      SELECT jsonb_build_array(attribution.source, attribution.medium)::text AS key,
        concat_ws(' / ', attribution.source, attribution.medium) AS label, NULL::text AS slug,
        COUNT(*) AS orders, NULL::bigint AS units, SUM(paid.collected) AS "amountToman"
      FROM paid_orders paid JOIN order_attributions attribution ON attribution."orderId" = paid.id
      WHERE paid."attributed"
      GROUP BY attribution.source, attribution.medium
    ),
    ${reportCalendar(query)},
    ${festivalAudience(filtered)},
    group_candidates AS (${reportGroups(section)}),
    page_groups AS (
      SELECT * FROM group_candidates ORDER BY ${groupOrder} ${limit}
    ),
    order_page AS (
      SELECT selected.id, selected.number, selected."occurredAt", selected.state,
        paid.collected AS "collectedToman", paid."wholeMerchandise" AS "wholeMerchandiseToman",
        (SELECT COALESCE(SUM(item.amount), 0) FROM sold_items item WHERE item."orderId" = paid.id) AS "relatedMerchandiseToman"
      FROM selected LEFT JOIN paid_orders paid ON paid.id = selected.id
      WHERE ${section === 'orders'}
      ORDER BY ${orderSort} ${limit}
    ),
    adjustment_page AS (
      SELECT * FROM adjustments WHERE ${section === 'adjustments'}
      ORDER BY "occurredAt" ${direction}, id ${direction}, kind ${direction} ${limit}
    ),
    funnel AS (
      SELECT COUNT(DISTINCT "visitId") AS visits,
        COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'view_item_list') AS "listVisits",
        COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'view_item') AS "itemVisits",
        COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'add_to_cart') AS "cartVisits",
        COUNT(DISTINCT "visitId") FILTER (WHERE stage = 'begin_checkout') AS "checkoutVisits"
      FROM growth_funnel_events event
      JOIN campaign_link_identities identity ON identity.id = event."campaignId" AND identity.campaign = event.campaign
      CROSS JOIN report_period period
      WHERE ${!filtered} AND identity.id = ${campaign.trackingId}
        AND event."recordedAt" >= period.starts_at AND event."recordedAt" < period.ends_before
    ),
    sales_scopes AS (
      SELECT jsonb_build_object(
        'memberOrders', COUNT(DISTINCT "orderId") FILTER (WHERE member),
        'memberUnits', COALESCE(SUM(quantity) FILTER (WHERE member), 0),
        'memberMerchandiseToman', COALESCE(SUM(price * quantity) FILTER (WHERE member), 0),
        'offerOrders', ${
          category || product
            ? Prisma.sql`COUNT(DISTINCT "orderId") FILTER (WHERE "offerQuantity" > 0)`
            : Prisma.sql`(SELECT COUNT(DISTINCT "orderId") FROM recorded_discounts WHERE merchandise > 0 OR shipping > 0)`
        },
        'offerUnits', COALESCE(SUM("offerQuantity"), 0),
        'offerMerchandiseToman', COALESCE(SUM(price * "offerQuantity"), 0),
        'attributedOrders', (SELECT COUNT(*) FROM paid_orders WHERE "attributed"),
        'attributedMerchandiseToman', COALESCE(SUM(price * quantity) FILTER (WHERE "attributed"), 0),
        'relatedMerchandiseToman', COALESCE(SUM(amount), 0),
        'wholeOrderMerchandiseToman', (SELECT COALESCE(SUM("wholeMerchandise"::bigint), 0) FROM paid_orders)
      ) AS summary FROM sold_items
    )
    SELECT (SELECT COUNT(*) FROM selected) AS orders,
      (SELECT COUNT(*) FROM paid_orders) AS "confirmedOrders",
      (SELECT COALESCE(SUM("relatedQuantity"), 0)::bigint FROM sold_items) AS units,
      (SELECT COALESCE(SUM(collected), 0) FROM paid_orders) AS "collectedToman",
      (SELECT COALESCE(SUM(merchandise::bigint + shipping), 0) FROM recorded_discounts) AS "discountToman",
      (SELECT COUNT(*) FROM matched_orders CROSS JOIN report_period
        WHERE ("discountApplied" OR "attributed") AND "submittedAt" >= starts_at AND "submittedAt" < ends_before) AS "startedOrders",
      (SELECT COUNT(*) FROM matched_orders CROSS JOIN report_period
        WHERE ("discountApplied" OR "attributed") AND "submittedAt" >= starts_at AND "submittedAt" < ends_before AND "paidAt" < ends_before) AS "confirmedStarts",
      (SELECT summary FROM sales_scopes) AS breakdown,
      (SELECT summary FROM finance_totals) AS finance,
      ${dailyRows} AS daily,
      (SELECT to_jsonb(report_audience) FROM report_audience) AS audience,
      COALESCE((SELECT jsonb_agg(top ORDER BY units DESC, key) FROM
        (SELECT * FROM product_groups ORDER BY units DESC, key LIMIT 6) top), '[]'::jsonb) AS "topProducts",
      COALESCE((SELECT jsonb_agg(top ORDER BY units DESC, key) FROM
        (SELECT * FROM category_groups ORDER BY units DESC, key LIMIT 6) top), '[]'::jsonb) AS "topCategories",
      COALESCE((SELECT jsonb_agg(top ORDER BY orders DESC, key) FROM
        (SELECT * FROM source_groups ORDER BY orders DESC, key LIMIT 6) top), '[]'::jsonb) AS "topSources",
      COALESCE((SELECT jsonb_agg(page_groups ORDER BY ${groupOrder}) FROM page_groups), '[]'::jsonb) AS "groups",
      COALESCE((SELECT jsonb_agg(order_page ORDER BY ${orderSort}) FROM order_page), '[]'::jsonb) AS "orderItems",
      COALESCE((SELECT jsonb_agg(adjustment_page ORDER BY "occurredAt" ${direction}, id ${direction}, kind ${direction})
        FROM adjustment_page), '[]'::jsonb) AS adjustments,
      COALESCE((SELECT jsonb_agg(states ORDER BY state) FROM
        (SELECT state, COUNT(*) AS orders FROM selected GROUP BY state) states), '[]'::jsonb) AS states,
      (SELECT to_jsonb(funnel) FROM funnel WHERE visits > 0) AS funnel
  `;
}

function reportCalendar({ from, to }: FestivalReportQuery) {
  return Prisma.sql`
    paid_daily AS (
      SELECT ("paidAt" AT TIME ZONE 'Asia/Tehran')::date AS day,
        COUNT(*) AS "confirmedOrders", SUM(collected) AS "collectedToman"
      FROM paid_orders GROUP BY 1
    ),
    refund_daily AS (
      SELECT ("confirmedAt" AT TIME ZONE 'Asia/Tehran')::date AS day,
        SUM("amountToman"::bigint) AS "refundedToman"
      FROM report_refunds GROUP BY 1
    ),
    calendar AS (
      SELECT ${from}::date + i AS day FROM generate_series(0, ${to}::date - ${from}::date) d(i)
    )
  `;
}

const dailyRows = Prisma.sql`
  (SELECT jsonb_agg(jsonb_build_object('day', calendar.day::text,
        'confirmedOrders', COALESCE(paid."confirmedOrders", 0), 'collectedToman', COALESCE(paid."collectedToman", 0),
        'refundedToman', COALESCE(refund."refundedToman", 0)) ORDER BY calendar.day)
        FROM calendar LEFT JOIN paid_daily paid USING (day) LEFT JOIN refund_daily refund USING (day))
`;

export function festivalComparisonQuery(
  campaign: Campaign,
  query: FestivalReportQuery,
  members: Prisma.Sql,
) {
  return Prisma.sql`
    ${festivalReportScope(campaign, query, members)}
    ${festivalFinance(Boolean(query.product || query.category), true)},
    ${reportCalendar(query)}
    SELECT (SELECT COUNT(*) FROM paid_orders) AS "confirmedOrders",
      (SELECT COALESCE(SUM(collected), 0) FROM paid_orders) AS "collectedToman",
      (SELECT COALESCE(SUM("amountToman"::bigint), 0) FROM report_refunds) AS "refundedToman",
      (SELECT COALESCE(SUM(merchandise::bigint + shipping), 0) FROM recorded_discounts) AS "discountToman",
      ${dailyRows} AS daily
  `;
}
