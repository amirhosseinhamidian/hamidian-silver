BEGIN;

-- CreateEnum
CREATE TYPE "FinanceAccountKind" AS ENUM ('BANK', 'CASH', 'GATEWAY');

-- CreateEnum
CREATE TYPE "FinanceAccountPurpose" AS ENUM ('SOCIAL_RECEIPT', 'PAYOUT', 'REFUND');

-- AlterTable
ALTER TABLE "card_to_card_accounts" ADD COLUMN     "accountBankKey" VARCHAR(100),
ADD COLUMN     "accountNumber" VARCHAR(34),
ADD COLUMN     "isCheckoutCard" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "archivedAt" TIMESTAMPTZ(3),
ALTER COLUMN "cardNumber" DROP NOT NULL;

-- CreateTable
CREATE TABLE "finance_accounts" (
    "id" UUID NOT NULL,
    "kind" "FinanceAccountKind" NOT NULL,
    "label" VARCHAR(150),
    "cashKey" VARCHAR(150),
    "gatewayCode" VARCHAR(64),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "bankId" UUID,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "finance_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_account_defaults" (
    "purpose" "FinanceAccountPurpose" NOT NULL,
    "accountId" UUID NOT NULL,

    CONSTRAINT "finance_account_defaults_pkey" PRIMARY KEY ("purpose")
);

-- CreateTable
CREATE TABLE "finance_documents" (
    "id" UUID NOT NULL,
    "eventId" UUID NOT NULL,
    "actorId" UUID NOT NULL,
    "mimeType" VARCHAR(40) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "data" BYTEA NOT NULL,
    "contentHash" CHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_documents_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_accounts_cashKey_key" ON "finance_accounts"("cashKey");

-- CreateIndex
CREATE UNIQUE INDEX "finance_accounts_gatewayCode_key" ON "finance_accounts"("gatewayCode");

-- CreateIndex
CREATE UNIQUE INDEX "finance_accounts_bankId_key" ON "finance_accounts"("bankId");

-- CreateIndex
CREATE INDEX "finance_accounts_isActive_kind_idx" ON "finance_accounts"("isActive", "kind");

-- CreateIndex
CREATE INDEX "finance_account_defaults_accountId_idx" ON "finance_account_defaults"("accountId");

CREATE UNIQUE INDEX "finance_documents_eventId_contentHash_key" ON "finance_documents"("eventId", "contentHash");

-- CreateIndex
CREATE INDEX "finance_documents_eventId_createdAt_idx" ON "finance_documents"("eventId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "card_to_card_accounts_accountBankKey_accountNumber_key" ON "card_to_card_accounts"("accountBankKey", "accountNumber");

-- AddForeignKey
ALTER TABLE "finance_accounts" ADD CONSTRAINT "finance_accounts_bankId_fkey" FOREIGN KEY ("bankId") REFERENCES "card_to_card_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "finance_account_defaults" ADD CONSTRAINT "finance_account_defaults_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "finance_documents" ADD CONSTRAINT "finance_documents_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "finance_journal_events"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "card_to_card_accounts" ADD CONSTRAINT "bank_account_identity_check" CHECK (
    ("cardNumber" IS NOT NULL OR "accountNumber" IS NOT NULL) AND
    ("accountNumber" IS NULL) = ("accountBankKey" IS NULL) AND
    (NOT "isCheckoutCard" OR "cardNumber" IS NOT NULL) AND
    (NOT "isActive" OR ("isCheckoutCard" AND "archivedAt" IS NULL))
);
ALTER TABLE "finance_accounts" ADD CONSTRAINT "finance_accounts_kind_check" CHECK (
    ("kind" = 'BANK' AND "bankId" = "id" AND "bankId" IS NOT NULL AND "cashKey" IS NULL AND "gatewayCode" IS NULL) OR
    ("kind" = 'CASH' AND "bankId" IS NULL AND "cashKey" IS NOT NULL AND "label" IS NOT NULL AND "gatewayCode" IS NULL) OR
    ("kind" = 'GATEWAY' AND "bankId" IS NULL AND "cashKey" IS NULL AND "gatewayCode" IS NOT NULL)
);
ALTER TABLE "finance_documents" ADD CONSTRAINT "finance_documents_content_check" CHECK (
    "sizeBytes" BETWEEN 1 AND 5242880 AND "sizeBytes" = octet_length("data") AND
    "mimeType" IN ('application/pdf', 'image/jpeg', 'image/png', 'image/webp')
);

INSERT INTO "finance_accounts" ("id", "kind", "bankId", "createdAt", "updatedAt")
SELECT "id", 'BANK', "id", "createdAt", "updatedAt" FROM "card_to_card_accounts";

-- Legacy checkout administration and the finance directory share the same bank record.
CREATE FUNCTION register_finance_bank_account() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    INSERT INTO "finance_accounts" ("id", "kind", "bankId", "createdAt", "updatedAt")
    VALUES (NEW."id", 'BANK', NEW."id", NEW."createdAt", NEW."updatedAt");
    RETURN NEW;
END;
$$;

CREATE TRIGGER "card_to_card_accounts_finance_registration"
AFTER INSERT ON "card_to_card_accounts"
FOR EACH ROW EXECUTE FUNCTION register_finance_bank_account();

INSERT INTO "finance_accounts" ("id", "kind", "gatewayCode", "updatedAt")
SELECT gen_random_uuid(), 'GATEWAY', code, CURRENT_TIMESTAMP
FROM (VALUES ('irandargah'), ('mellat')) AS gateway(code);

INSERT INTO "permissions" ("id", "code", "name", "description", "updatedAt")
SELECT gen_random_uuid(), code, name, description, CURRENT_TIMESTAMP FROM (VALUES
    ('finance.accounts.select', 'Select financial accounts', 'View active account options in financial forms.'),
    ('finance.accounts.manage', 'Manage financial accounts', 'Create and deactivate accounts and change defaults.'),
    ('finance.record', 'Record financial events', 'Record source transactions in authorized financial workflows.'),
    ('finance.correct', 'Correct financial events', 'Record audited financial corrections.'),
    ('finance.void', 'Void financial events', 'Record an authorized reversal for a voided event.'),
    ('finance.approve', 'Approve financial events', 'Approve a financial operation requiring authorization.'),
    ('finance.export', 'Export financial reports', 'Export authorized financial records.'),
    ('finance.documents.read', 'Read financial documents', 'View and download private financial documents.'),
    ('finance.documents.write', 'Attach financial documents', 'Upload evidence to an authorized financial event.')
) AS definition(code, name, description)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role."id", permission."id" FROM "roles" role CROSS JOIN "permissions" permission
WHERE role."code" = 'MANAGER' AND permission."code" IN (
    'finance.accounts.select', 'finance.accounts.manage', 'finance.record', 'finance.correct', 'finance.void', 'finance.approve', 'finance.export', 'finance.documents.read', 'finance.documents.write'
)
ON CONFLICT DO NOTHING;

COMMIT;
