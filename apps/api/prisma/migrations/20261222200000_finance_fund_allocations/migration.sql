BEGIN;

CREATE TABLE finance_fund_allocation_rules (
  sequence bigserial PRIMARY KEY,
  "fundId" uuid NOT NULL REFERENCES finance_funds(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "effectiveMonth" date NOT NULL,
  "allocationMode" "FundAllocationMode" NOT NULL,
  "allocationValue" numeric(21,6),
  "actorId" uuid NOT NULL,
  reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
  "recordedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (
    ("allocationMode" = 'MANUAL' AND "allocationValue" IS NULL)
    OR ("allocationValue" IS NOT NULL AND "allocationValue" > 0 AND (
      ("allocationMode" = 'FIXED' AND "allocationValue" = trunc("allocationValue"))
      OR ("allocationMode" = 'PERCENT' AND "allocationValue" <= 100 AND "allocationValue" = trunc("allocationValue", 2))
    ))
  )
);

CREATE TABLE finance_fund_allocation_approvals (
  month date PRIMARY KEY,
  id uuid NOT NULL UNIQUE,
  revision char(64) NOT NULL,
  "profitToman" numeric(30,0) NOT NULL CHECK ("profitToman" > 0),
  estimated boolean NOT NULL,
  "liquidityToman" bigint NOT NULL CHECK ("liquidityToman" > 0),
  evidence varchar(500) NOT NULL CHECK (btrim(evidence) <> ''),
  "actorId" uuid NOT NULL,
  "recordedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "journalId" uuid NOT NULL UNIQUE REFERENCES finance_journal_events(id) ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE finance_fund_allocations (
  month date NOT NULL REFERENCES finance_fund_allocation_approvals(month) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "fundId" uuid NOT NULL REFERENCES finance_funds(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  "allocationMode" "FundAllocationMode" NOT NULL CHECK ("allocationMode" <> 'MANUAL'),
  "allocationValue" numeric(21,6) NOT NULL CHECK ("allocationValue" > 0),
  "amountToman" bigint NOT NULL CHECK ("amountToman" >= 0),
  PRIMARY KEY (month, "fundId")
);

CREATE INDEX fund_allocation_rule_history_idx ON finance_fund_allocation_rules ("fundId", "effectiveMonth" DESC, sequence DESC);
CREATE INDEX fund_allocation_approval_date_idx ON finance_fund_allocation_approvals ("recordedAt" DESC, month);
CREATE INDEX fund_allocation_history_idx ON finance_fund_allocations ("fundId", month DESC);

CREATE TRIGGER finance_fund_allocation_rules_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON finance_fund_allocation_rules
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();
CREATE TRIGGER finance_fund_allocation_approvals_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON finance_fund_allocation_approvals
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();
CREATE TRIGGER finance_fund_allocations_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON finance_fund_allocations
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
