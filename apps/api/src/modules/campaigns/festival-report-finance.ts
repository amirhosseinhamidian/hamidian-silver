import { Prisma } from '../../generated/prisma/client';

export function festivalFinance(catalogFiltered: boolean, disallowAdCost: boolean) {
  return Prisma.sql`
    , report_refunds AS MATERIALIZED (
      SELECT refund.*, orders.number FROM refunds_in_period refund
      JOIN matched_orders orders ON orders.id = refund."orderId"
      WHERE orders.confirmed
    ),
    report_returns AS MATERIALIZED (
      SELECT returned.*, orders.number, SUM(
        CASE WHEN item.member OR item."attributed" THEN line.quantity
          ELSE LEAST(line.quantity, GREATEST(0, item."offerQuantity" - previous.units)) END
      )::bigint AS units
      FROM returns_in_period returned
      JOIN matched_orders orders ON orders.id = returned."orderId"
      JOIN order_return_items line ON line."returnId" = returned.id
      JOIN related_items item ON item.id = line."orderItemId" AND item."orderId" = returned."orderId"
      CROSS JOIN LATERAL (
        SELECT COALESCE(SUM(prior.quantity), 0) AS units
        FROM order_return_items prior JOIN order_returns event ON event.id = prior."returnId"
        WHERE prior."orderItemId" = line."orderItemId" AND event.status = 'RECEIVED'
          AND (event."receivedAt", event.id) < (returned."receivedAt", returned.id)
      ) previous
      WHERE orders.confirmed
      GROUP BY returned.id, returned."orderId", returned."receivedAt", orders.number
    ),
    report_rewards AS (
      SELECT reward.source, SUM(reward."grantedToman"::bigint) AS amount
      FROM rewards_in_period reward JOIN matched_orders orders ON orders.id = reward."orderId"
      WHERE orders.confirmed
      GROUP BY reward.source
    ),
    recorded_discounts AS MATERIALIZED (
      SELECT commitment."orderId", commitment."campaignId",
        commitment."merchandiseDiscountToman" AS merchandise, commitment."shippingDiscountToman" AS shipping
      FROM original_commitments commitment JOIN paid_orders paid ON paid.id = commitment."orderId"
      UNION ALL
      SELECT quote."orderId", quote."campaignId",
        CASE WHEN EXISTS (
          SELECT 1 FROM order_items item JOIN order_item_replacements revision ON revision."orderItemId" = item.id
          WHERE item."orderId" = quote."orderId" AND revision.kind IN ('REMOVAL', 'REPLACEMENT')
            AND revision."before" ? 'discountToman'
        ) THEN parent."discountTotalToman" - parent."referralDiscountToman"
        ELSE quote."merchandiseDiscountToman" END, quote."shippingDiscountToman"
      FROM paid_orders paid JOIN order_price_quotes quote ON quote."orderId" = paid.id
      JOIN orders parent ON parent.id = paid.id
      JOIN related_offers offer ON offer.id = quote."campaignId"
      WHERE NOT EXISTS (SELECT 1 FROM original_commitments commitment
        WHERE commitment."orderId" = quote."orderId" AND commitment."campaignId" = quote."campaignId")
    ),
    paid_finance AS (
      SELECT
        COALESCE(SUM(parent."walletAppliedToman"::bigint), 0) AS wallet,
        COALESCE(SUM(parent."referralDiscountToman"::bigint), 0) AS referral,
        CASE WHEN BOOL_AND(snapshot."orderId" IS NOT NULL AND NOT EXISTS (
          SELECT 1 FROM order_items item WHERE item."orderId" = paid.id AND item."removedAt" IS NULL
            AND (item."unitSupplierPriceToman" IS NULL OR item."supplierIdSnapshot" IS NULL
              OR NULLIF(BTRIM(item."supplierNameSnapshot"), '') IS NULL)
        )) THEN SUM(snapshot."grossMarginBeforeServiceCostsToman"::bigint) END AS margin
      FROM paid_orders paid JOIN orders parent ON parent.id = paid.id
      LEFT JOIN order_finance_snapshots snapshot ON snapshot."orderId" = paid.id
    ),
    finance_totals AS (
      SELECT jsonb_build_object(
        'ordinaryDiscountToman', CASE
          WHEN EXISTS (SELECT 1 FROM sold_items WHERE "offerQuantity" > 0 AND "ordinaryDiscount" IS NULL)
            OR EXISTS (SELECT 1 FROM recorded_discounts d
              WHERE (d.merchandise > 0 OR d.shipping > 0)
                AND NOT EXISTS (SELECT 1 FROM offer_snapshots o
                  WHERE o."orderId" = d."orderId" AND o."campaignId" = d."campaignId"))
          THEN NULL ELSE (SELECT COALESCE(SUM("ordinaryDiscount"), 0) FROM sold_items) END,
        'extraMerchandiseDiscountToman', ${
          catalogFiltered
            ? Prisma.sql`(
          SELECT CASE WHEN EXISTS (SELECT 1 FROM sold_items WHERE "offerQuantity" > 0 AND discount IS NULL)
            THEN NULL ELSE COALESCE(SUM(discount), 0) END FROM sold_items
        )`
            : Prisma.sql`(SELECT COALESCE(SUM(merchandise::bigint), 0) FROM recorded_discounts)`
        },
        'shippingDiscountToman', (SELECT COALESCE(SUM(shipping::bigint), 0) FROM recorded_discounts),
        'walletAppliedToman', finance.wallet,
        'referralDiscountToman', finance.referral,
        'purchaseRewardIssuedToman', COALESCE((SELECT amount FROM report_rewards WHERE source = 'PURCHASE'), 0),
        'referralRewardIssuedToman', COALESCE((SELECT amount FROM report_rewards WHERE source = 'REFERRAL'), 0),
        'advertisingCostToman', ${
          disallowAdCost
            ? Prisma.sql`NULL`
            : Prisma.sql`(
          SELECT SUM(cost."amountToman"::bigint) FROM growth_campaign_costs cost
          JOIN tracking_ids identity ON identity."trackingId" = cost."campaignId"
          CROSS JOIN report_period period
          WHERE cost.day >= (period.starts_at AT TIME ZONE 'Asia/Tehran')::date
            AND cost.day < (period.ends_before AT TIME ZONE 'Asia/Tehran')::date
        )`
        },
        'grossMarginBeforeServiceCostsToman', finance.margin,
        'refundedToman', (SELECT COALESCE(SUM("amountToman"::bigint), 0) FROM report_refunds),
        'returnedUnits', (SELECT COALESCE(SUM(units), 0) FROM report_returns)
      ) AS summary FROM paid_finance finance
    ),
    adjustments AS (
      SELECT refund.id, refund."orderId", refund.number, refund."confirmedAt" AS "occurredAt",
        'REFUND' AS kind, refund."amountToman", NULL::bigint AS units
      FROM report_refunds refund
      UNION ALL
      SELECT returned.id, returned."orderId", returned.number, returned."receivedAt",
        'RETURN', NULL::integer, returned.units
      FROM report_returns returned
    )
  `;
}
