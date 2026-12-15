BEGIN;

ALTER TABLE "order_price_quotes" DROP CONSTRAINT "order_price_quotes_amounts_valid";
ALTER TABLE "order_price_quotes" ADD CONSTRAINT "order_price_quotes_amounts_valid" CHECK (
  "merchandiseDiscountToman" >= 0 AND "shippingDiscountToman" >= 0 AND (
    CASE WHEN "campaignId" IS NULL AND ("merchandiseDiscountToman" > 0 OR "shippingDiscountToman" > 0)
      THEN CASE WHEN "snapshot"->'version' = '2'::jsonb
          AND jsonb_typeof("snapshot"->'offerPlan'->'offers') = 'array'
        THEN jsonb_array_length("snapshot"->'offerPlan'->'offers') > 0
        ELSE FALSE END
      ELSE ("campaignId" IS NOT NULL) = ("merchandiseDiscountToman" > 0 OR "shippingDiscountToman" > 0)
        AND ("merchandiseDiscountToman" = 0 OR "shippingDiscountToman" = 0)
    END
  )
);

CREATE TABLE "campaign_offer_commitments" (
  "orderId" UUID NOT NULL,
  "campaignId" UUID NOT NULL,
  "merchandiseDiscountToman" INTEGER NOT NULL,
  "shippingDiscountToman" INTEGER NOT NULL,
  "state" "CampaignQuotaAllocationState" NOT NULL DEFAULT 'RESERVED',
  CONSTRAINT "campaign_offer_commitments_pkey" PRIMARY KEY ("orderId", "campaignId"),
  CONSTRAINT "campaign_offer_commitments_amount_check" CHECK (
    "merchandiseDiscountToman" >= 0 AND "shippingDiscountToman" >= 0 AND
    "merchandiseDiscountToman"::bigint + "shippingDiscountToman" BETWEEN 1 AND 2147483647
  ),
  CONSTRAINT "campaign_offer_commitments_orderId_fkey" FOREIGN KEY ("orderId")
    REFERENCES "order_price_quotes"("orderId") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campaign_offer_commitments_campaignId_fkey" FOREIGN KEY ("campaignId")
    REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "campaign_offer_commitments_campaignId_state_idx"
  ON "campaign_offer_commitments"("campaignId", "state");

COMMIT;
