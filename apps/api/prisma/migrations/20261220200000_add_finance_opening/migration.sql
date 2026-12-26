BEGIN;

-- CreateTable
CREATE TABLE "finance_opening_previews" (
    "actorId" UUID NOT NULL,
    "token" UUID NOT NULL,
    "startDay" VARCHAR(10) NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "rows" JSONB NOT NULL,

    CONSTRAINT "finance_opening_previews_pkey" PRIMARY KEY ("actorId")
);

-- CreateTable
CREATE TABLE "finance_openings" (
    "id" INTEGER NOT NULL,
    "startDay" VARCHAR(10) NOT NULL,
    "startAt" TIMESTAMPTZ(3) NOT NULL,
    "actorId" UUID NOT NULL,
    "confirmedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "rows" JSONB NOT NULL,

    CONSTRAINT "finance_openings_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "finance_opening_adjustments" (
    "id" UUID NOT NULL,
    "sequence" SERIAL NOT NULL,
    "openingId" INTEGER NOT NULL,
    "rowId" VARCHAR(64) NOT NULL,
    "previousAmountToman" BIGINT,
    "amountToman" BIGINT NOT NULL,
    "evidenceRef" VARCHAR(160) NOT NULL,
    "reason" VARCHAR(500) NOT NULL,
    "actorId" UUID NOT NULL,
    "effectiveAt" TIMESTAMPTZ(3) NOT NULL,
    "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "finance_opening_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "finance_opening_previews_token_key" ON "finance_opening_previews"("token");

-- CreateIndex
CREATE UNIQUE INDEX "finance_opening_adjustments_sequence_key" ON "finance_opening_adjustments"("sequence");

-- CreateIndex
CREATE INDEX "finance_opening_adjustments_openingId_rowId_sequence_idx" ON "finance_opening_adjustments"("openingId", "rowId", "sequence");

-- AddForeignKey
ALTER TABLE "finance_opening_adjustments" ADD CONSTRAINT "finance_opening_adjustments_openingId_fkey" FOREIGN KEY ("openingId") REFERENCES "finance_openings"("id") ON DELETE RESTRICT ON UPDATE RESTRICT;

ALTER TABLE "finance_openings"
  ADD CONSTRAINT "finance_openings_singleton" CHECK ("id" = 1),
  ADD CONSTRAINT "finance_openings_snapshot" CHECK (
    jsonb_typeof("rows") = 'array'
    AND "startAt" = ("startDay"::date::timestamp AT TIME ZONE 'Asia/Tehran')
  );

ALTER TABLE "finance_opening_previews"
  ADD CONSTRAINT "finance_opening_previews_snapshot" CHECK (
    jsonb_typeof("rows") = 'array'
    AND "startAt" = ("startDay"::date::timestamp AT TIME ZONE 'Asia/Tehran')
  );

CREATE TRIGGER "finance_openings_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "finance_openings"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

CREATE TRIGGER "finance_opening_adjustments_append_only"
BEFORE UPDATE OR DELETE OR TRUNCATE ON "finance_opening_adjustments"
FOR EACH STATEMENT EXECUTE FUNCTION reject_finance_journal_mutation();

COMMIT;
