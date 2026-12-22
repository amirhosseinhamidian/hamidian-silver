BEGIN;

CREATE TYPE "FinancePeriodEntryKind" AS ENUM (
  'PURCHASE_COST', 'ADVANCE_USED', 'OTHER_PERIOD', 'REMAINING_STOCK', 'PURCHASE_RETURN',
  'COST_ESTIMATE', 'DEPRECIATION', 'INCOME_TAX', 'TAX_ESTIMATE'
);
CREATE TYPE "FinancePeriodAllocationMethod" AS ENUM ('DIRECT', 'DRIVER', 'NET_SALES');

CREATE TABLE finance_periods (
  "startDay" date PRIMARY KEY,
  "endDay" date NOT NULL,
  version integer NOT NULL DEFAULT 0 CHECK (version >= 0),
  "closedAt" timestamptz(3),
  snapshot jsonb,
  "costReviewed" boolean NOT NULL DEFAULT false,
  "reviewedAt" timestamptz(3),
  "taxReviewed" boolean NOT NULL DEFAULT false,
  CHECK ("endDay" - "startDay" BETWEEN 29 AND 31),
  CHECK (("closedAt" IS NULL) = (snapshot IS NULL))
);

CREATE TABLE finance_period_revisions (
  id uuid PRIMARY KEY,
  "startDay" date NOT NULL REFERENCES finance_periods ("startDay") ON DELETE RESTRICT ON UPDATE NO ACTION,
  version integer NOT NULL CHECK (version > 0),
  action varchar(12) NOT NULL CHECK (action IN ('REVIEW', 'ALLOCATE', 'CLOSE', 'REOPEN')),
  reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
  "actorId" uuid NOT NULL,
  review jsonb,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX finance_period_revisions_startDay_version_key
  ON finance_period_revisions ("startDay", version);

CREATE TABLE finance_period_entries (
  id uuid PRIMARY KEY,
  "effectiveDay" date NOT NULL,
  "originalPeriodDay" date REFERENCES finance_periods ("startDay") ON DELETE RESTRICT ON UPDATE NO ACTION,
  kind "FinancePeriodEntryKind" NOT NULL,
  "supplierId" uuid REFERENCES suppliers (id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  "amountToman" bigint NOT NULL CHECK ("amountToman" <> 0),
  evidence varchar(160) NOT NULL CHECK (btrim(evidence) <> ''),
  reason varchar(500) NOT NULL CHECK (btrim(reason) <> ''),
  "actorId" uuid NOT NULL,
  "journalId" uuid REFERENCES finance_journal_events (id) ON DELETE RESTRICT ON UPDATE NO ACTION,
  "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((kind IN ('DEPRECIATION', 'INCOME_TAX')) = ("journalId" IS NOT NULL)),
  CHECK (("supplierId" IS NOT NULL) = (kind NOT IN ('DEPRECIATION', 'INCOME_TAX', 'TAX_ESTIMATE'))),
  CHECK (kind IN ('PURCHASE_COST', 'INCOME_TAX', 'DEPRECIATION') OR "amountToman" > 0)
);
CREATE UNIQUE INDEX finance_period_entries_kind_evidence_key ON finance_period_entries (kind, evidence);
CREATE INDEX finance_period_entries_effectiveDay_id_idx ON finance_period_entries ("effectiveDay", id);

CREATE TABLE finance_period_allocations (
  "startDay" date NOT NULL REFERENCES finance_periods ("startDay") ON DELETE RESTRICT ON UPDATE NO ACTION,
  source varchar(70) NOT NULL,
  method "FinancePeriodAllocationMethod" NOT NULL,
  weights jsonb NOT NULL,
  evidence varchar(160) NOT NULL CHECK (btrim(evidence) <> ''),
  "actorId" uuid NOT NULL,
  PRIMARY KEY ("startDay", source)
);

-- All covered writers share the lock with the close/reopen operation. A replay
-- that does not insert another journal row does not go through the insert trigger.
CREATE FUNCTION finance_assert_open_period(target date) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF target IS NULL THEN RETURN; END IF;
  PERFORM pg_advisory_xact_lock_shared(1163087686, 35);
  IF EXISTS (
    SELECT 1 FROM finance_periods
    WHERE "startDay" <= target AND target < "endDay" AND "closedAt" IS NOT NULL
  ) THEN
    RAISE check_violation USING MESSAGE = 'The accounting period is closed.',
      CONSTRAINT = 'finance_period_open';
  END IF;
END;
$$;

CREATE FUNCTION finance_guard_journal_period() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  PERFORM finance_assert_open_period((NEW."effectiveAt" AT TIME ZONE 'Asia/Tehran')::date);
  RETURN NULL;
END;
$$;
CREATE TRIGGER finance_journal_guard_period AFTER INSERT ON finance_journal_events
  FOR EACH ROW EXECUTE FUNCTION finance_guard_journal_period();

CREATE FUNCTION finance_guard_source_period() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  field text;
BEGIN
  FOREACH field IN ARRAY TG_ARGV LOOP
    IF TG_OP <> 'INSERT' THEN
      PERFORM finance_assert_open_period((to_jsonb(OLD) ->> field)::date);
    END IF;
    IF TG_OP <> 'DELETE' THEN
      PERFORM finance_assert_open_period((to_jsonb(NEW) ->> field)::date);
    END IF;
  END LOOP;
  RETURN NULL;
END;
$$;

CREATE TRIGGER supplier_transfers_guard_period AFTER INSERT OR UPDATE OR DELETE ON supplier_transfers
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('paidDay', 'purchaseDay');
CREATE TRIGGER supplier_returns_guard_period AFTER INSERT OR UPDATE OR DELETE ON supplier_transfer_returns
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('returnedDay');
CREATE TRIGGER plating_expenses_guard_period AFTER INSERT OR UPDATE OR DELETE ON plating_expenses
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('paidDay', 'serviceDay');
CREATE TRIGGER current_expenses_guard_period AFTER INSERT OR UPDATE OR DELETE ON current_expenses
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('paidDay', 'expenseDay');
CREATE TRIGGER manual_movements_guard_period AFTER INSERT OR UPDATE OR DELETE ON finance_manual_movements
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('paidDay');
CREATE TRIGGER refund_disbursements_guard_period AFTER INSERT ON refund_disbursements
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('paidDay');
CREATE TRIGGER period_entries_guard_period AFTER INSERT ON finance_period_entries
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('effectiveDay');
CREATE TRIGGER period_allocations_guard_period AFTER INSERT OR UPDATE OR DELETE ON finance_period_allocations
  FOR EACH ROW EXECUTE FUNCTION finance_guard_source_period('startDay');

CREATE FUNCTION finance_immutable_period_record() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE check_violation USING MESSAGE = 'Period history is append-only.';
END;
$$;
CREATE TRIGGER period_entries_immutable BEFORE UPDATE OR DELETE ON finance_period_entries
  FOR EACH ROW EXECUTE FUNCTION finance_immutable_period_record();
CREATE TRIGGER period_revisions_immutable BEFORE UPDATE OR DELETE ON finance_period_revisions
  FOR EACH ROW EXECUTE FUNCTION finance_immutable_period_record();

COMMIT;
