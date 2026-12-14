CREATE TABLE "product_form_templates" (
    "id" UUID NOT NULL,
    "title" VARCHAR(100) NOT NULL,
    "categoryId" UUID,
    "sizeGroupId" UUID,
    "defaultPlatingType" "PlatingType",
    "attributes" JSONB NOT NULL DEFAULT '[]',
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "revision" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "product_form_templates_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_form_templates_default_active" CHECK (NOT "isDefault" OR "isActive"),
    CONSTRAINT "product_form_templates_categoryId_fkey" FOREIGN KEY ("categoryId") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    CONSTRAINT "product_form_templates_sizeGroupId_fkey" FOREIGN KEY ("sizeGroupId") REFERENCES "size_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

CREATE INDEX "product_form_templates_categoryId_idx" ON "product_form_templates"("categoryId");
CREATE INDEX "product_form_templates_sizeGroupId_idx" ON "product_form_templates"("sizeGroupId");
CREATE UNIQUE INDEX "product_form_templates_category_default" ON "product_form_templates"("categoryId")
    WHERE "isActive" AND "isDefault" AND "categoryId" IS NOT NULL;
CREATE UNIQUE INDEX "product_form_templates_general_default" ON "product_form_templates"("isDefault")
    WHERE "isActive" AND "isDefault" AND "categoryId" IS NULL;
