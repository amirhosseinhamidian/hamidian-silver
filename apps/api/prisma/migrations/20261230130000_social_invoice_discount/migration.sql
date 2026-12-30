BEGIN;

-- The existing financial checks still bound the discount and reconcile the total.
ALTER TABLE "orders"
  DROP CONSTRAINT "orders_sales_channel_check",
  ADD CONSTRAINT "orders_sales_channel_check" CHECK (
    ("channel" = 'WEBSITE' AND "socialRequestId" IS NULL AND "socialRequestHash" IS NULL
      AND "socialContact" IS NULL AND "socialCustomerName" IS NULL AND "customerSmsEnabled")
    OR ("channel" <> 'WEBSITE' AND "socialRequestId" IS NOT NULL AND "socialRequestHash" IS NOT NULL
      AND "socialCustomerName" IS NOT NULL AND "walletAppliedToman" = 0
      AND "referralDiscountToman" = 0 AND "referralCheckoutAttributionId" IS NULL
      AND NOT "campaignQuotaRestricted" AND "shippingTotalToman" = 0
      AND "shippingPricingModeSnapshot" IS NOT DISTINCT FROM 'COLLECT')
  );

COMMIT;
