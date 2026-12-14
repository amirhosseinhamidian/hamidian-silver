ALTER TYPE "PromotionKind" ADD VALUE 'FIXED_PRICE';

ALTER TABLE "products" ADD COLUMN "campaignBasePriceToman" INTEGER,
  ADD CONSTRAINT "products_campaign_base_price_positive" CHECK ("campaignBasePriceToman" > 0);
ALTER TABLE "product_variants" ADD COLUMN "campaignBasePriceToman" INTEGER,
  ADD CONSTRAINT "product_variants_campaign_base_price_positive" CHECK ("campaignBasePriceToman" > 0);

CREATE TABLE "campaign_base_price_history" (
  "id" UUID NOT NULL PRIMARY KEY,
  "productId" UUID NOT NULL,
  "variantId" UUID,
  "actorUserId" UUID NOT NULL,
  "previousToman" INTEGER,
  "newToman" INTEGER,
  "ordinaryToman" INTEGER,
  "reason" VARCHAR(500) NOT NULL,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "campaign_base_price_history_productId_fkey"
    FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campaign_base_price_history_variantId_fkey"
    FOREIGN KEY ("variantId") REFERENCES "product_variants"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  CONSTRAINT "campaign_base_price_history_actorUserId_fkey"
    FOREIGN KEY ("actorUserId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "campaign_base_price_history_productId_createdAt_idx" ON "campaign_base_price_history"("productId", "createdAt");
CREATE INDEX "campaign_base_price_history_variantId_idx" ON "campaign_base_price_history"("variantId");
CREATE INDEX "campaign_base_price_history_actorUserId_idx" ON "campaign_base_price_history"("actorUserId");
