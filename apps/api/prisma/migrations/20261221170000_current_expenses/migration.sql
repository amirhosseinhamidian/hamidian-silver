ALTER TYPE "FinanceJournalKind" ADD VALUE 'FIXED_ASSET_PURCHASE';
CREATE TYPE "CurrentExpenseKind" AS ENUM ('OPERATING', 'FIXED_ASSET');

CREATE TABLE "expense_categories" (
    "id" UUID NOT NULL PRIMARY KEY,
    "name" VARCHAR(100) NOT NULL,
    "nameKey" VARCHAR(100) NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "expense_categories_nameKey_key" ON "expense_categories"("nameKey");

INSERT INTO "expense_categories" ("id", "name", "nameKey") VALUES
    ('e7400000-0000-4000-8000-000000000001', 'بسته‌بندی', 'بسته بندی'),
    ('e7400000-0000-4000-8000-000000000002', 'دفتر', 'دفتر'),
    ('e7400000-0000-4000-8000-000000000003', 'اینترنت', 'اینترنت'),
    ('e7400000-0000-4000-8000-000000000004', 'حمل‌ونقل', 'حمل ونقل');

CREATE TABLE "current_expenses" (
    "id" UUID NOT NULL PRIMARY KEY,
    "categoryId" UUID NOT NULL REFERENCES "expense_categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "kind" "CurrentExpenseKind" NOT NULL DEFAULT 'OPERATING',
    "accountId" UUID REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "externalSource" VARCHAR(150),
    "paidDay" DATE NOT NULL,
    "expenseDay" DATE,
    "reminderDay" DATE,
    "amountToman" BIGINT NOT NULL CHECK ("amountToman" > 0),
    "description" VARCHAR(500) NOT NULL CHECK (length(btrim("description")) > 0),
    "journalId" UUID,
    "version" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "current_expenses_account_source_check" CHECK ("accountId" IS NULL OR "externalSource" IS NULL),
    CONSTRAINT "current_expenses_reminder_check" CHECK (
      "reminderDay" IS NULL OR ("kind" = 'OPERATING' AND "reminderDay" > "paidDay")
    )
);
CREATE INDEX "current_expenses_kind_paidDay_id_idx" ON "current_expenses"("kind", "paidDay", "id");
CREATE INDEX "current_expenses_categoryId_paidDay_id_idx" ON "current_expenses"("categoryId", "paidDay", "id");
CREATE INDEX "current_expenses_accountId_paidDay_idx" ON "current_expenses"("accountId", "paidDay");
CREATE INDEX "current_expenses_reminderDay_id_idx" ON "current_expenses"("reminderDay", "id");

CREATE TABLE "current_expense_revisions" (
    "id" UUID NOT NULL PRIMARY KEY,
    "expenseId" UUID NOT NULL REFERENCES "current_expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
    "version" INTEGER NOT NULL,
    "actorId" UUID NOT NULL,
    "reason" VARCHAR(500),
    "values" JSONB NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX "current_expense_revisions_expenseId_version_key"
    ON "current_expense_revisions"("expenseId", "version");

ALTER TABLE "finance_documents"
    ADD COLUMN "currentExpenseId" UUID REFERENCES "current_expenses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "finance_documents"
    DROP CONSTRAINT "finance_documents_single_owner_check",
    ADD CONSTRAINT "finance_documents_single_owner_check" CHECK (
      ("currentExpenseId" IS NULL AND (
        ("platingExpenseId" IS NULL AND (
          ("eventId" IS NOT NULL AND "supplierTransferId" IS NULL AND "category" IS NULL) OR
          ("eventId" IS NULL AND "supplierTransferId" IS NOT NULL AND "category" IS NOT NULL)
        )) OR (
          "platingExpenseId" IS NOT NULL AND "eventId" IS NULL AND "supplierTransferId" IS NULL AND "category" IS NULL
        )
      )) OR (
        "currentExpenseId" IS NOT NULL AND "eventId" IS NULL AND "supplierTransferId" IS NULL AND
        "platingExpenseId" IS NULL AND "category" IS NULL
      )
    );
CREATE UNIQUE INDEX "finance_docs_current_expense_hash_key"
    ON "finance_documents"("currentExpenseId", "contentHash");
