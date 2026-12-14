CREATE TABLE "catalog_creation_receipts" (
    "actorId" UUID NOT NULL,
    "scope" VARCHAR(64) NOT NULL,
    "key" UUID NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "response" JSONB,
    "expiresAt" TIMESTAMPTZ(3) NOT NULL,
    CONSTRAINT "catalog_creation_receipts_pkey" PRIMARY KEY ("actorId", "scope", "key")
);

CREATE INDEX "catalog_creation_receipts_expiresAt_idx" ON "catalog_creation_receipts"("expiresAt");
