CREATE TYPE "CampaignSalesScopeMode" AS ENUM ('FIXED', 'DYNAMIC');

ALTER TABLE "campaigns"
  ADD COLUMN "salesScopeMode" "CampaignSalesScopeMode",
  DROP CONSTRAINT "campaigns_valid_scope",
  ADD CONSTRAINT "campaigns_valid_scope" CHECK (
    (
      "allProducts" = (cardinality("productIds") + cardinality("categoryIds") = 0)
    ) OR (
      "managementPurpose" IS NOT DISTINCT FROM 'SALES'::"CampaignManagementPurpose"
      AND "activityVersion" IS NOT DISTINCT FROM 2
      AND "status" IN ('DRAFT', 'ENDED')
      AND "salesScopeMode" IS NULL
      AND NOT "allProducts"
      AND cardinality("productIds") + cardinality("categoryIds") = 0
    )
  ),
  ADD CONSTRAINT "campaigns_valid_sales_scope_mode" CHECK (
    "salesScopeMode" IS NULL OR (
      "managementPurpose" IS NOT DISTINCT FROM 'SALES'::"CampaignManagementPurpose"
      AND "activityVersion" IS NOT DISTINCT FROM 2
      AND (cardinality("productIds") = 0 OR cardinality("categoryIds") = 0)
    )
  );
