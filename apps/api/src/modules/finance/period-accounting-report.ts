import { Prisma } from '../../generated/prisma/client';
import type { OrderChannel } from '../../generated/prisma/enums';
import type { AccountingPeriodReportDto } from './dto/period-accounting.dto';
import { cashFlow } from './finance-cash-flow.query';
import { isoDay } from './finance-movement';
import {
  allocatePeriodAmounts,
  periodTotals,
  type PeriodSource,
  type PeriodWeight,
} from './period-accounting-calculation';

export const recognizedRevenue = Prisma.sql`
  e.kind IN ('SALE_RECOGNITION', 'SALE_ADJUSTMENT')
  AND p."accountRef" IN ('revenue:sales', 'revenue:shipping')
`;

type Review = { costReviewed: boolean; taxReviewed: boolean; reviewedAt?: Date | null };

export async function accountingReport(
  tx: Prisma.TransactionClient,
  from: Date,
  to: Date,
  review: Review,
  rules: PeriodWeight[],
): Promise<AccountingPeriodReportDto> {
  const query = { from: isoDay(from), to: isoDay(to) };
  const start = Prisma.sql`(${query.from}::date::timestamp AT TIME ZONE 'Asia/Tehran')`;
  const stop = Prisma.sql`((${query.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`;
  const civilFrom = Prisma.sql`${query.from}::date`;
  const civilTo = Prisma.sql`${query.to}::date`;
  const recognized = Prisma.sql`
    SELECT DISTINCT e."orderId"
    FROM finance_journal_events e
    WHERE e.kind = 'SALE_RECOGNITION' AND e."sourceNamespace" = 'order.delivery'
      AND e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop} AND e."reversalOfId" IS NULL
      AND NOT EXISTS (
        SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = e.id AND v."effectiveAt" < ${stop}
      )
  `;

  const rows = await tx.$queryRaw<(Omit<PeriodSource, 'amount'> & { amount: string })[]>`
    WITH data AS (
      SELECT
        CASE
          WHEN p."accountRef" = 'revenue:sales' THEN 'SALE'
          WHEN p."accountRef" = 'revenue:shipping' THEN 'SHIPPING'
          WHEN p."accountRef" = 'expense:income-tax' THEN 'TAX'
          ELSE 'OPERATING'
        END AS component,
        CASE
          WHEN p."accountRef" = 'expense:gateway-fees' THEN 'GATEWAY_FEES'
          WHEN p."accountRef" = 'expense:depreciation' THEN 'DEPRECIATION'
          WHEN p."accountRef" = 'expense:income-tax' THEN 'TAX'
          ELSE p."accountRef"
        END AS source, o.channel::text AS channel,
        CASE
          WHEN p."accountRef" IN ('revenue:sales', 'revenue:shipping')
            THEN CASE p.side WHEN 'CREDIT' THEN p."amountToman" ELSE -p."amountToman" END
          ELSE CASE p.side WHEN 'DEBIT' THEN p."amountToman" ELSE -p."amountToman" END
        END AS amount
      FROM finance_journal_events e JOIN finance_journal_postings p ON p."eventId" = e.id
      LEFT JOIN orders o ON o.id = e."orderId"
      WHERE e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop} AND (
        (${recognizedRevenue})
        OR (e.kind = 'OPERATING_EXPENSE' AND p."accountRef" IN ('expense:gateway-fees', 'expense:depreciation', 'expense:income-tax'))
      )
      UNION ALL
      SELECT 'COST', 'DEDICATED_INVENTORY', o.channel::text,
        CASE p.side WHEN 'DEBIT' THEN p."amountToman" ELSE -p."amountToman" END
      FROM finance_journal_events e JOIN finance_journal_postings p ON p."eventId" = e.id
      JOIN orders o ON o.id = e."orderId"
      WHERE e.kind = 'COST_OF_SALES' AND p."accountRef" = 'cost:dedicated-inventory'
        AND e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop}
      UNION ALL
      SELECT 'COST', 'SUPPLIER:' || t."supplierId"::text, NULL, t."purchaseToman"
      FROM supplier_transfers t
      WHERE t.nature = 'PURCHASE' AND t."purchaseToman" IS NOT NULL
        AND t."purchaseDay" BETWEEN ${civilFrom} AND ${civilTo}
      UNION ALL
      SELECT CASE e.kind WHEN 'COST_ESTIMATE' THEN 'ESTIMATED_COST' WHEN 'TAX_ESTIMATE' THEN 'ESTIMATED_TAX' ELSE 'COST' END,
        CASE WHEN e.kind = 'TAX_ESTIMATE' THEN 'TAX' ELSE 'SUPPLIER:' || e."supplierId"::text END, NULL,
        CASE WHEN e.kind IN ('OTHER_PERIOD', 'REMAINING_STOCK', 'PURCHASE_RETURN') THEN -e."amountToman" ELSE e."amountToman" END
      FROM finance_period_entries e
      WHERE e.kind NOT IN ('DEPRECIATION', 'INCOME_TAX') AND e."effectiveDay" BETWEEN ${civilFrom} AND ${civilTo}
      UNION ALL
      SELECT 'OPERATING', 'CATEGORY:' || e."categoryId"::text, NULL, e."amountToman"
      FROM current_expenses e
      WHERE e.kind = 'OPERATING' AND COALESCE(e."expenseDay", e."paidDay") BETWEEN ${civilFrom} AND ${civilTo}
      UNION ALL
      SELECT CASE e.purpose WHEN 'SUPPLY' THEN 'COST' ELSE 'OPERATING' END,
        CASE e.purpose WHEN 'SUPPLY' THEN 'PLATING_SUPPLY' ELSE 'PLATING_OPERATING' END, NULL, e."amountToman"
      FROM plating_expenses e WHERE e."voidedAt" IS NULL
        AND COALESCE(e."serviceDay", e."paidDay") BETWEEN ${civilFrom} AND ${civilTo}
    )
    SELECT component, source, channel, SUM(amount)::text AS amount
    FROM data GROUP BY component, source, channel ORDER BY component, source, channel
  `;
  const suppliers = await tx.$queryRaw<
    {
      channel: OrderChannel;
      source: string | null;
      count: number;
      costs: number;
      weights: number;
      cost: string | null;
      weight: string | null;
      variants: string[];
    }[]
  >`
    SELECT o.channel, 'SUPPLIER:' || i."supplierIdSnapshot"::text AS source,
      COUNT(*)::integer AS count, COUNT(*) FILTER (WHERE i."unitSupplierPriceToman" > 0)::integer AS costs,
      COUNT(*) FILTER (WHERE i."unitWeightGrams" > 0)::integer AS weights,
      SUM(i."unitSupplierPriceToman"::bigint * i.quantity)::text AS cost,
      round(SUM(i."unitWeightGrams" * i.quantity) * 1000)::text AS weight,
      array_agg(DISTINCT COALESCE(i."variantId"::text, '')) AS variants
    FROM (${recognized}) r JOIN orders o ON o.id = r."orderId" JOIN order_items i ON i."orderId" = o.id
    WHERE i."removedAt" IS NULL AND i."stockSource" IS DISTINCT FROM 'DEDICATED'
    GROUP BY o.channel, i."supplierIdSnapshot"
  `;
  const plating = await tx.$queryRaw<{ channel: OrderChannel; weight: string; types: string[] }[]>`
    SELECT o.channel, SUM(i.quantity)::text AS weight,
      array_agg(DISTINCT i."platingType"::text) AS types
    FROM (${recognized}) r JOIN orders o ON o.id = r."orderId" JOIN order_items i ON i."orderId" = o.id
    WHERE i."removedAt" IS NULL AND i."platingType" IS NOT NULL
    GROUP BY o.channel
  `;
  const activity = await accountingActivity(tx, query);
  const [checks] = await tx.$queryRaw<
    {
      openingMissing: number;
      salesMissing: number;
      dedicatedCostMissing: number;
      unadjustedReturns: number;
      unreviewedPayments: number;
      undocumentedPurchases: number;
      undocumentedExpenses: number;
      changed: boolean;
    }[]
  >`
    SELECT
      (NOT EXISTS (SELECT 1 FROM finance_openings WHERE id = 1 AND "startAt" <= ${start}))::integer AS "openingMissing",
      (SELECT COUNT(*)::integer FROM orders o
        WHERE o."deliveredAt" >= ${start} AND o."deliveredAt" < ${stop}
          AND (o."grandTotalToman" > 0 OR o."walletAppliedToman" > 0)
          AND NOT EXISTS (SELECT 1 FROM (${recognized}) r WHERE r."orderId" = o.id)) AS "salesMissing",
      (SELECT COUNT(*)::integer FROM (${recognized}) r JOIN order_items i ON i."orderId" = r."orderId"
        WHERE i."removedAt" IS NULL AND i."stockSource" = 'DEDICATED' AND (
          NOT EXISTS (SELECT 1 FROM order_dedicated_stock_allocations a WHERE a."orderItemId" = i.id
            AND a.revision = i."dedicatedStockRevision" AND a.state = 'SOLD')
          OR EXISTS (SELECT 1 FROM order_dedicated_stock_allocations a WHERE a."orderItemId" = i.id
            AND a.revision = i."dedicatedStockRevision" AND a.state = 'SOLD' AND a."costToman" IS NULL)
        )) AS "dedicatedCostMissing",
      (SELECT COUNT(*)::integer FROM order_returns r
        WHERE r.status = 'RECEIVED' AND r."receivedAt" >= ${start} AND r."receivedAt" < ${stop}
          AND EXISTS (SELECT 1 FROM finance_journal_events e WHERE e.kind = 'SALE_RECOGNITION'
            AND e."orderId" = r."orderId" AND e."effectiveAt" <= r."receivedAt")
          AND NOT EXISTS (SELECT 1 FROM finance_journal_events e WHERE e.kind = 'SALE_ADJUSTMENT'
            AND e."orderId" = r."orderId" AND e."effectiveAt" < ${stop}
            AND e."evidenceRef" = 'order-return:' || r.id::text AND e."reversalOfId" IS NULL
            AND NOT EXISTS (SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = e.id
              AND v."effectiveAt" < ${stop}))) AS "unadjustedReturns",
      (SELECT COUNT(*)::integer FROM payment_attempts p
        WHERE p.status IN ('AWAITING_REVIEW', 'RECONCILIATION_REQUIRED')
          AND p."createdAt" >= ${start} AND p."createdAt" < ${stop}) AS "unreviewedPayments",
      (SELECT COUNT(*)::integer FROM supplier_transfers t
        WHERE t.nature = 'PURCHASE' AND t."paidDay" BETWEEN ${civilFrom} AND ${civilTo}
          AND (t."purchaseDay" IS NULL OR t."purchaseToman" IS NULL)) AS "undocumentedPurchases",
      ((SELECT COUNT(*) FROM current_expenses e WHERE e.kind = 'OPERATING'
          AND COALESCE(e."expenseDay", e."paidDay") BETWEEN ${civilFrom} AND ${civilTo}
          AND NOT EXISTS (SELECT 1 FROM finance_documents d WHERE d."currentExpenseId" = e.id))
       + (SELECT COUNT(*) FROM plating_expenses e WHERE e."voidedAt" IS NULL
          AND COALESCE(e."serviceDay", e."paidDay") BETWEEN ${civilFrom} AND ${civilTo}
          AND NOT EXISTS (SELECT 1 FROM finance_documents d WHERE d."platingExpenseId" = e.id)))::integer AS "undocumentedExpenses",
      CASE WHEN ${review.reviewedAt ?? null}::timestamptz IS NULL THEN false ELSE EXISTS (
        SELECT 1 FROM (
          SELECT e."recordedAt" AS changed FROM finance_journal_events e
            WHERE e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop}
              AND e.kind IN ('SALE_RECOGNITION', 'SALE_ADJUSTMENT', 'OPERATING_EXPENSE', 'COST_OF_SALES')
          UNION ALL SELECT e."createdAt" FROM finance_period_entries e
            WHERE e."effectiveDay" BETWEEN ${civilFrom} AND ${civilTo}
          UNION ALL SELECT r."createdAt" FROM supplier_transfer_revisions r
            WHERE EXISTS (SELECT 1 FROM supplier_transfer_revisions version
              WHERE version."transferId" = r."transferId"
                AND ((version.values ->> 'purchaseDay') BETWEEN ${query.from} AND ${query.to}
                  OR (version.values ->> 'paidDay') BETWEEN ${query.from} AND ${query.to}))
          UNION ALL SELECT r."createdAt" FROM plating_expense_revisions r
            WHERE EXISTS (SELECT 1 FROM plating_expense_revisions version
              WHERE version."expenseId" = r."expenseId"
                AND COALESCE(version.values ->> 'serviceDay', version.values ->> 'paidDay')
                    BETWEEN ${query.from} AND ${query.to})
          UNION ALL SELECT r."createdAt" FROM current_expense_revisions r
            WHERE EXISTS (SELECT 1 FROM current_expense_revisions version
              WHERE version."expenseId" = r."expenseId"
                AND COALESCE(version.values ->> 'expenseDay', version.values ->> 'paidDay')
                    BETWEEN ${query.from} AND ${query.to})
        ) latest WHERE latest.changed > ${review.reviewedAt ?? null}::timestamptz
      ) END AS changed
  `;
  const sources = rows.map((row) => ({ ...row, amount: BigInt(row.amount) }));
  const sourceKeys = [...new Set(sources.map(({ source }) => source))];
  const names = await tx.$queryRaw<{ source: string; label: string }[]>`
    SELECT 'SUPPLIER:' || id::text AS source, name AS label FROM suppliers
      WHERE 'SUPPLIER:' || id::text = ANY(${sourceKeys}::text[])
    UNION ALL
    SELECT 'DEDICATED_INVENTORY', 'بهای موجودی اختصاصی'
      WHERE 'DEDICATED_INVENTORY' = ANY(${sourceKeys}::text[])
    UNION ALL
    SELECT 'CATEGORY:' || id::text, name FROM expense_categories
      WHERE 'CATEGORY:' || id::text = ANY(${sourceKeys}::text[])
  `;
  const proof = new Map<string, typeof suppliers>();
  for (const row of suppliers) {
    if (!row.source) continue;
    const group = proof.get(row.source) ?? [];
    group.push(row);
    proof.set(row.source, group);
  }
  const inferred: PeriodWeight[] = [];
  for (const [source, group] of proof) {
    const costComplete = group.every((row) => row.costs === row.count);
    const variants = new Set(group.flatMap((row) => row.variants));
    const weightComplete =
      variants.size === 1 && !variants.has('') && group.every((row) => row.weights === row.count);
    if (costComplete || weightComplete) {
      inferred.push({
        source,
        basis: costComplete ? 'ITEM_COST' : 'ITEM_WEIGHT',
        weights: Object.fromEntries(
          group.map((row) => [row.channel, BigInt((costComplete ? row.cost : row.weight) ?? '0')]),
        ),
      });
    }
  }
  if (new Set(plating.flatMap((row) => row.types)).size === 1)
    inferred.push({
      source: 'PLATING_SUPPLY',
      basis: 'PLATED_QUANTITY',
      weights: Object.fromEntries(plating.map((row) => [row.channel, BigInt(row.weight)])),
    });

  const hasCost = new Set(
    sources
      .filter(
        ({ component, amount }) =>
          (component === 'COST' || component === 'ESTIMATED_COST') && amount > 0n,
      )
      .map(({ source }) => source),
  );
  const unknownSources = [...proof.keys()].filter((supplier) => !hasCost.has(supplier)).length;
  const unassignedItems = suppliers
    .filter(({ source }) => !source)
    .reduce((sum, row) => sum + row.count, 0);
  const qualityChecks = [
    { code: 'OPENING', count: checks.openingMissing },
    { code: 'SALE_RECOGNITION', count: checks.salesMissing },
    { code: 'RETURN_ADJUSTMENT', count: checks.unadjustedReturns },
    { code: 'SUPPLIER_COST', count: unknownSources },
    { code: 'ITEM_SOURCE', count: unassignedItems },
    ...(checks.dedicatedCostMissing
      ? [{ code: 'DEDICATED_COST', count: checks.dedicatedCostMissing }]
      : []),
    { code: 'PAYMENT_REVIEW', count: checks.unreviewedPayments },
    { code: 'PURCHASE_REVIEW', count: checks.undocumentedPurchases },
    { code: 'EXPENSE_DOCUMENT', count: checks.undocumentedExpenses },
    { code: 'COST_REVIEW', count: review.costReviewed && !checks.changed ? 0 : 1 },
    {
      code: 'TAX_REVIEW',
      count:
        (review.taxReviewed && !checks.changed) ||
        sources.some(({ component }) => component === 'TAX')
          ? 0
          : 1,
    },
  ];
  const { allocations, totals, combined } = allocatePeriodAmounts(sources, rules, inferred);
  const openQuality =
    checks.openingMissing > 0 || checks.salesMissing > 0 || checks.unadjustedReturns > 0;
  const costIncomplete =
    openQuality ||
    !review.costReviewed ||
    checks.changed ||
    checks.undocumentedPurchases > 0 ||
    unknownSources > 0 ||
    unassignedItems > 0 ||
    checks.dedicatedCostMissing > 0;
  const costQuality = costIncomplete
    ? 'INCOMPLETE'
    : sources.some(({ component }) => component === 'ESTIMATED_COST')
      ? 'ESTIMATED'
      : 'KNOWN';
  const actualTax =
    sources.some(({ component }) => component === 'TAX') || (review.taxReviewed && !checks.changed);
  const taxQuality = actualTax
    ? 'KNOWN'
    : sources.some(({ component }) => component === 'ESTIMATED_TAX')
      ? 'ESTIMATED'
      : 'INCOMPLETE';
  const channelCostQuality = costQuality === 'KNOWN' ? 'ESTIMATED' : costQuality;
  return {
    ...query,
    salesToman: String(combined.SALE ?? 0n),
    shippingToman: String(combined.SHIPPING ?? 0n),
    ...activity,
    estimatedIncomeTaxToman: String(combined.ESTIMATED_TAX ?? 0n),
    total: periodTotals('TOTAL', combined, costQuality, taxQuality),
    channels: [...totals]
      .filter(([channel]) => channel !== 'TOTAL')
      .map(([channel, totals]) => periodTotals(channel, totals, channelCostQuality, taxQuality)),
    allocations,
    sourceLabels: Object.fromEntries(names.map(({ source, label }) => [source, label])),
    checks: qualityChecks,
  };
}

