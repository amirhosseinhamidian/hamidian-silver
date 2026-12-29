ALTER TABLE "payment_receipt_proofs" ADD COLUMN "socialReceiptImageDigest" VARCHAR(64);

CREATE UNIQUE INDEX "payment_receipt_proofs_socialReceiptImageDigest_key"
ON "payment_receipt_proofs"("socialReceiptImageDigest");
