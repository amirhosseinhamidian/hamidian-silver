BEGIN;

ALTER TABLE "campaign_quotas" ADD COLUMN "variantId" UUID;
CREATE UNIQUE INDEX "product_variants_id_productId_key" ON "product_variants"("id", "productId");
ALTER TABLE "campaign_quotas" ADD CONSTRAINT "campaign_quotas_variantId_productId_fkey"
  FOREIGN KEY ("variantId", "productId") REFERENCES "product_variants"("id", "productId")
  ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE UNIQUE INDEX "campaign_quotas_campaignId_productId_variantId_key"
  ON "campaign_quotas"("campaignId", "productId", "variantId");
CREATE UNIQUE INDEX "campaign_quotas_shared_bucket_key"
  ON "campaign_quotas"("campaignId", "productId") WHERE "variantId" IS NULL;
DROP INDEX "campaign_quotas_campaignId_productId_key";

ALTER TABLE "campaign_quota_changes"
  ADD COLUMN "manualDelta" INTEGER,
  ADD COLUMN "reason" VARCHAR(500),
  ADD COLUMN "requestId" UUID;
CREATE UNIQUE INDEX "campaign_quota_changes_quotaId_requestId_key"
  ON "campaign_quota_changes"("quotaId", "requestId");

COMMIT;
