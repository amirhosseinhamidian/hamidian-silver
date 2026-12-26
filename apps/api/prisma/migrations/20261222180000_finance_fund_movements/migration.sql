BEGIN;

CREATE TYPE "FundMovementKind" AS ENUM ('DEPOSIT', 'WITHDRAW', 'CONVERT', 'TRANSFER', 'REVERSAL');

CREATE TABLE finance_fund_movements (
  id uuid PRIMARY KEY,
  "fundId" uuid NOT NULL REFERENCES finance_funds(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "targetFundId" uuid REFERENCES finance_funds(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "accountId" uuid REFERENCES finance_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  kind "FundMovementKind" NOT NULL,
  day date NOT NULL,
  asset "FundAsset" NOT NULL,
  quantity numeric(21,6) NOT NULL CHECK (quantity > 0),
  "targetAsset" "FundAsset",
  "targetQuantity" numeric(21,6) CHECK ("targetQuantity" > 0),
  "feeAsset" "FundAsset",
  "feeQuantity" numeric(21,6) CHECK ("feeQuantity" > 0),
  "sourceCostToman" bigint CHECK ("sourceCostToman" >= 0),
  "targetCostToman" bigint CHECK ("targetCostToman" >= 0),
  "feeCostToman" bigint CHECK ("feeCostToman" >= 0),
  "transactionRate" numeric(58,24) CHECK ("transactionRate" > 0),
  destination varchar(150),
  note varchar(500),
  reason varchar(500),
  "actorId" uuid NOT NULL,
  "requestHash" char(64) NOT NULL,
  legs jsonb NOT NULL CHECK (jsonb_typeof(legs) = 'array' AND jsonb_array_length(legs) > 0),
  "journalId" uuid UNIQUE REFERENCES finance_journal_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "reversalOfId" uuid UNIQUE REFERENCES finance_fund_movements(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "recordedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  sequence bigserial UNIQUE,
  CHECK (("feeAsset" IS NULL) = ("feeQuantity" IS NULL)),
  CHECK (("targetAsset" IS NULL) = ("targetQuantity" IS NULL)),
  CHECK ("targetFundId" IS NULL OR "targetFundId" <> "fundId"),
  CHECK ((kind = 'REVERSAL') = ("reversalOfId" IS NOT NULL)),
  CHECK (
    kind = 'REVERSAL'
    OR ((kind = 'TRANSFER') = ("targetFundId" IS NOT NULL)
      AND (kind = 'CONVERT') = ("targetAsset" IS NOT NULL)
      AND ("targetAsset" IS NULL OR asset <> "targetAsset")
      AND ("feeAsset" IS NULL OR kind = 'CONVERT')
      AND ("accountId" IS NULL OR kind IN ('DEPOSIT', 'WITHDRAW')))
  ),
  CHECK (kind NOT IN ('WITHDRAW', 'REVERSAL') OR (reason IS NOT NULL AND btrim(reason) <> ''))
);

CREATE INDEX fund_movements_source_history_idx ON finance_fund_movements ("fundId", day DESC, sequence DESC);
CREATE INDEX fund_movements_target_history_idx ON finance_fund_movements ("targetFundId", day DESC, sequence DESC);
CREATE INDEX "finance_fund_movements_accountId_idx" ON finance_fund_movements ("accountId");

CREATE TRIGGER finance_fund_movements_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON finance_fund_movements
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

ALTER TABLE finance_documents
  ADD COLUMN "fundMovementId" uuid REFERENCES finance_fund_movements(id) ON DELETE RESTRICT ON UPDATE RESTRICT;
ALTER TABLE finance_documents
  DROP CONSTRAINT finance_documents_single_owner_check,
  ADD CONSTRAINT finance_documents_single_owner_check CHECK (
    num_nonnulls("eventId", "supplierTransferId", "platingExpenseId", "currentExpenseId",
      "refundDisbursementId", "fundMovementId") = 1
    AND ("supplierTransferId" IS NOT NULL) = ("category" IS NOT NULL)
  );
CREATE UNIQUE INDEX finance_docs_fund_movement_hash_key ON finance_documents ("fundMovementId", "contentHash");

COMMIT;
