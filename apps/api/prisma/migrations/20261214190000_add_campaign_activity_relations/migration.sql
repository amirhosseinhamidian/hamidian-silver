ALTER TABLE "campaigns"
  ADD COLUMN "activityVersion" INTEGER,
  ADD COLUMN "salesFestivalId" UUID;

ALTER TABLE "campaigns"
  ADD CONSTRAINT "campaigns_salesFestivalId_fkey"
    FOREIGN KEY ("salesFestivalId") REFERENCES "campaigns"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  ADD CONSTRAINT "campaigns_sales_festival_valid"
    CHECK ("salesFestivalId" IS NULL OR (
      "salesFestivalId" <> "id"
      AND "kind" = 'LEGACY'
      AND "managementPurpose" IS NOT DISTINCT FROM 'SALES'
    )),
  ADD CONSTRAINT "campaigns_activity_version_valid"
    CHECK ("activityVersion" IS NULL OR ("activityVersion" = 2 AND (
      "kind" = 'FESTIVAL'
      OR ("kind" = 'MARKETING' AND "marketingDestinationPath" IS NOT NULL)
      OR ("kind" = 'LEGACY' AND "managementPurpose" IS NOT DISTINCT FROM 'SALES')
    )));

CREATE INDEX "campaigns_salesFestivalId_idx" ON "campaigns"("salesFestivalId");
