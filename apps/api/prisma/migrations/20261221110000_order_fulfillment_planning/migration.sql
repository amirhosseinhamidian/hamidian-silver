BEGIN;

ALTER TABLE "site_settings"
  ADD COLUMN "orderPlanningWorkingDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
  ADD COLUMN "orderPlanningHolidays" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "orderPlanningSupplyDays" INTEGER,
  ADD COLUMN "orderPlanningDispatchDays" INTEGER,
  ADD COLUMN "orderPlanningCalendarRevision" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "site_settings_order_planning_valid" CHECK (
    "orderPlanningWorkingDays" <@ ARRAY[1, 2, 3, 4, 5, 6, 7]
    AND cardinality("orderPlanningHolidays") <= 120
    AND "orderPlanningSupplyDays" BETWEEN 0 AND 365
    AND "orderPlanningDispatchDays" BETWEEN 0 AND 365
    AND "orderPlanningCalendarRevision" >= 0
  );

CREATE TABLE "order_fulfillment_plans" (
  "orderId" UUID PRIMARY KEY REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "supplyDay" DATE NOT NULL,
  "dispatchDay" DATE,
  "supplyOwnerId" UUID,
  "dispatchOwnerId" UUID,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  CONSTRAINT "order_fulfillment_plan_dates_valid" CHECK ("dispatchDay" >= "supplyDay")
);

CREATE INDEX "order_fulfillment_plans_supplyDay_idx" ON "order_fulfillment_plans" ("supplyDay");
CREATE INDEX "order_fulfillment_plans_dispatchDay_idx" ON "order_fulfillment_plans" ("dispatchDay");
CREATE INDEX "order_fulfillment_plans_supplyOwnerId_idx" ON "order_fulfillment_plans" ("supplyOwnerId");
CREATE INDEX "order_fulfillment_plans_dispatchOwnerId_idx" ON "order_fulfillment_plans" ("dispatchOwnerId");

CREATE TABLE "order_fulfillment_plan_changes" (
  "orderId" UUID NOT NULL REFERENCES "order_fulfillment_plans"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE,
  "revision" INTEGER NOT NULL CHECK ("revision" > 0),
  "actorId" UUID NOT NULL,
  "mode" VARCHAR(12) NOT NULL CHECK ("mode" IN ('SUGGESTED', 'MANUAL')),
  "reason" VARCHAR(500),
  "before" JSONB,
  "after" JSONB NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY ("orderId", "revision"),
  CONSTRAINT "order_fulfillment_plan_change_reason_required" CHECK (
    ("revision" = 1 AND "before" IS NULL)
    OR ("revision" > 1 AND "before" IS NOT NULL AND "reason" IS NOT NULL AND char_length(trim("reason")) >= 3)
  )
);

COMMIT;
