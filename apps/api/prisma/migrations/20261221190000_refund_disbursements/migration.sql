BEGIN;

ALTER TABLE "payment_refunds"
  ADD COLUMN "disbursedToman" INTEGER NOT NULL DEFAULT 0,
  ADD CONSTRAINT "payment_refunds_disbursed_amount_valid"
    CHECK ("disbursedToman" >= 0 AND "disbursedToman" <= "amountToman");

CREATE TABLE "refund_disbursements" (
  "id" UUID NOT NULL PRIMARY KEY,
  "refundId" UUID NOT NULL REFERENCES "payment_refunds"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "accountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "paidDay" DATE NOT NULL,
  "amountToman" INTEGER NOT NULL CHECK ("amountToman" > 0),
  "reference" VARCHAR(120),
  "referenceKey" VARCHAR(160),
  "receiptHash" CHAR(64) NOT NULL,
  "note" VARCHAR(1000),
  "actorId" UUID NOT NULL,
  "journalId" UUID,
  "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "refund_disbursements_referenceKey_key" ON "refund_disbursements"("referenceKey");
CREATE UNIQUE INDEX "refund_disbursements_receiptHash_key" ON "refund_disbursements"("receiptHash");
CREATE INDEX "refund_disbursements_paidDay_id_idx" ON "refund_disbursements"("paidDay", "id");
CREATE INDEX "refund_disbursements_refundId_createdAt_idx" ON "refund_disbursements"("refundId", "createdAt");
CREATE INDEX "refund_disbursements_accountId_paidDay_idx" ON "refund_disbursements"("accountId", "paidDay");

ALTER TABLE "finance_documents"
  ADD COLUMN "refundDisbursementId" UUID REFERENCES "refund_disbursements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_documents"
  DROP CONSTRAINT "finance_documents_single_owner_check",
  ADD CONSTRAINT "finance_documents_single_owner_check" CHECK (
    num_nonnulls("eventId", "supplierTransferId", "platingExpenseId", "currentExpenseId", "refundDisbursementId") = 1
    AND ("supplierTransferId" IS NOT NULL) = ("category" IS NOT NULL)
  );
CREATE UNIQUE INDEX "finance_docs_refund_disbursement_hash_key" ON "finance_documents"("refundDisbursementId", "contentHash");

COMMIT;
