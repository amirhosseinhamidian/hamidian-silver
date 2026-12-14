ALTER TABLE "campaign_promotions" ADD COLUMN "v2PricingPolicy" JSONB,
  ADD CONSTRAINT "campaign_promotions_v2_pricing_policy_object"
    CHECK ("v2PricingPolicy" IS NULL OR jsonb_typeof("v2PricingPolicy") = 'object');

ALTER TABLE "campaign_promotions"
  DROP CONSTRAINT "campaign_promotions_limits_valid",
  ADD CONSTRAINT "campaign_promotions_limits_valid" CHECK (
    "value" >= 0 AND "minSubtotalToman" >= 0 AND "maxDiscountToman" > 0
    AND "maxDiscountBps" BETWEEN 1 AND 5000 AND "priority" BETWEEN 0 AND 100
    AND ("maxUses" IS NULL OR "maxUses" BETWEEN 1 AND 1000000)
    AND ("couponCode" IS NULL OR "maxUses" IS NOT NULL OR "v2PricingPolicy" IS NOT NULL)
    AND ("kind" <> 'PERCENT' OR "value" BETWEEN 1 AND 5000)
    AND ("kind" <> 'THRESHOLD' OR "minSubtotalToman" > 0)
    AND ("kind" <> 'FREE_SHIPPING' OR "value" = 0)
    AND ("kind" IN ('FREE_SHIPPING', 'FIXED_PRICE') OR "value" > 0)
    AND (CASE WHEN "kind" = 'BUNDLE' THEN cardinality("bundleProductIds") BETWEEN 2 AND 10
              ELSE cardinality("bundleProductIds") = 0 END)
  );
