ALTER TABLE "payment_reconciliations"
  DROP CONSTRAINT "payment_reconciliations_external_refund_reference_valid",
  ADD CONSTRAINT "payment_reconciliations_resolution_evidence_valid"
  CHECK (
    ("status" = 'OPEN' AND "externalReference" IS NULL)
    OR (
      "status" = 'RESOLVED'
      AND "resolution" IS NOT DISTINCT FROM 'REFUNDED_EXTERNALLY'
      AND "externalReference" IS NOT NULL
    )
    OR (
      "status" = 'RESOLVED'
      AND "resolution" IS NOT DISTINCT FROM 'ORDER_RECOVERED'
      AND "externalReference" IS NULL
      AND "resolvedAt" IS NOT NULL
      AND length(btrim(coalesce("resolutionNote", ''))) >= 3
    )
  ) NOT VALID;
