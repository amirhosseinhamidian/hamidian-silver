\set ON_ERROR_STOP on
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '45s';
SET LOCAL lock_timeout = '5s';
SET LOCAL TIME ZONE 'Asia/Tehran';

-- Pass from_day and to_day as ISO civil dates. No customer, bank, or file data is returned.
SELECT :'from_day'::date <= :'to_day'::date
  AND :'to_day'::date - :'from_day'::date <= 366 AS valid_range \gset
\if :valid_range
\else
  DO $$ BEGIN RAISE EXCEPTION 'Invalid reconciliation date range'; END $$;
\endif

SELECT EXISTS (
    SELECT 1 FROM pg_attribute
    WHERE attrelid = 'finance_documents'::regclass AND attname = 'fundMovementId' AND NOT attisdropped
) AS has_fund_movements \gset
\if :has_fund_movements
  \set fund_document_owner 'f."fundMovementId"'
\else
  \set fund_document_owner 'NULL::uuid'
\endif

WITH scope AS (
  SELECT :'from_day'::date::timestamptz AS start_at,
    (:'to_day'::date + 1)::timestamptz AS stop_at
), ledger AS (
  SELECT e.*
  FROM finance_journal_events e, scope s
  WHERE e."effectiveAt" >= s.start_at AND e."effectiveAt" < s.stop_at
), postings AS (
  SELECT e.id, e."totalToman", e."postingCount",
    COUNT(p."eventId") AS lines,
    COALESCE(SUM(p."amountToman") FILTER (WHERE p.side = 'DEBIT'), 0) AS debit,
    COALESCE(SUM(p."amountToman") FILTER (WHERE p.side = 'CREDIT'), 0) AS credit
  FROM ledger e LEFT JOIN finance_journal_postings p ON p."eventId" = e.id
  GROUP BY e.id, e."totalToman", e."postingCount"
), payout AS (
  SELECT d."refundId", SUM(d."amountToman") AS amount
  FROM refund_disbursements d
  GROUP BY d."refundId"
), settlement AS (
  SELECT s.id, s."grossToman", s."netToman", s."feeToman", s."priorFeeToman",
    SUM(p."amountToman") AS receipt_amount, COUNT(p."attemptId") AS count
  FROM payment_gateway_settlements s LEFT JOIN payment_receipt_proofs p ON p."settlementId" = s.id
  CROSS JOIN scope b
  WHERE s."settledAt" >= b.start_at AND s."settledAt" < b.stop_at
  GROUP BY s.id
), checks AS (
  SELECT 'UNBALANCED_JOURNAL' AS check_name, COUNT(*) AS count FROM postings
    WHERE debit <> credit OR debit <> "totalToman" OR lines <> "postingCount"
  UNION ALL SELECT 'REUSED_JOURNAL_SOURCE', COUNT(*) FROM (
    SELECT 1 FROM ledger GROUP BY "sourceNamespace", "sourceId", kind, occurrence HAVING COUNT(*) > 1
  ) duplicates
  UNION ALL SELECT 'RECEIPT_PROOF_AMOUNT_MISMATCH', COUNT(*) FROM payment_receipt_proofs p
    JOIN payment_attempts a ON a.id = p."attemptId" CROSS JOIN scope s
    WHERE p."effectiveAt" >= s.start_at AND p."effectiveAt" < s.stop_at
      AND p."amountToman" <> a."amountToman"
  UNION ALL SELECT 'SETTLEMENT_MISMATCH', COUNT(*) FROM settlement
    WHERE count = 0 OR receipt_amount <> "grossToman" OR "netToman" + "feeToman" <> "grossToman"
      OR "priorFeeToman" > "feeToman"
  UNION ALL SELECT 'REFUND_INSTALLMENT_MISMATCH', COUNT(*) FROM payment_refunds r
    LEFT JOIN payout p ON p."refundId" = r.id
    WHERE r."disbursedToman" <> COALESCE(p.amount, 0)
      OR (r."disbursedToman" > 0 AND r.status = 'CONFIRMED' AND r."disbursedToman" <> r."amountToman")
  UNION ALL SELECT 'REFUND_INSTALLMENT_MISSING_RECEIPT', COUNT(*) FROM refund_disbursements d
    WHERE d."paidDay" BETWEEN :'from_day'::date AND :'to_day'::date
      AND NOT EXISTS (SELECT 1 FROM finance_documents f WHERE f."refundDisbursementId" = d.id)
  UNION ALL SELECT 'DANGLING_SOURCE_JOURNAL', COUNT(*) FROM (
    SELECT "journalId" FROM supplier_transfers
    UNION ALL SELECT "journalId" FROM supplier_transfer_returns
    UNION ALL SELECT "journalId" FROM plating_expenses
    UNION ALL SELECT "journalId" FROM current_expenses
    UNION ALL SELECT "journalId" FROM refund_disbursements
  ) source LEFT JOIN finance_journal_events e ON e.id = source."journalId"
    WHERE source."journalId" IS NOT NULL AND e.id IS NULL
  UNION ALL SELECT 'DOCUMENT_OWNER_OR_SIZE_INVALID', COUNT(*) FROM finance_documents f
    WHERE num_nonnulls("eventId", "supplierTransferId", "platingExpenseId", "currentExpenseId",
      "refundDisbursementId", :fund_document_owner) <> 1 OR "sizeBytes" <> octet_length(data)
  UNION ALL SELECT 'CLOSED_PERIOD_MISSING_SNAPSHOT', COUNT(*) FROM finance_periods
    WHERE "closedAt" IS NOT NULL AND snapshot IS NULL
)
SELECT check_name, count FROM checks ORDER BY check_name;

