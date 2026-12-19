import { Prisma } from '../../generated/prisma/client';
import { confirmedGrowthOrders } from '../growth-attribution/growth-revenue-events';

export function festivalAudience(filtered: boolean) {
  return Prisma.sql`
    buyer_first AS MATERIALIZED (
      SELECT buyers."userId", first.id
      FROM (SELECT DISTINCT "userId" FROM paid_orders) buyers
      CROSS JOIN LATERAL (
        SELECT historical.id FROM (${confirmedGrowthOrders}) historical
        WHERE historical."userId" = buyers."userId"
        ORDER BY historical."paidAt", historical.id LIMIT 1
      ) first
    ),
    buyer_totals AS (
      SELECT COUNT(*) FILTER (WHERE paid.id IS NOT NULL) AS new,
        COUNT(*) FILTER (WHERE paid.id IS NULL) AS returning
      FROM buyer_first first LEFT JOIN paid_orders paid ON paid.id = first.id
    ), ${
      filtered
        ? Prisma.empty
        : Prisma.sql`
    ad_costs AS MATERIALIZED (
      SELECT cost."campaignId", cost.source, cost.medium, SUM(cost."amountToman"::bigint) AS amount
      FROM growth_campaign_costs cost
      JOIN tracking_ids identity ON identity."trackingId" = cost."campaignId"
      CROSS JOIN report_period period
      WHERE cost.day >= (period.starts_at AT TIME ZONE 'Asia/Tehran')::date
        AND cost.day < (period.ends_before AT TIME ZONE 'Asia/Tehran')::date
      GROUP BY cost."campaignId", cost.source, cost.medium
    ),
    ad_events AS (
      SELECT paid.id AS "orderId", paid.collected::bigint AS amount, TRUE AS purchase,
        first.id IS NOT NULL AS "newBuyer"
      FROM paid_orders paid LEFT JOIN buyer_first first ON first.id = paid.id
      WHERE paid.attributed
      UNION ALL
      SELECT refund."orderId", -refund."amountToman"::bigint, FALSE, FALSE
      FROM report_refunds refund
    ),
    ad_totals AS (
      SELECT COUNT(*) FILTER (WHERE event.purchase AND cost.amount > 0) AS purchases,
        COUNT(*) FILTER (WHERE event."newBuyer" AND cost.amount > 0) AS new,
        SUM(event.amount) FILTER (WHERE cost.amount > 0) AS net,
        BOOL_AND(cost.amount > 0 AND cost.amount IS NOT NULL) AS covered
      FROM ad_events event
      JOIN order_attributions attribution ON attribution."orderId" = event."orderId"
      JOIN tracking_ids identity ON identity."trackingId" = attribution."campaignId"
      LEFT JOIN ad_costs cost ON (cost."campaignId", cost.source, cost.medium) =
        (attribution."campaignId", attribution.source, attribution.medium)
    ),
    `
    }
    report_audience AS (
      SELECT buyer_totals.new AS "newCustomers", buyer_totals.returning AS "returningCustomers",
        ${
          filtered
            ? Prisma.sql`NULL AS spend, NULL AS net, NULL AS "adNew"`
            : Prisma.sql`
        CASE WHEN ad_totals.covered AND ad_totals.purchases > 0
          THEN (SELECT SUM(amount) FROM ad_costs) END AS spend,
        ad_totals.net, ad_totals.new AS "adNew"`
        }
      FROM buyer_totals ${filtered ? Prisma.empty : Prisma.sql`CROSS JOIN ad_totals`}
    )
  `;
}
