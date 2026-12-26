CREATE TYPE "FinanceManualKind" AS ENUM ('TRANSFER', 'NON_OPERATING_RECEIPT', 'OWNER_WITHDRAWAL');

CREATE TABLE "finance_manual_movements" (
    "id" UUID NOT NULL PRIMARY KEY,
    "kind" "FinanceManualKind" NOT NULL,
    "fromAccountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "toAccountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "paidDay" DATE NOT NULL,
    "amountToman" BIGINT NOT NULL CHECK ("amountToman" > 0),
    "reason" VARCHAR(500) NOT NULL CHECK (length(btrim("reason")) > 0),
    "journalId" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "voidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "finance_manual_movements_accounts_check" CHECK (
      (kind = 'TRANSFER' AND "fromAccountId" IS NOT NULL AND "toAccountId" IS NOT NULL AND "fromAccountId" <> "toAccountId") OR
      (kind = 'NON_OPERATING_RECEIPT' AND "fromAccountId" IS NULL AND "toAccountId" IS NOT NULL) OR
      (kind = 'OWNER_WITHDRAWAL' AND "fromAccountId" IS NOT NULL AND "toAccountId" IS NULL)
    )
);
CREATE INDEX "finance_manual_movements_paidDay_id_idx" ON "finance_manual_movements"("paidDay", "id");
CREATE INDEX "finance_manual_movements_fromAccountId_paidDay_idx" ON "finance_manual_movements"("fromAccountId", "paidDay");
CREATE INDEX "finance_manual_movements_toAccountId_paidDay_idx" ON "finance_manual_movements"("toAccountId", "paidDay");

CREATE TABLE "finance_manual_references" (
    "movementId" UUID NOT NULL PRIMARY KEY REFERENCES "finance_manual_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "accountId" UUID NOT NULL REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "reference" VARCHAR(120) NOT NULL
);
CREATE UNIQUE INDEX "finance_manual_references_accountId_reference_key"
    ON "finance_manual_references"("accountId", "reference");

CREATE TABLE "finance_manual_revisions" (
    "id" UUID NOT NULL PRIMARY KEY,
    "movementId" UUID NOT NULL REFERENCES "finance_manual_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "action" VARCHAR(8) NOT NULL CHECK ("action" IN ('CREATE', 'CORRECT', 'VOID')),
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "finance_manual_revisions_movementId_version_key"
    ON "finance_manual_revisions"("movementId", "version");

CREATE INDEX "payment_attempts_verifiedAt_idx" ON "payment_attempts"("verifiedAt");
CREATE INDEX "payment_receipt_proofs_effectiveAt_idx" ON "payment_receipt_proofs"("effectiveAt");
CREATE INDEX "payment_gateway_settlements_settledAt_idx" ON "payment_gateway_settlements"("settledAt");