WITH scope AS (
  SELECT :'from_day'::date::timestamptz AS start_at,
    (:'to_day'::date + 1)::timestamptz AS stop_at
), opening_rows AS (
  SELECT item ->> 'id' AS id, item ->> 'amountToman' AS amount
  FROM finance_openings o CROSS JOIN LATERAL jsonb_array_elements(o.rows) item
  WHERE o.id = 1
), quality AS (
  SELECT 'OPENING_NOT_CONFIGURED' AS check_name, COUNT(*) AS count
  FROM (SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM finance_openings WHERE id = 1)) absent
  UNION ALL SELECT 'OPENING_ROWS_STILL_UNKNOWN', COUNT(*) FROM opening_rows r
    WHERE r.amount IS NULL AND NOT EXISTS (
      SELECT 1 FROM finance_opening_adjustments a WHERE a."openingId" = 1 AND a."rowId" = r.id
    )
  UNION ALL SELECT 'HISTORICAL_VERIFIED_ATTEMPTS_WITHOUT_PROOF', COUNT(*) FROM payment_attempts a
    CROSS JOIN scope s
    WHERE a."verifiedAt" >= s.start_at AND a."verifiedAt" < s.stop_at
      AND a.status IN ('VERIFIED', 'RECONCILED')
      AND NOT EXISTS (SELECT 1 FROM payment_receipt_proofs p WHERE p."attemptId" = a.id)
      AND NOT EXISTS (SELECT 1 FROM payment_reconciliations r WHERE r."paymentAttemptId" = a.id AND r."duplicateReceipt")
  UNION ALL SELECT 'UNALLOCATED_PROVEN_RECEIPTS', COUNT(*) FROM payment_receipt_proofs p
    CROSS JOIN scope s WHERE p."effectiveAt" >= s.start_at AND p."effectiveAt" < s.stop_at AND p.unallocated
  UNION ALL SELECT 'CONFIRMED_REFUNDS_WITHOUT_INSTALLMENT_HISTORY', COUNT(*) FROM payment_refunds r
    CROSS JOIN scope s WHERE r.status = 'CONFIRMED' AND r."disbursedToman" = 0
      AND r."confirmedAt" >= s.start_at AND r."confirmedAt" < s.stop_at
  UNION ALL SELECT 'REFUND_INSTALLMENTS_WITHOUT_JOURNAL', COUNT(*) FROM refund_disbursements
    WHERE "paidDay" BETWEEN :'from_day'::date AND :'to_day'::date AND "journalId" IS NULL
  UNION ALL SELECT 'PURCHASE_TRANSFERS_WITHOUT_COST_EVIDENCE', COUNT(*) FROM supplier_transfers
    WHERE "paidDay" BETWEEN :'from_day'::date AND :'to_day'::date AND nature = 'PURCHASE'
      AND ("purchaseToman" IS NULL OR "purchaseDay" IS NULL)
  UNION ALL SELECT 'DELIVERIES_WITHOUT_SALE_EVENT', COUNT(*) FROM orders o CROSS JOIN scope s
    WHERE o."deliveredAt" >= s.start_at AND o."deliveredAt" < s.stop_at
      AND (o."grandTotalToman" > 0 OR o."walletAppliedToman" > 0)
      AND NOT EXISTS (SELECT 1 FROM finance_journal_events j
        WHERE j."orderId" = o.id AND j.kind = 'SALE_RECOGNITION' AND j."reversalOfId" IS NULL
          AND j."effectiveAt" < s.stop_at
          AND NOT EXISTS (SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = j.id AND v."effectiveAt" < s.stop_at))
  UNION ALL SELECT 'POST_SALE_RETURNS_WITHOUT_ADJUSTMENT', COUNT(*) FROM order_returns r CROSS JOIN scope s
    WHERE r.status = 'RECEIVED' AND r."receivedAt" >= s.start_at AND r."receivedAt" < s.stop_at
      AND EXISTS (SELECT 1 FROM finance_journal_events j WHERE j."orderId" = r."orderId"
        AND j.kind = 'SALE_RECOGNITION' AND j."effectiveAt" <= r."receivedAt")
      AND NOT EXISTS (SELECT 1 FROM finance_journal_events j WHERE j."orderId" = r."orderId"
        AND j.kind = 'SALE_ADJUSTMENT' AND j."evidenceRef" = 'order-return:' || r.id::text
        AND j."reversalOfId" IS NULL AND j."effectiveAt" < s.stop_at
        AND NOT EXISTS (SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = j.id AND v."effectiveAt" < s.stop_at))
)
SELECT check_name, count FROM quality ORDER BY check_name;

