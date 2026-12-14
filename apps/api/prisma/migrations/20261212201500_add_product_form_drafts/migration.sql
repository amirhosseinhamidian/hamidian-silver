CREATE TABLE "product_form_drafts" (
    "id" UUID NOT NULL,
    "ownerId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "schemaVersion" INTEGER NOT NULL DEFAULT 1,
    "title" VARCHAR(220) NOT NULL,
    "payload" JSONB NOT NULL,
    "images" JSONB NOT NULL,
    "supplierDraftId" UUID,
    "duplicateFromId" UUID,
    "productId" UUID,
    "deletedAt" TIMESTAMPTZ(3),
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "product_form_drafts_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "product_form_drafts_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "product_form_drafts_ownerId_updatedAt_id_idx"
    ON "product_form_drafts"("ownerId", "updatedAt", "id");
CREATE INDEX "product_form_drafts_expiresAt_idx"
    ON "product_form_drafts"("expiresAt");
