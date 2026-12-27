CREATE TYPE "StoreMaintenanceMode" AS ENUM ('NORMAL', 'DRAIN', 'MAINTENANCE');

ALTER TABLE "site_settings"
  ADD COLUMN "storeMaintenanceMode" "StoreMaintenanceMode" NOT NULL DEFAULT 'NORMAL',
  ADD COLUMN "storeWebsiteOrdersPaused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "storeNewPaymentsPaused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "storeSocialOrdersPaused" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "storeMaintenanceMessage" VARCHAR(500),
  ADD COLUMN "storeMaintenanceUntil" TIMESTAMPTZ(3),
  ADD COLUMN "storeMaintenanceRevision" INTEGER NOT NULL DEFAULT 0;
