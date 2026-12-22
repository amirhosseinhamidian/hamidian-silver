BEGIN;

CREATE TYPE "FundAsset" AS ENUM (
  'TOMAN', 'USD', 'GOLD_18', 'GOLD_24', 'SILVER_999', 'SILVER_990', 'SILVER_925',
  'COIN_EMAMI', 'COIN_BAHAR', 'COIN_HALF', 'COIN_QUARTER'
);
CREATE TYPE "FundAllocationMode" AS ENUM ('MANUAL', 'FIXED', 'PERCENT');

CREATE TABLE finance_funds (
  id uuid PRIMARY KEY,
  name varchar(120) NOT NULL CHECK (btrim(name) <> ''),
  description varchar(500),
  "goalAsset" "FundAsset",
  "goalQuantity" numeric(21, 6),
  "goalDate" date,
  "allocationMode" "FundAllocationMode" NOT NULL,
  "allocationValue" numeric(21, 6),
  "accountId" uuid REFERENCES finance_accounts(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  location varchar(150),
  "createdById" uuid NOT NULL,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "archivedAt" timestamptz(3),
  "archivedById" uuid,
  "archiveReason" varchar(500),
  CHECK (
    ("goalAsset" IS NULL AND "goalQuantity" IS NULL AND "goalDate" IS NULL)
    OR ("goalAsset" IS NOT NULL AND "goalQuantity" IS NOT NULL AND "goalQuantity" > 0
      AND "goalQuantity" = trunc("goalQuantity", CASE
        WHEN "goalAsset" = 'USD' THEN 2
        WHEN "goalAsset" IN ('GOLD_18', 'GOLD_24', 'SILVER_999', 'SILVER_990', 'SILVER_925') THEN 6
        ELSE 0 END))
  ),
  CHECK (CASE "allocationMode"
    WHEN 'MANUAL' THEN "allocationValue" IS NULL
    WHEN 'FIXED' THEN "allocationValue" IS NOT NULL AND "allocationValue" >= 1
      AND "allocationValue" = trunc("allocationValue")
    WHEN 'PERCENT' THEN "allocationValue" IS NOT NULL AND "allocationValue" > 0
      AND "allocationValue" <= 100 AND "allocationValue" = trunc("allocationValue", 2)
  END),
  CHECK (
    ("archivedAt" IS NULL AND "archivedById" IS NULL AND "archiveReason" IS NULL)
    OR ("archivedAt" IS NOT NULL AND "archivedById" IS NOT NULL
      AND "archiveReason" IS NOT NULL AND btrim("archiveReason") <> '')
  )
);
CREATE INDEX finance_funds_list_idx ON finance_funds ("archivedAt", "createdAt" DESC, id DESC);
CREATE INDEX "finance_funds_accountId_idx" ON finance_funds ("accountId");

CREATE TABLE finance_fund_positions (
  "fundId" uuid NOT NULL REFERENCES finance_funds(id) ON DELETE RESTRICT ON UPDATE RESTRICT,
  asset "FundAsset" NOT NULL,
  quantity numeric(21, 6) NOT NULL,
  "costBasisToman" bigint,
  PRIMARY KEY ("fundId", asset),
  CHECK (quantity >= 0 AND quantity = trunc(quantity, CASE
    WHEN asset = 'USD' THEN 2
    WHEN asset IN ('GOLD_18', 'GOLD_24', 'SILVER_999', 'SILVER_990', 'SILVER_925') THEN 6
    ELSE 0 END)),
  CHECK ("costBasisToman" >= 0),
  CHECK (quantity <> 0 OR "costBasisToman" = 0)
);

-- A position write and an archive both serialize on the owning fund.
CREATE FUNCTION finance_check_fund_position() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  target uuid;
  archived timestamptz;
BEGIN
  IF TG_OP = 'UPDATE' AND (OLD."fundId", OLD.asset) <> (NEW."fundId", NEW.asset) THEN
    RAISE EXCEPTION 'Fund position identity cannot change' USING ERRCODE = 'check_violation';
  END IF;
  target := COALESCE(NEW."fundId", OLD."fundId");
  SELECT "archivedAt" INTO archived FROM finance_funds WHERE id = target FOR UPDATE;
  IF archived IS NOT NULL THEN
    RAISE EXCEPTION 'Fund is archived' USING ERRCODE = 'check_violation';
  END IF;
  RETURN COALESCE(NEW, OLD);
END;
$$;
CREATE TRIGGER finance_fund_positions_active
  BEFORE INSERT OR UPDATE OR DELETE ON finance_fund_positions
  FOR EACH ROW EXECUTE FUNCTION finance_check_fund_position();

CREATE FUNCTION finance_preserve_fund_archive() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD."archivedAt" IS NOT NULL THEN
    RAISE EXCEPTION 'Fund archive is immutable' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."archivedAt" IS NOT NULL AND EXISTS (
    SELECT 1 FROM finance_fund_positions WHERE "fundId" = OLD.id AND quantity > 0
  ) THEN
    RAISE EXCEPTION 'Settle fund holdings before archive' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER finance_funds_archive_guard BEFORE UPDATE ON finance_funds
  FOR EACH ROW EXECUTE FUNCTION finance_preserve_fund_archive();
CREATE TRIGGER finance_funds_no_delete BEFORE DELETE OR TRUNCATE ON finance_funds
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();
CREATE TRIGGER finance_fund_positions_no_delete BEFORE DELETE OR TRUNCATE ON finance_fund_positions
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
