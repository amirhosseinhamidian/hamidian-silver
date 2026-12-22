BEGIN;

CREATE TYPE "OrderItemRevisionKind" AS ENUM ('REPLACEMENT', 'STOCK_SOURCE');
ALTER TABLE order_item_replacements ADD COLUMN kind "OrderItemRevisionKind" NOT NULL DEFAULT 'REPLACEMENT';

CREATE TYPE "OrderStockSource" AS ENUM ('SUPPLIER', 'DEDICATED');
CREATE TYPE "OrderDedicatedStockState" AS ENUM ('RESERVED', 'RELEASED', 'SOLD', 'RESTORED');

ALTER TABLE inventory_dedicated_lots ADD COLUMN reserved integer NOT NULL DEFAULT 0,
  ADD CONSTRAINT inventory_dedicated_lots_reserved_check CHECK (reserved BETWEEN 0 AND quantity);
ALTER TABLE order_items ADD COLUMN "stockSource" "OrderStockSource",
  ADD COLUMN "stockSupplierSnapshot" jsonb,
  ADD COLUMN "dedicatedStockRevision" integer NOT NULL DEFAULT 0;

CREATE TABLE order_dedicated_stock_allocations (
  id uuid PRIMARY KEY,
  "orderItemId" uuid NOT NULL REFERENCES order_items(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "lotId" uuid NOT NULL REFERENCES inventory_dedicated_lots(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  revision integer NOT NULL CHECK (revision > 0),
  quantity integer NOT NULL CHECK (quantity > 0),
  "weightGrams" numeric(15,3) NOT NULL CHECK ("weightGrams" >= 0),
  "costToman" bigint CHECK ("costToman" >= 0),
  state "OrderDedicatedStockState" NOT NULL DEFAULT 'RESERVED',
  "accountedReturn" integer NOT NULL DEFAULT 0 CHECK ("accountedReturn" BETWEEN 0 AND quantity),
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX order_dedicated_allocations_item_idx
  ON order_dedicated_stock_allocations ("orderItemId", state, "createdAt", id);
CREATE INDEX order_dedicated_allocations_lot_idx
  ON order_dedicated_stock_allocations ("lotId", state);

COMMIT;
