BEGIN;

CREATE TYPE "MarketRateSymbol" AS ENUM (
  'USD', 'GOLD_18', 'GOLD_24', 'SILVER_999', 'SILVER_990', 'SILVER_925',
  'COIN_EMAMI', 'COIN_BAHAR', 'COIN_HALF', 'COIN_QUARTER'
);
CREATE TYPE "MarketRateSource" AS ENUM ('NERKHARA', 'GTA_SILVER', 'MANUAL');

CREATE TABLE market_rate_snapshots (
  id uuid PRIMARY KEY,
  symbol "MarketRateSymbol" NOT NULL,
  source "MarketRateSource" NOT NULL,
  "amountToman" bigint NOT NULL CHECK ("amountToman" > 0),
  "observedAt" timestamptz(3) NOT NULL,
  "recordedAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "actorId" uuid,
  reason varchar(500),
  CONSTRAINT market_rate_snapshots_source_evidence CHECK (
    (source = 'MANUAL' AND "actorId" IS NOT NULL AND reason IS NOT NULL AND btrim(reason) <> '')
    OR (source <> 'MANUAL' AND "actorId" IS NULL AND reason IS NULL)
  )
);
CREATE UNIQUE INDEX "market_rate_snapshots_symbol_source_observedAt_amountToman_key"
  ON market_rate_snapshots (symbol, source, "observedAt", "amountToman");
CREATE INDEX market_rate_snapshots_latest_idx ON market_rate_snapshots
  (symbol, source, "observedAt" DESC, "recordedAt" DESC, id DESC);
CREATE INDEX market_rate_snapshots_history_idx ON market_rate_snapshots
  (symbol, "observedAt" DESC, "recordedAt" DESC, id DESC);

CREATE TABLE market_rate_refresh (
  id integer PRIMARY KEY CHECK (id = 1),
  "attemptedAt" timestamptz(3) NOT NULL
);

CREATE TRIGGER market_rate_snapshots_append_only
  BEFORE UPDATE OR DELETE OR TRUNCATE ON market_rate_snapshots
  FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
