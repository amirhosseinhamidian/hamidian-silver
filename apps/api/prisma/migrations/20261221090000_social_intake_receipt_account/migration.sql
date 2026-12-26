ALTER TABLE "payment_attempts"
  ADD COLUMN "receiptAccountId" UUID,
  ADD CONSTRAINT "payment_attempts_receiptAccountId_fkey"
    FOREIGN KEY ("receiptAccountId") REFERENCES "finance_accounts"("id")
    ON DELETE RESTRICT ON UPDATE RESTRICT,
  ADD CONSTRAINT "payment_attempts_receipt_account_requires_receipt"
    CHECK ("receiptAccountId" IS NULL OR ("provider" = 'card_to_card' AND "receiptData" IS NOT NULL));
