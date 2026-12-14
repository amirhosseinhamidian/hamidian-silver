\set ON_ERROR_STOP on
\pset pager off
\pset null '(null)'
\if :{?authorities}
\else
  \set authorities ''
\endif
\if :{?references}
\else
  \set references ''
\endif
\if :{?gateway_orders}
\else
  \set gateway_orders ''
\endif

BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL statement_timeout = '15s';
SET LOCAL lock_timeout = '2s';
SET LOCAL TIME ZONE 'Asia/Tehran';

\echo 'A. Exact payment matches. Identifiers are passed separately by type.'
SELECT o.id AS order_id, o."orderNumber", p.id AS payment_id, a.id AS attempt_id,
       a.authority = ANY(string_to_array(:'authorities', ',')) AS authority_match,
       coalesce(a."providerReference" = ANY(string_to_array(:'references', ',')), false)
         AS attempt_reference_match,
       coalesce(r."providerReference" = ANY(string_to_array(:'references', ',')), false)
         AS reconciliation_reference_match
FROM public.payment_attempts a
JOIN public.payments p ON p.id = a."paymentId"
JOIN public.orders o ON o.id = p."orderId"
LEFT JOIN public.payment_reconciliations r ON r."paymentAttemptId" = a.id
WHERE a.provider = 'irandargah'
  AND (a.authority = ANY(string_to_array(:'authorities', ','))
    OR a."providerReference" = ANY(string_to_array(:'references', ','))
    OR r."providerReference" = ANY(string_to_array(:'references', ',')))
ORDER BY a."createdAt";

\echo 'B. Candidate orders. Time/amount-only candidates are not a match.'
WITH direct_ids AS (
  SELECT DISTINCT p."orderId" AS id
  FROM public.payment_attempts a
  JOIN public.payments p ON p.id = a."paymentId"
  LEFT JOIN public.payment_reconciliations r ON r."paymentAttemptId" = a.id
  WHERE a.provider = 'irandargah'
    AND (a.authority = ANY(string_to_array(:'authorities', ','))
      OR a."providerReference" = ANY(string_to_array(:'references', ','))
      OR r."providerReference" = ANY(string_to_array(:'references', ',')))
)
SELECT coalesce(array_agg(o.id), '{}'::uuid[]) AS order_ids
FROM public.orders o
LEFT JOIN direct_ids d ON d.id = o.id
WHERE d.id IS NOT NULL
   OR o."orderNumber" = ANY(string_to_array(:'gateway_orders', ','))
   OR (o."createdAt" >= timestamptz '2026-12-13 09:30:00+03:30'
       AND o."createdAt" < timestamptz '2026-12-13 11:10:00+03:30'
       AND o."grandTotalToman" IN (13120000, 13500000))
\gset

SELECT o.id, o."orderNumber",
       o."orderNumber" = ANY(string_to_array(:'gateway_orders', ',')) AS merchant_order_match,
       o.status, o."createdAt", o."updatedAt", o."reservationExpiresAt", o."paidAt",
       o."merchandiseTotalToman", o."shippingTotalToman", o."discountTotalToman",
       o."walletAppliedToman", o."grandTotalToman", o."campaignQuotaRestricted",
       o."referralCheckoutAttributionId" IS NOT NULL AS referral_reserved,
       o."referralCheckoutReleasedAt", p.id AS payment_id, p.status AS payment_status,
       p."amountToman" AS payment_amount_toman, p."refundedAmountToman", p."paidAt" AS payment_paid_at
FROM public.orders o
LEFT JOIN public.payments p ON p."orderId" = o.id
WHERE o.id = ANY(:'order_ids'::uuid[])
ORDER BY o."createdAt";

