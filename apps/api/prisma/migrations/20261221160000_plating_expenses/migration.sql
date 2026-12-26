ALTER TYPE "FinanceJournalKind" ADD VALUE 'PLATING_EXPENSE';

CREATE TYPE "PlatingExpensePurpose" AS ENUM ('SUPPLY', 'OPERATING');

CREATE TABLE "plating_expenses" (
    "id" UUID NOT NULL PRIMARY KEY,
    "accountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "paidDay" DATE NOT NULL,
    "serviceDay" DATE,
    "amountToman" BIGINT NOT NULL CHECK ("amountToman" > 0),
    "productCount" INTEGER CHECK ("productCount" >= 0),
    "purpose" "PlatingExpensePurpose" NOT NULL DEFAULT 'SUPPLY',
    "note" VARCHAR(500),
    "journalId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "voidedAt" TIMESTAMPTZ(3),
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "plating_expenses_paidDay_id_idx" ON "plating_expenses"("paidDay", "id");
CREATE INDEX "plating_expenses_accountId_paidDay_idx" ON "plating_expenses"("accountId", "paidDay");

CREATE TABLE "plating_expense_revisions" (
    "id" UUID NOT NULL PRIMARY KEY,
    "expenseId" UUID NOT NULL REFERENCES "plating_expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "action" VARCHAR(8) NOT NULL CHECK ("action" IN ('CREATE', 'CORRECT', 'VOID')),
    "reason" VARCHAR(500),
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "plating_expense_revisions_expenseId_version_key"
    ON "plating_expense_revisions"("expenseId", "version");

ALTER TABLE "finance_documents"
    ADD COLUMN "platingExpenseId" UUID REFERENCES "plating_expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_documents"
    DROP CONSTRAINT "finance_documents_single_owner_check",
    ADD CONSTRAINT "finance_documents_single_owner_check" CHECK (
      ("platingExpenseId" IS NULL AND (
        ("eventId" IS NOT NULL AND "supplierTransferId" IS NULL AND "category" IS NULL) OR
        ("eventId" IS NULL AND "supplierTransferId" IS NOT NULL AND "category" IS NOT NULL)
      )) OR (
        "platingExpenseId" IS NOT NULL AND "eventId" IS NULL AND "supplierTransferId" IS NULL AND "category" IS NULL
      )
    );
CREATE UNIQUE INDEX "finance_docs_plating_hash_key"
    ON "finance_documents"("platingExpenseId", "contentHash");
