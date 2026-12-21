BEGIN;

ALTER TABLE "payments" ADD COLUMN "verifiedReceivedToman" INTEGER;

ALTER TABLE "payments"
  ADD CONSTRAINT "payments_verified_receipt_capacity_valid"
  CHECK ("verifiedReceivedToman" IS NULL OR "verifiedReceivedToman" >= 0) NOT VALID,
  ADD CONSTRAINT "payments_refund_capacity_valid"
  CHECK (
    "amountToman" >= 0 AND "refundedAmountToman" >= 0
    AND "refundAllocatedToman" >= "refundedAmountToman"
    AND "refundAllocatedToman" <= COALESCE("verifiedReceivedToman", "amountToman")
  ) NOT VALID;

ALTER TABLE "payments" VALIDATE CONSTRAINT "payments_verified_receipt_capacity_valid";
ALTER TABLE "payments" VALIDATE CONSTRAINT "payments_refund_capacity_valid";
ALTER TABLE "payments" DROP CONSTRAINT "payments_amounts_consistent";

CREATE TABLE "order_item_replacements" (
    "id" UUID PRIMARY KEY,
    "orderItemId" UUID NOT NULL REFERENCES "order_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "actorUserId" UUID NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "request" JSONB NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "totalBefore" INTEGER NOT NULL CHECK ("totalBefore" >= 0),
    "totalAfter" INTEGER NOT NULL CHECK ("totalAfter" >= 0),
    "occurredAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX "order_item_replacements_orderItemId_occurredAt_idx"
    ON "order_item_replacements"("orderItemId", "occurredAt");

-- A manual replacement can only be attached to an existing website order line through its
-- audited revision. Creation through the customer checkout remains catalog-only.
CREATE OR REPLACE FUNCTION protect_manual_order_item_channel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.source = 'MANUAL' AND EXISTS (
    SELECT 1 FROM "orders" WHERE "id" = NEW."orderId" AND channel = 'WEBSITE'
  ) THEN
    IF TG_OP <> 'UPDATE' THEN
      RAISE EXCEPTION 'A website order requires catalog items' USING ERRCODE = 'check_violation';
    END IF;
    IF NEW."orderId" IS DISTINCT FROM OLD."orderId" OR NOT EXISTS (
      SELECT 1 FROM "order_item_replacements" r
      WHERE r."orderItemId" = OLD.id AND r."after"->>'source' = 'MANUAL'
    ) THEN
      RAISE EXCEPTION 'Manual replacement requires an audited order item revision' USING ERRCODE = 'check_violation';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

ALTER TYPE "OrderReturnDisposition" ADD VALUE 'RECEIVED_NO_RESTOCK';

COMMIT;
