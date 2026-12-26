BEGIN;

ALTER TABLE "campaign_offer_commitments"
  ADD COLUMN "reversedMerchandiseToman" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "reversedShippingToman" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "fullyReversedAt" timestamptz(3),
  ADD CONSTRAINT "campaign_offer_commitments_reversal_check" CHECK (
    "reversedMerchandiseToman" BETWEEN 0 AND "merchandiseDiscountToman"
    AND "reversedShippingToman" BETWEEN 0 AND "shippingDiscountToman"
    AND ("fullyReversedAt" IS NOT NULL) = (
      "reversedMerchandiseToman" = "merchandiseDiscountToman"
      AND "reversedShippingToman" = "shippingDiscountToman"
    )
    AND (state = 'CAPTURED' OR ("reversedMerchandiseToman" = 0 AND "reversedShippingToman" = 0))
  );

ALTER TABLE "campaign_quota_allocations"
  ADD COLUMN "returnedQuantity" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "campaign_quota_allocations_return_quantity_check" CHECK (
    "returnedQuantity" BETWEEN 0 AND quantity
    AND (state = 'CAPTURED' OR "returnedQuantity" = 0)
  );

ALTER TABLE "payment_refunds" ADD COLUMN "orderReturnId" UUID,
  ADD CONSTRAINT "payment_refunds_orderReturnId_fkey"
    FOREIGN KEY ("orderReturnId") REFERENCES "order_returns"(id) ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE INDEX "payment_refunds_orderReturnId_idx" ON "payment_refunds"("orderReturnId");
CREATE UNIQUE INDEX "payment_refunds_active_return_key" ON "payment_refunds"("orderReturnId")
  WHERE "orderReturnId" IS NOT NULL AND status IN ('PENDING', 'CONFIRMED');

CREATE TABLE "campaign_return_adjustments" (
  "returnId" UUID PRIMARY KEY REFERENCES "order_returns"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "paymentRefundId" UUID REFERENCES "payment_refunds"(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  "allocations" JSONB NOT NULL CHECK (jsonb_typeof("allocations") = 'array'),
  "recordedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);

COMMIT;
