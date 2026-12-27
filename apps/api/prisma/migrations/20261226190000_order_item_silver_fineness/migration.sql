ALTER TABLE "order_items"
  ADD COLUMN "silverFinenessPermilleSnapshot" INTEGER,
  ADD COLUMN "silverFinenessCaptured" BOOLEAN NOT NULL DEFAULT false,
  ADD CONSTRAINT "order_items_silver_fineness_snapshot_check" CHECK (
    "silverFinenessPermilleSnapshot" IS NULL OR (
      "silverFinenessCaptured" AND "silverFinenessPermilleSnapshot" BETWEEN 1 AND 1000
    )
  );
