BEGIN;

-- Keep the provider reference data so a later verified payment can enter reconciliation.
ALTER TABLE "payment_attempts"
  DROP CONSTRAINT "payment_attempts_initiation_recovery_audit_valid",
  ADD CONSTRAINT "payment_attempts_initiation_recovery_audit_valid"
  CHECK (
    CASE
      WHEN "initiationRecoveryResolution" = 'GATEWAY_EXPIRED'
        OR "failureCode" = 'IRANDARGAH_EXPIRY_RECORDED'
      THEN
        "initiationRecoveryResolution" IS NOT DISTINCT FROM 'GATEWAY_EXPIRED'
        AND "provider" = 'irandargah'
        AND "status" IN ('FAILED', 'RECONCILIATION_REQUIRED', 'RECONCILED')
        AND "authority" IS NOT NULL
        AND "paymentUrl" IS NOT NULL
        AND "initiationRecoveryNote" IS NOT NULL
        AND length(btrim("initiationRecoveryNote")) >= 3
        AND "initiationRecoveryResolvedByUserId" IS NOT NULL
        AND "initiationRecoveryResolvedAt" IS NOT NULL
        AND "initiationRecoveryResolvedAt" >= "createdAt"
      ELSE (
        (
          "initiationRecoveryResolution" IS NULL
          AND "initiationRecoveryNote" IS NULL
          AND "initiationRecoveryResolvedByUserId" IS NULL
          AND "initiationRecoveryResolvedAt" IS NULL
          AND "failureCode" IS DISTINCT FROM 'INITIATION_RECOVERY_ABANDONED'
        )
        OR
        (
          "initiationRecoveryResolution" = 'ABANDONED'
          AND "status" = 'FAILED'
          AND "authority" IS NULL
          AND "paymentUrl" IS NULL
          AND "failureCode" = 'INITIATION_RECOVERY_ABANDONED'
          AND "failureMessage" IS NOT NULL
          AND "initiationRecoveryResolvedByUserId" IS NOT NULL
          AND "initiationRecoveryResolvedAt" IS NOT NULL
          AND "initiationRecoveryResolvedAt" >= "createdAt"
        )
        OR
        (
          "initiationRecoveryResolution" = 'REDIRECTED'
          AND "status" IN ('REDIRECTED', 'VERIFIED', 'FAILED', 'RECONCILIATION_REQUIRED', 'RECONCILED')
          AND "authority" IS NOT NULL
          AND "paymentUrl" IS NOT NULL
          AND "initiationRecoveryResolvedByUserId" IS NOT NULL
          AND "initiationRecoveryResolvedAt" IS NOT NULL
          AND "initiationRecoveryResolvedAt" >= "createdAt"
        )
      )
    END
  );

COMMIT;
