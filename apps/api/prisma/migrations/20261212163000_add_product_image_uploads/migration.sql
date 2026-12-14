CREATE TABLE "product_image_uploads" (
    "id" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "sessionId" UUID NOT NULL,
    "productId" UUID,
    "supplierDraftId" UUID,
    "fingerprint" VARCHAR(64),
    "storageKey" VARCHAR(500),
    "originalName" VARCHAR(255),
    "mimeType" VARCHAR(100),
    "sizeBytes" INTEGER,
    "cancelledAt" TIMESTAMPTZ(3),
    "attachedAt" TIMESTAMPTZ(3),
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "product_image_uploads_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "product_image_uploads_actorId_sessionId_idx"
    ON "product_image_uploads"("actorId", "sessionId");
CREATE INDEX "product_image_uploads_expiresAt_idx"
    ON "product_image_uploads"("expiresAt");
