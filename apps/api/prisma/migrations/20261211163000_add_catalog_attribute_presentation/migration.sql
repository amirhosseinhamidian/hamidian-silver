ALTER TABLE "catalog_attribute_versions"
  ADD COLUMN "showInProductForm" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "showOnProductPage" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "legacyTextKeys" VARCHAR(100)[] NOT NULL DEFAULT ARRAY[]::VARCHAR(100)[];