export async function accountingActivity(
  tx: Prisma.TransactionClient,
  query: { from: string; to: string },
) {
  const [activity] = await tx.$queryRaw<
    Pick<
      AccountingPeriodReportDto,
      | 'customerReceiptsToman'
      | 'customerRefundsToman'
      | 'cashInToman'
      | 'cashOutToman'
      | 'openOrderCount'
    >[]
  >`
    ${cashFlow(query, [])}
    SELECT COALESCE(SUM(incoming), 0)::text AS "cashInToman",
      COALESCE(SUM(outgoing), 0)::text AS "cashOutToman",
      COALESCE(SUM(incoming) FILTER (WHERE source = 'RECEIPT'), 0)::text AS "customerReceiptsToman",
      COALESCE(SUM(outgoing) FILTER (WHERE source IN ('REFUND', 'REFUND_PAYOUT', 'RECONCILIATION_REFUND')), 0)::text AS "customerRefundsToman",
      (SELECT COUNT(*)::integer FROM orders o
        WHERE o."createdAt" < ((${query.to}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
          AND o.status NOT IN ('EXPIRED', 'CANCELLED', 'DELIVERED')
          AND (o."paidAt" IS NOT NULL OR o."createdAt" >= (${query.from}::date::timestamp AT TIME ZONE 'Asia/Tehran'))
      ) AS "openOrderCount"
    FROM cash WHERE status = 'CONFIRMED'
  `;
  return activity;
}
