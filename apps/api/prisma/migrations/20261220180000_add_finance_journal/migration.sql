BEGIN;

CREATE TYPE "FinanceJournalKind" AS ENUM (
    'CUSTOMER_RECEIPT', 'UNALLOCATED_CUSTOMER_RECEIPT', 'RECEIPT_ALLOCATION',
    'SALE_RECOGNITION', 'WALLET_MOVEMENT', 'GATEWAY_SETTLEMENT', 'SALE_ADJUSTMENT',
    'CUSTOMER_REFUND', 'SUPPLIER_PAYMENT', 'SUPPLIER_REFUND', 'OPERATING_EXPENSE',
    'INVENTORY_MOVEMENT', 'COST_OF_SALES', 'INTERNAL_TRANSFER', 'OWNER_WITHDRAWAL',
    'NON_OPERATING_RECEIPT', 'FUND_MOVEMENT', 'OPENING_BALANCE'
);

CREATE TYPE "FinanceJournalSide" AS ENUM ('DEBIT', 'CREDIT');

CREATE TABLE "finance_journal_events" (
    "id" UUID NOT NULL,
    "sourceNamespace" VARCHAR(64) NOT NULL,
    "sourceId" VARCHAR(160) NOT NULL,
    "kind" "FinanceJournalKind" NOT NULL,
    "occurrence" INTEGER NOT NULL DEFAULT 1,
    "eventVersion" INTEGER NOT NULL DEFAULT 1,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "paidAt" TIMESTAMPTZ(3),
    "actorId" UUID,
    "orderId" UUID,
    "evidenceRef" VARCHAR(160),
    "reason" VARCHAR(500),
    "totalToman" BIGINT NOT NULL,
    "postingCount" INTEGER NOT NULL,
    "reversalOfId" UUID,
    CONSTRAINT "finance_journal_events_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "finance_journal_events_source_check" CHECK (
        "sourceNamespace" ~ '^[a-z][a-z0-9._-]{0,63}$' AND
        "sourceId" <> '' AND btrim("sourceId") = "sourceId" AND
        "occurrence" > 0 AND "eventVersion" > 0
    ),
    CONSTRAINT "finance_journal_events_total_check" CHECK ("totalToman" > 0 AND "postingCount" >= 2),
    CONSTRAINT "finance_journal_events_reversal_check" CHECK (
        "reversalOfId" IS NULL OR (
            "reversalOfId" <> "id" AND "actorId" IS NOT NULL AND "paidAt" IS NULL AND
            "reason" IS NOT NULL AND btrim("reason") <> ''
        )
    ),
    CONSTRAINT "finance_journal_events_reversalOfId_fkey" FOREIGN KEY ("reversalOfId")
        REFERENCES "finance_journal_events" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE TABLE "finance_journal_postings" (
    "eventId" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "accountRef" VARCHAR(160) NOT NULL,
    "side" "FinanceJournalSide" NOT NULL,
    "amountToman" BIGINT NOT NULL,
    CONSTRAINT "finance_journal_postings_pkey" PRIMARY KEY ("eventId", "position"),
    CONSTRAINT "finance_journal_postings_amount_check" CHECK ("amountToman" > 0),
    CONSTRAINT "finance_journal_postings_account_check" CHECK (
        "accountRef" <> '' AND btrim("accountRef") = "accountRef"
    ),
    CONSTRAINT "finance_journal_postings_eventId_fkey" FOREIGN KEY ("eventId")
        REFERENCES "finance_journal_events" ("id") ON DELETE RESTRICT ON UPDATE RESTRICT
);

CREATE UNIQUE INDEX "finance_journal_events_source_key"
    ON "finance_journal_events" ("sourceNamespace", "sourceId", "kind", "occurrence");
CREATE UNIQUE INDEX "finance_journal_events_reversalOfId_key" ON "finance_journal_events" ("reversalOfId");
CREATE INDEX "finance_journal_events_effectiveAt_idx" ON "finance_journal_events" ("effectiveAt");
CREATE INDEX "finance_journal_events_orderId_idx" ON "finance_journal_events" ("orderId");
CREATE INDEX "finance_journal_postings_accountRef_idx" ON "finance_journal_postings" ("accountRef");

-- All slots must be filled at commit. Once committed, the primary key and this
-- bound also prevent adding even a balanced pair of postings to an old event.
CREATE FUNCTION check_finance_journal_posting_position() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    expected_count INTEGER;
BEGIN
    SELECT "postingCount" INTO expected_count
    FROM "finance_journal_events" WHERE "id" = NEW."eventId";

    IF expected_count IS NULL OR NEW."position" < 0 OR NEW."position" >= expected_count THEN
        RAISE EXCEPTION 'Invalid finance journal posting position' USING ERRCODE = 'check_violation';
    END IF;
    RETURN NEW;
END;
$$;

CREATE TRIGGER "finance_journal_postings_position_check"
BEFORE INSERT ON "finance_journal_postings"
FOR EACH ROW EXECUTE FUNCTION check_finance_journal_posting_position();

CREATE FUNCTION check_finance_journal_event() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
DECLARE
    posting_count BIGINT;
    debit_total NUMERIC;
    credit_total NUMERIC;
BEGIN
    SELECT COUNT(*),
           SUM("amountToman") FILTER (WHERE "side" = 'DEBIT'),
           SUM("amountToman") FILTER (WHERE "side" = 'CREDIT')
    INTO posting_count, debit_total, credit_total
    FROM "finance_journal_postings" WHERE "eventId" = NEW."id";

    IF posting_count <> NEW."postingCount" OR
        debit_total IS DISTINCT FROM NEW."totalToman"::NUMERIC OR
        credit_total IS DISTINCT FROM NEW."totalToman"::NUMERIC
    THEN
        RAISE EXCEPTION 'Unbalanced finance journal event' USING ERRCODE = 'check_violation';
    END IF;

    IF NEW."reversalOfId" IS NOT NULL AND (
        NOT EXISTS (
            SELECT 1 FROM "finance_journal_events" original
            WHERE original."id" = NEW."reversalOfId"
              AND original."reversalOfId" IS NULL
              AND original."kind" = NEW."kind"
              AND original."orderId" IS NOT DISTINCT FROM NEW."orderId"
              AND original."postingCount" = NEW."postingCount"
        ) OR EXISTS (
            SELECT "accountRef", "amountToman",
                   CASE WHEN "side" = 'DEBIT' THEN 'CREDIT' ELSE 'DEBIT' END
            FROM "finance_journal_postings" WHERE "eventId" = NEW."reversalOfId"
            EXCEPT ALL
            SELECT "accountRef", "amountToman", "side"::TEXT
            FROM "finance_journal_postings" WHERE "eventId" = NEW."id"
        )
    ) THEN
        RAISE EXCEPTION 'Finance journal reversal must invert the original postings'
            USING ERRCODE = 'check_violation';
    END IF;

    RETURN NEW;
END;
$$;

CREATE CONSTRAINT TRIGGER "finance_journal_events_balance_check"
AFTER INSERT ON "finance_journal_events"
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION check_finance_journal_event();

CREATE FUNCTION reject_finance_journal_mutation() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'Finance journal is append-only' USING ERRCODE = 'check_violation';
END;
$$;

CREATE TRIGGER "finance_journal_events_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "finance_journal_events"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

CREATE TRIGGER "finance_journal_postings_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "finance_journal_postings"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
