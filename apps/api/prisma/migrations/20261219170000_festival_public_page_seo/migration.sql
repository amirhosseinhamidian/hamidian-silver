ALTER TYPE "SeoRedirectEntityType" ADD VALUE 'CAMPAIGN_LANDING';

ALTER TABLE "campaign_landings"
  ADD COLUMN "seoTitle" VARCHAR(150),
  ADD COLUMN "seoDescription" VARCHAR(320),
  ADD COLUMN "shareImageId" UUID,
  ADD COLUMN "prelaunchEnabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "seoApprovedRevision" INTEGER;
