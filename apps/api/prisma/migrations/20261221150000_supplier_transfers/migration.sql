CREATE TYPE "SupplierTransferNature" AS ENUM ('PURCHASE', 'ADVANCE', 'INVENTORY');
CREATE TYPE "SupplierDocumentCategory" AS ENUM ('RECEIPT', 'INVOICE');

CREATE TABLE "supplier_transfers" (
    "id" UUID NOT NULL,
    "supplierId" UUID NOT NULL REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "accountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "paidDay" DATE NOT NULL,
    "amountToman" BIGINT NOT NULL CHECK ("amountToman" > 0),
    "purchaseDay" DATE,
    "purchaseToman" BIGINT CHECK ("purchaseToman" > 0),
    "nature" "SupplierTransferNature" NOT NULL DEFAULT 'PURCHASE',
    "note" VARCHAR(500),
    "journalId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "supplier_transfers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "supplier_transfers_paidDay_id_idx" ON "supplier_transfers"("paidDay", "id");
CREATE INDEX "supplier_transfers_supplierId_paidDay_id_idx" ON "supplier_transfers"("supplierId", "paidDay", "id");
CREATE INDEX "supplier_transfers_accountId_paidDay_idx" ON "supplier_transfers"("accountId", "paidDay");

CREATE TABLE "supplier_transfer_revisions" (
    "id" UUID NOT NULL,
    "transferId" UUID NOT NULL REFERENCES "supplier_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(500),
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "supplier_transfer_revisions_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "supplier_transfer_revisions_transferId_version_key"
  ON "supplier_transfer_revisions"("transferId", "version");

CREATE TABLE "supplier_transfer_returns" (
    "id" UUID NOT NULL,
    "transferId" UUID NOT NULL REFERENCES "supplier_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "accountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "returnedDay" DATE NOT NULL,
    "amountToman" BIGINT NOT NULL CHECK ("amountToman" > 0),
    "reason" VARCHAR(500) NOT NULL,
    "actorId" UUID NOT NULL,
    "journalId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "supplier_transfer_returns_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "supplier_transfer_returns_returnedDay_transferId_idx"
  ON "supplier_transfer_returns"("returnedDay", "transferId");
CREATE INDEX "supplier_transfer_returns_transferId_returnedDay_idx"
  ON "supplier_transfer_returns"("transferId", "returnedDay");

ALTER TABLE "finance_documents"
    ALTER COLUMN "eventId" DROP NOT NULL,
    ADD COLUMN "supplierTransferId" UUID REFERENCES "supplier_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    ADD COLUMN "category" "SupplierDocumentCategory",
    ADD CONSTRAINT "finance_documents_single_owner_check" CHECK (
      ("eventId" IS NOT NULL AND "supplierTransferId" IS NULL AND "category" IS NULL) OR
      ("eventId" IS NULL AND "supplierTransferId" IS NOT NULL AND "category" IS NOT NULL)
    );
CREATE UNIQUE INDEX "finance_docs_supplier_category_hash_key"
  ON "finance_documents"("supplierTransferId", "category", "contentHash");
