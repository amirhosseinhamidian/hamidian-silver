BEGIN;

ALTER TABLE "wallet_notification_settings" ALTER COLUMN "expiryNoticeDays" SET DEFAULT 7;

-- Keep settings that have already been saved through the admin panel.
UPDATE "wallet_notification_settings"
SET "expiryNoticeDays" = 7, version = version + 1
WHERE id = 1 AND version = 1 AND "expiryNoticeDays" = 30 AND "expiryUrgentDays" = 7;

COMMIT;
