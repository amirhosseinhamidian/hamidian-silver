BEGIN;

CREATE TYPE "ProductRelationKind" AS ENUM ('RELATED', 'COMPLEMENT');

ALTER TABLE "product_relations"
  ADD COLUMN "kind" "ProductRelationKind" NOT NULL DEFAULT 'RELATED',
  ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0,
  DROP CONSTRAINT "product_relations_pkey",
  DROP CONSTRAINT "product_relations_distinct_products_check",
  ADD CONSTRAINT "product_relations_distinct_products_check" CHECK (
    ("kind" = 'RELATED' AND "sourceProductId" < "targetProductId")
    OR ("kind" = 'COMPLEMENT' AND "sourceProductId" <> "targetProductId")
  ),
  ADD CONSTRAINT "product_relations_pkey" PRIMARY KEY ("kind", "sourceProductId", "targetProductId");

CREATE TABLE "product_complement_rules" (
  "id" UUID NOT NULL,
  "sourceCategoryId" UUID NOT NULL,
  "targetCategoryId" UUID NOT NULL,
  "priority" INTEGER NOT NULL DEFAULT 0,
  "isActive" BOOLEAN NOT NULL DEFAULT true,
  "sourceAbsentAttributeCode" VARCHAR(64),
  "sourceOpeningAttributeCode" VARCHAR(64),
  "targetWidthAttributeCode" VARCHAR(64),
  "requireKnownFit" BOOLEAN NOT NULL DEFAULT false,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMPTZ(3) NOT NULL,
  CONSTRAINT "product_complement_rules_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "product_complement_rules_sourceCategoryId_fkey"
    FOREIGN KEY ("sourceCategoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_complement_rules_targetCategoryId_fkey"
    FOREIGN KEY ("targetCategoryId") REFERENCES "categories"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  CONSTRAINT "product_complement_rules_fit_check" CHECK (
    ("sourceOpeningAttributeCode" IS NOT NULL AND "targetWidthAttributeCode" IS NOT NULL)
    OR ("sourceOpeningAttributeCode" IS NULL AND "targetWidthAttributeCode" IS NULL AND NOT "requireKnownFit")
  )
);

CREATE INDEX "product_complement_rules_sourceCategoryId_isActive_priority_idx"
  ON "product_complement_rules"("sourceCategoryId", "isActive", "priority");
CREATE INDEX "product_complement_rules_targetCategoryId_idx"
  ON "product_complement_rules"("targetCategoryId");

COMMIT;
