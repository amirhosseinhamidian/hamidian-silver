ALTER TYPE "NotificationOutboxEventType" ADD VALUE 'WALLET_CREDIT_EXPIRING';

ALTER TABLE "notification_outbox_events"
  DROP CONSTRAINT "notification_outbox_events_lifecycle_valid",
  ADD CONSTRAINT "notification_outbox_events_lifecycle_valid" CHECK (
    ("status"::text IN ('PENDING', 'FAILED', 'UNKNOWN')
      AND "claimedAt" IS NULL AND "processedAt" IS NULL)
    OR ("status"::text IN ('PROCESSING', 'DISPATCHING')
      AND "claimedAt" IS NOT NULL AND "processedAt" IS NULL)
    OR (("status"::text = 'SENT' OR ("status"::text = 'SKIPPED'
      AND "type"::text IN ('WALLET_CREDIT_ACTIVATED', 'WALLET_CREDIT_EXPIRING')))
      AND "claimedAt" IS NULL AND "processedAt" IS NOT NULL)
  );

ALTER TABLE "wallet_notification_settings"
  ADD COLUMN "expirySmsEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "expirySmsNoticeDays" INTEGER NOT NULL DEFAULT 7,
  ADD COLUMN "expirySmsConsentKey" UUID,
  ADD COLUMN "expirySmsTemplateVersion" VARCHAR(32),
  ADD CONSTRAINT "wallet_notification_settings_expiry_sms_valid" CHECK (
    "expirySmsNoticeDays" BETWEEN 1 AND 90
    AND "expirySmsEnabled" = ("expirySmsConsentKey" IS NOT NULL)
    AND "expirySmsEnabled" = ("expirySmsTemplateVersion" IS NOT NULL)
  );

ALTER TABLE "wallet_notification_preferences"
  ADD COLUMN "expirySmsEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "expirySmsConsentKey" UUID,
  ADD CONSTRAINT "wallet_notification_preferences_expiry_sms_valid" CHECK (
    "expirySmsEnabled" = ("expirySmsConsentKey" IS NOT NULL)
  );

CREATE INDEX "wallet_lots_expiry_sms_due_idx" ON "wallet_lots"("expiresAt", "id")
  WHERE "availableToman" > 0 AND "activatedAt" IS NOT NULL;
