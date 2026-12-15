ALTER TABLE "campaigns"
  DROP CONSTRAINT "campaigns_valid_activity_archive",
  ADD CONSTRAINT "campaigns_valid_activity_archive"
    CHECK (
      "archivedAt" IS NULL OR (
        "status" = 'ENDED'
        AND (
          "kind" = 'FESTIVAL'
          OR ("kind" = 'MARKETING' AND "marketingDestinationPath" IS NOT NULL)
          OR "managementPurpose" IS NOT DISTINCT FROM 'SALES'
        )
      )
    );
