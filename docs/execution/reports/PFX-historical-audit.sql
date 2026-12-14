\set ON_ERROR_STOP on
\pset pager off
BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '30s';
SET LOCAL lock_timeout = '2s';
SET LOCAL TIME ZONE 'Asia/Tehran';

SELECT CASE WHEN EXISTS (
  SELECT 1 FROM information_schema.columns
  WHERE table_schema = 'public'
    AND table_name = 'admin_order_notification_deliveries' AND column_name = 'eventKey'
) THEN 'AND d."eventKey" = ''ORDER_RECEIVED''' ELSE '' END AS order_event_filter
\gset

-- Supply a non-overlapping date interval using psql -v from=... -v to=...
WITH in_period AS (
  SELECT o.id, o."orderNumber", o.status, o."createdAt", o."grandTotalToman",
         p.id AS payment_id, p.status AS payment_status, p."amountToman" AS payment_amount
  FROM public.orders o
  LEFT JOIN public.payments p ON p."orderId" = o.id
  WHERE o."createdAt" >= :'from'::timestamptz AND o."createdAt" < :'to'::timestamptz
),
attempt_evidence AS (
  SELECT a."paymentId" AS payment_id,
         count(*) FILTER (WHERE a.status = 'VERIFIED') AS verified,
         count(*) FILTER (
           WHERE a."verifiedAt" IS NOT NULL AND a."providerReference" IS NOT NULL
             AND a.status IN ('VERIFIED', 'RECONCILIATION_REQUIRED', 'RECONCILED')
         ) AS gateway_confirmed,
         count(*) FILTER (WHERE r.status = 'OPEN') AS open_reconciliation,
         bool_or(a."amountToman" <> o."grandTotalToman")
           FILTER (WHERE a."verifiedAt" IS NOT NULL) AS verified_amount_mismatch
  FROM in_period o
  JOIN public.payment_attempts a ON a."paymentId" = o.payment_id
  LEFT JOIN public.payment_reconciliations r ON r."paymentAttemptId" = a.id
  GROUP BY a."paymentId"
),
findings AS (
  SELECT o.id, o."orderNumber", o.status, o.payment_status, o."createdAt", reason.code
  FROM in_period o
  LEFT JOIN attempt_evidence a ON a.payment_id = o.payment_id
  CROSS JOIN LATERAL (
    VALUES
      ('CONFIRMED_GATEWAY_PAYMENT_ON_EXPIRED_ORDER',
        o.status = 'EXPIRED' AND (a.gateway_confirmed > 0 OR o.payment_status IN ('PAID', 'PARTIALLY_REFUNDED'))),
      ('OPEN_RECONCILIATION',
        o.payment_status = 'RECONCILIATION_REQUIRED' OR a.open_reconciliation > 0),
      ('PAID_ORDER_WITHOUT_SETTLED_PAYMENT',
        o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED')
          AND o.payment_status IS DISTINCT FROM 'PAID'
          AND o.payment_status IS DISTINCT FROM 'PARTIALLY_REFUNDED'
          AND o.payment_status IS DISTINCT FROM 'REFUNDED'),
      ('MULTIPLE_CONFIRMED_ATTEMPTS',
        a.gateway_confirmed > 1 OR a.verified > 1),
      ('AMOUNT_SNAPSHOT_MISMATCH',
        o.payment_amount <> o."grandTotalToman" OR a.verified_amount_mismatch),
      ('PAID_ORDER_WITHOUT_SENT_TELEGRAM',
        o.status IN ('PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED')
          AND NOT EXISTS (
            SELECT 1 FROM public.admin_order_notification_deliveries d
            WHERE d."orderId" = o.id AND d.channel = 'TELEGRAM'
              AND d.status = 'SENT' :order_event_filter
          )),
      ('EXPIRED_CONFIRMED_PAYMENT_WITH_STOCK_SALE',
        o.status = 'EXPIRED' AND a.gateway_confirmed > 0
          AND EXISTS (
            SELECT 1 FROM public.inventory_movements m
            WHERE m."referenceType" = 'ORDER' AND m."referenceId" = o.id
              AND m.type = 'SALE'
          ))
  ) reason(code, applies)
  WHERE reason.applies
)
SELECT id, "orderNumber", status, payment_status, "createdAt", code,
       count(*) OVER () AS total_matching_rows
FROM findings
ORDER BY "createdAt", id, code
LIMIT 500;

ROLLBACK;
