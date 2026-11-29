ALTER TABLE "wallet_lots"
  ALTER COLUMN "expiresAt" DROP NOT NULL,
  DROP CONSTRAINT "wallet_lots_dates_valid",
  ADD CONSTRAINT "wallet_lots_dates_valid" CHECK (
    CASE WHEN "expiresAt" IS NULL THEN
      source = 'PURCHASE' AND "activatedAt" IS NULL
      AND "availableToman" = 0 AND "reservedToman" = 0
      AND "capturedToman" = 0 AND "expiredToman" = 0
    ELSE
      "expiresAt" > "createdAt"
      AND ("activatedAt" IS NULL OR "activatedAt" >= "createdAt" AND "activatedAt" < "expiresAt")
    END
  );
