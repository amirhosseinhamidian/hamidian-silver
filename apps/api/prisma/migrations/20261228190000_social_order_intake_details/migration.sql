ALTER TABLE "orders" ADD COLUMN "socialOrderDate" DATE;
ALTER TABLE "order_addresses" ALTER COLUMN "postalCode" DROP NOT NULL;
ALTER TABLE "shipping_carriers" ADD COLUMN "storefrontEnabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "shipping_carriers" DROP CONSTRAINT "shipping_carriers_pricing_values_check";
ALTER TABLE "shipping_carriers" ADD CONSTRAINT "shipping_carriers_pricing_values_check"
  CHECK (
    ("pricingMode" IN ('FREE', 'COLLECT') AND "baseCostToman" = 0 AND "thresholdToman" IS NULL AND "discountedCostToman" IS NULL)
    OR
    ("pricingMode" = 'FIXED' AND "baseCostToman" > 0 AND (
      ("thresholdToman" IS NULL AND "discountedCostToman" IS NULL)
      OR
      ("thresholdToman" > 0 AND "discountedCostToman" >= 0 AND "discountedCostToman" < "baseCostToman")
    ))
  );

CREATE TABLE "daily_purchase_digest_deliveries" (
  "day" DATE NOT NULL,
  "part" INTEGER NOT NULL,
  "telegramChatId" VARCHAR(32) NOT NULL,
  "message" TEXT,
  "status" "NotificationOutboxStatus" NOT NULL DEFAULT 'PENDING',
  "claimedAt" TIMESTAMPTZ(3),
  "processedAt" TIMESTAMPTZ(3),
  CONSTRAINT "daily_purchase_digest_deliveries_pkey" PRIMARY KEY ("day", "part")
);
