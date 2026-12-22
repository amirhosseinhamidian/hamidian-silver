ALTER TABLE "site_settings"
  ADD COLUMN "dedicatedStockGoalGrams" DECIMAL(15,3),
  ADD COLUMN "dedicatedStockGoalVersion" INTEGER NOT NULL DEFAULT 0;

ALTER TABLE "site_settings"
  ADD CONSTRAINT "site_settings_dedicated_stock_goal_positive"
  CHECK ("dedicatedStockGoalGrams" > 0);

CREATE INDEX "inventory_movements_dedicated_report_idx"
  ON "inventory_movements" ("createdAt" DESC, "id" DESC)
  WHERE "dedicatedLotId" IS NOT NULL;
