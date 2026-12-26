BEGIN;

CREATE TYPE "DedicatedStockDisposition" AS ENUM ('AVAILABLE', 'HELD');
CREATE TYPE "DedicatedSupplyPreference" AS ENUM ('SUPPLIER', 'DEDICATED');

ALTER TABLE product_variants
  ADD COLUMN "supplyPreference" "DedicatedSupplyPreference" NOT NULL DEFAULT 'SUPPLIER';

CREATE TABLE inventory_dedicated_lots (
  id uuid PRIMARY KEY,
  "inventoryId" uuid NOT NULL REFERENCES inventory(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  quantity integer NOT NULL CHECK (quantity >= 0),
  "weightGrams" numeric(15,3) NOT NULL CHECK ("weightGrams" >= 0),
  "purityPermille" integer CHECK ("purityPermille" BETWEEN 1 AND 1000),
  "purchaseCostToman" bigint CHECK ("purchaseCostToman" >= 0),
  disposition "DedicatedStockDisposition" NOT NULL,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((quantity = 0) = ("weightGrams" = 0)),
  CHECK (quantity > 0 OR ("purchaseCostToman" IS NOT NULL AND "purchaseCostToman" = 0))
);

CREATE INDEX inventory_dedicated_lots_inventory_idx
  ON inventory_dedicated_lots ("inventoryId", "createdAt" DESC, id DESC);

ALTER TABLE inventory_movements
  ADD COLUMN "dedicatedLotId" uuid REFERENCES inventory_dedicated_lots(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD COLUMN "dedicatedSnapshot" jsonb,
  ADD CONSTRAINT inventory_movements_dedicated_guard CHECK (
    ("dedicatedLotId" IS NULL AND "dedicatedSnapshot" IS NULL)
    OR ("dedicatedLotId" IS NOT NULL AND "dedicatedSnapshot" IS NOT NULL
      AND jsonb_typeof("dedicatedSnapshot") = 'object' AND "onHandDelta" = 0 AND "reservedDelta" = 0)
  );

CREATE INDEX inventory_movements_dedicated_history_idx
  ON inventory_movements ("dedicatedLotId", "createdAt" DESC, id DESC);

-- Legacy movements retain their lifecycle. Dedicated snapshots can only be appended.
CREATE TRIGGER inventory_dedicated_movements_append_only
  BEFORE UPDATE OF "dedicatedLotId", "dedicatedSnapshot", "inventoryId", "onHandDelta",
    "reservedDelta", "onHandAfter", "reservedAfter", "reason", "referenceId", "referenceType", "createdAt", id, type
  OR DELETE ON inventory_movements
  FOR EACH ROW WHEN (OLD."dedicatedLotId" IS NOT NULL)
  EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
