BEGIN;

CREATE TYPE "SupplierPurchasePriceMode" AS ENUM ('FIXED', 'WEIGHTED', 'ESTIMATED');

ALTER TABLE "suppliers"
    ADD COLUMN "city" VARCHAR(100),
    ADD COLUMN "address" VARCHAR(500),
    ADD COLUMN "website" VARCHAR(2048),
    ADD COLUMN "preparationDays" INTEGER,
    ADD COLUMN "workingDays" INTEGER[] NOT NULL DEFAULT ARRAY[]::INTEGER[],
    ADD COLUMN "pausedUntil" DATE;

ALTER TABLE "products" ADD COLUMN "supplierPreparationDays" INTEGER;
ALTER TABLE "order_items" ADD COLUMN "supplierPreparationDaysSnapshot" INTEGER;

-- Supplier identity remains paired by order_items_supplier_snapshot_complete.
-- Only manual items are channel-restricted, including when a catalog cost is unknown.
CREATE OR REPLACE FUNCTION protect_manual_order_item_channel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source = 'MANUAL' AND EXISTS (
    SELECT 1 FROM "orders" WHERE "id" = NEW."orderId" AND channel = 'WEBSITE'
  ) THEN
    RAISE EXCEPTION 'A website order requires catalog items' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

ALTER TABLE "product_suppliers"
    ALTER COLUMN "supplierPriceToman" DROP NOT NULL,
    ADD COLUMN "priceMode" "SupplierPurchasePriceMode" NOT NULL DEFAULT 'FIXED';

-- Keep the same effective preference as the existing order query where historical
-- concurrent updates left more than one preferred supplier.
WITH ranked AS (
    SELECT ps."productId", ps."supplierId",
           row_number() OVER (
               PARTITION BY ps."productId"
               ORDER BY (ps."isActive" AND s."isActive" AND s."deletedAt" IS NULL) DESC,
                        ps."updatedAt" DESC, ps."supplierId"
           ) AS position
    FROM "product_suppliers" ps JOIN "suppliers" s ON s.id = ps."supplierId"
    WHERE ps."isPreferred"
)
UPDATE "product_suppliers" ps
SET "isPreferred" = false
FROM ranked
WHERE ranked."productId" = ps."productId" AND ranked."supplierId" = ps."supplierId"
  AND ranked.position > 1;

CREATE UNIQUE INDEX "product_suppliers_one_preferred_idx"
    ON "product_suppliers" ("productId") WHERE "isPreferred";

COMMIT;
