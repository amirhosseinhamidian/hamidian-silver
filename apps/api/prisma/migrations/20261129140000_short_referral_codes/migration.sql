BEGIN;

ALTER TABLE "referral_codes"
  ADD COLUMN "legacyCode" VARCHAR(24),
  DROP CONSTRAINT "referral_codes_code_check",
  ADD CONSTRAINT "referral_codes_code_check"
    CHECK ("code" ~ '^([A-Z0-9]{8}|[A-Za-z0-9_-]{24})$'),
  ADD CONSTRAINT "referral_codes_legacy_code_check"
    CHECK ("legacyCode" IS NULL OR (
      "legacyCode" ~ '^[A-Za-z0-9_-]{24}$' AND "code" ~ '^[A-Z0-9]{8}$'
    ));

CREATE UNIQUE INDEX "referral_codes_legacyCode_key" ON "referral_codes"("legacyCode");

COMMIT;
