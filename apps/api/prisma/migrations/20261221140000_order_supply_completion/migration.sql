BEGIN;

ALTER TABLE "orders"
  ADD COLUMN "supplyCompletedAt" TIMESTAMPTZ(3),
  ADD COLUMN "supplyCompletedById" UUID,
  ADD COLUMN "supplyIssueReason" VARCHAR(500),
  ADD COLUMN "supplyIssueFollowUpDay" DATE,
  ADD COLUMN "supplyRevision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "orders_supply_completion_valid" CHECK (
    "supplyRevision" >= 0
    AND ("supplyCompletedAt" IS NULL) = ("supplyCompletedById" IS NULL)
    AND ("supplyIssueReason" IS NULL) = ("supplyIssueFollowUpDay" IS NULL)
    AND ("supplyCompletedAt" IS NULL OR "supplyIssueReason" IS NULL)
  );

CREATE INDEX "orders_status_supplyCompletedAt_idx" ON "orders" ("status", "supplyCompletedAt");

COMMIT;