WITH scope AS (
  SELECT :'from_day'::date::timestamptz AS start_at,
    (:'to_day'::date + 1)::timestamptz AS stop_at
)
SELECT e."effectiveAt"::date AS civil_day, COALESCE(o.channel::text, 'UNASSIGNED') AS channel,
  SUM(CASE p.side WHEN 'CREDIT' THEN p."amountToman" ELSE -p."amountToman" END) AS revenue_toman
FROM finance_journal_events e JOIN finance_journal_postings p ON p."eventId" = e.id
LEFT JOIN orders o ON o.id = e."orderId" CROSS JOIN scope s
WHERE e."effectiveAt" >= s.start_at AND e."effectiveAt" < s.stop_at
  AND e.kind IN ('SALE_ADJUSTMENT', 'SALE_RECOGNITION')
  AND p."accountRef" IN ('revenue:sales', 'revenue:shipping')
GROUP BY 1, 2 ORDER BY 1, 2;

WITH scope AS (
  SELECT :'from_day'::date::timestamptz AS start_at,
    (:'to_day'::date + 1)::timestamptz AS stop_at
)
SELECT e."effectiveAt"::date AS civil_day, COALESCE(a.kind::text, 'UNMAPPED') AS account_kind,
  e.kind::text AS event_kind,
  SUM(p."amountToman") FILTER (WHERE p.side = 'DEBIT') AS debit_toman,
  SUM(p."amountToman") FILTER (WHERE p.side = 'CREDIT') AS credit_toman
FROM finance_journal_events e JOIN finance_journal_postings p ON p."eventId" = e.id
LEFT JOIN finance_accounts a ON p."accountRef" = 'finance-account:' || a.id::text
CROSS JOIN scope s
WHERE e."effectiveAt" >= s.start_at AND e."effectiveAt" < s.stop_at
  AND p."accountRef" LIKE 'finance-account:%'
GROUP BY 1, 2, 3 ORDER BY 1, 2, 3;
ROLLBACK;
