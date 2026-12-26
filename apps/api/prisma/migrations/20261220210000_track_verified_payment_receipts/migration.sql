BEGIN;

-- AlterTable
ALTER TABLE "payment_reconciliations" ADD COLUMN     "duplicateReceipt" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "payment_receipt_proofs" (
    "attemptId" UUID NOT NULL,
    "issuer" VARCHAR(96) NOT NULL,
    "reference" VARCHAR(255) NOT NULL,
    "accountId" UUID,
    "amountToman" INTEGER NOT NULL,
    "feeToman" INTEGER,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "journaled" BOOLEAN NOT NULL DEFAULT false,
    "unallocated" BOOLEAN NOT NULL DEFAULT false,
    "settlementId" UUID,

    CONSTRAINT "payment_receipt_proofs_pkey" PRIMARY KEY ("attemptId")
);

-- CreateTable
CREATE TABLE "payment_gateway_settlements" (
    "id" UUID NOT NULL,
    "provider" VARCHAR(64) NOT NULL,
    "reference" VARCHAR(160) NOT NULL,
    "bankRef" VARCHAR(120) NOT NULL,
    "bankAccountId" UUID NOT NULL,
    "grossToman" BIGINT NOT NULL,
    "netToman" BIGINT NOT NULL,
    "feeToman" BIGINT NOT NULL,
    "priorFeeToman" BIGINT NOT NULL,
    "settledAt" TIMESTAMPTZ(3) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "actorId" UUID NOT NULL,
    "evidenceRef" VARCHAR(160) NOT NULL,

    CONSTRAINT "payment_gateway_settlements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_receipt_proofs_settlementId_idx" ON "payment_receipt_proofs"("settlementId");

-- CreateIndex
CREATE INDEX "payment_receipt_proofs_accountId_journaled_effectiveAt_idx" ON "payment_receipt_proofs"("accountId", "journaled", "effectiveAt");

-- CreateIndex
CREATE UNIQUE INDEX "payment_receipt_proofs_issuer_reference_key" ON "payment_receipt_proofs"("issuer", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_settlements_provider_reference_key" ON "payment_gateway_settlements"("provider", "reference");

-- CreateIndex
CREATE UNIQUE INDEX "payment_gateway_settlements_bankAccountId_bankRef_key" ON "payment_gateway_settlements"("bankAccountId", "bankRef");

-- AddForeignKey
ALTER TABLE "payment_receipt_proofs" ADD CONSTRAINT "payment_receipt_proofs_attemptId_fkey" FOREIGN KEY ("attemptId") REFERENCES "payment_attempts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_receipt_proofs" ADD CONSTRAINT "payment_receipt_proofs_accountId_fkey" FOREIGN KEY ("accountId") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_receipt_proofs" ADD CONSTRAINT "payment_receipt_proofs_settlementId_fkey" FOREIGN KEY ("settlementId") REFERENCES "payment_gateway_settlements"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

-- AddForeignKey
ALTER TABLE "payment_gateway_settlements" ADD CONSTRAINT "payment_gateway_settlements_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "finance_accounts"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "payment_receipt_proofs"
  ADD CONSTRAINT "payment_receipt_proofs_amounts_check" CHECK (
    "amountToman" >= 0 AND ("feeToman" IS NULL OR "feeToman" >= 0)
    AND (NOT "journaled" OR ("amountToman" > 0 AND "accountId" IS NOT NULL))
    AND ("settlementId" IS NULL OR "journaled")
  );

ALTER TABLE "payment_gateway_settlements"
  ADD CONSTRAINT "payment_gateway_settlements_amounts_check" CHECK (
    "grossToman" > 0 AND "netToman" >= 0 AND "feeToman" >= 0 AND
    "netToman" = "grossToman" - "feeToman" AND
    "priorFeeToman" BETWEEN 0 AND "feeToman"
  );

CREATE TRIGGER "payment_gateway_settlements_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "payment_gateway_settlements"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

CREATE TRIGGER "payment_receipt_proofs_no_delete"
BEFORE DELETE OR TRUNCATE ON "payment_receipt_proofs"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

CREATE FUNCTION protect_payment_receipt_proof() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."settlementId" IS NOT NULL OR NEW."settlementId" IS NULL OR
       (to_jsonb(OLD) - 'settlementId') IS DISTINCT FROM (to_jsonb(NEW) - 'settlementId')
    THEN
        RAISE EXCEPTION 'Payment receipt proof is immutable' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "payment_receipt_proofs_attach_settlement_once"
BEFORE UPDATE ON "payment_receipt_proofs"
FOR EACH ROW EXECUTE FUNCTION protect_payment_receipt_proof();

-- Register legacy provider clearing accounts for verified historical providers.
-- Inactive finance accounts do not change provider settings or checkout availability.
INSERT INTO "finance_accounts" ("id", "kind", "gatewayCode", "isActive", "updatedAt")
SELECT gen_random_uuid(), 'GATEWAY', code, false, CURRENT_TIMESTAMP
FROM (VALUES ('zarinpal'), ('zibal')) AS provider(code)
ON CONFLICT ("gatewayCode") DO NOTHING;

-- Existing successful attempts still reserve their provider reference.
CREATE INDEX "payment_attempts_verified_provider_reference_idx"
ON "payment_attempts" ("provider", "providerReference")
WHERE "verifiedAt" IS NOT NULL AND "providerReference" IS NOT NULL;

COMMIT;