\echo 'C. All attempts and reconciliation states for candidate orders.'
SELECT p."orderId", a.id, a.provider, a.status, a."amountToman", a."authority" IS NOT NULL AS has_authority,
       coalesce(a."authority" = ANY(string_to_array(:'authorities', ',')), false) AS authority_match,
       coalesce(a."providerReference" = ANY(string_to_array(:'references', ',')), false) AS reference_match,
       a."verifiedAt", a."createdAt", a."updatedAt", a."failureCode",
       a."failureMessage" IS NOT NULL AS has_failure_message,
       a."initiationRecoveryResolution", r.status AS reconciliation_status,
       r."detectedOrderStatus", r.resolution, r."createdAt" AS reconciliation_at,
       CASE
         WHEN r.reason LIKE 'Gateway verified payment after order reached %' THEN 'order-state'
         WHEN r.reason LIKE 'Gateway verification completed after payment attempt reached %' THEN 'attempt-state'
         WHEN r.reason LIKE 'Gateway verified payment while payment aggregate was %' THEN 'payment-state'
         WHEN r.reason LIKE '%amount snapshots%' THEN 'amount-snapshot'
         WHEN r.id IS NOT NULL THEN 'other'
       END AS reconciliation_reason
FROM public.payments p
JOIN public.payment_attempts a ON a."paymentId" = p.id
LEFT JOIN public.payment_reconciliations r ON r."paymentAttemptId" = a.id
WHERE p."orderId" = ANY(:'order_ids'::uuid[])
ORDER BY p."orderId", a."createdAt", a.id;

\echo 'D. Order history, stock, campaign, wallet and refunds.'
SELECT h."orderId", h."fromStatus", h."toStatus", h."createdAt",
       coalesce(h.reason = 'Inventory reservation expired', false) AS reservation_expired
FROM public.order_status_history h
WHERE h."orderId" = ANY(:'order_ids'::uuid[])
ORDER BY h."orderId", h."createdAt";

SELECT m."referenceId" AS order_id, m."inventoryId", m.type,
       m."onHandDelta", m."reservedDelta", m."createdAt"
FROM public.inventory_movements m
WHERE m."referenceType" = 'ORDER' AND m."referenceId" = ANY(:'order_ids'::uuid[])
ORDER BY m."referenceId", m."createdAt";

SELECT o.id AS order_id, i."variantId", i.quantity, inv."onHand", inv.reserved,
       inv."onHand" - inv.reserved AS available_now
FROM public.orders o
JOIN public.order_items i ON i."orderId" = o.id
LEFT JOIN public.inventory inv ON inv."variantId" = i."variantId" AND inv."warehouseId" = o."warehouseId"
WHERE o.id = ANY(:'order_ids'::uuid[])
ORDER BY o.id, i."variantId";

SELECT "orderId", state, quantity FROM public.campaign_quota_allocations
WHERE "orderId" = ANY(:'order_ids'::uuid[]) ORDER BY "orderId", state;
SELECT "orderId", status, "amountToman", "createdAt", "resolvedAt" FROM public.wallet_reservations
WHERE "orderId" = ANY(:'order_ids'::uuid[]) ORDER BY "orderId", "createdAt";
SELECT p."orderId", f.status, f."amountToman", f."createdAt", f."confirmedAt"
FROM public.payment_refunds f JOIN public.payments p ON p.id = f."paymentId"
WHERE p."orderId" = ANY(:'order_ids'::uuid[]) ORDER BY p."orderId", f."createdAt";

\echo 'E. Outbox and delivery states. Payload, chat identifiers and error bodies excluded.'
SELECT "aggregateId", type, status, attempts, "createdAt", "processedAt", "lastError" IS NOT NULL AS has_error
FROM public.notification_outbox_events
WHERE "aggregateType" = 'ORDER' AND "aggregateId" = ANY(:'order_ids'::uuid[])
ORDER BY "aggregateId", "createdAt";
SELECT "orderId", channel, status, count(*) AS deliveries, sum(attempts) AS attempts,
       max("processedAt") AS last_processed_at, bool_or("lastError" IS NOT NULL) AS has_error
FROM public.admin_order_notification_deliveries
WHERE "orderId" = ANY(:'order_ids'::uuid[]) GROUP BY "orderId", channel, status;
SELECT "orderId", code, priority, "firstDetectedAt", "resolvedAt" FROM public.operational_incidents
WHERE "orderId" = ANY(:'order_ids'::uuid[]) ORDER BY "orderId", "firstDetectedAt";

ROLLBACK;
