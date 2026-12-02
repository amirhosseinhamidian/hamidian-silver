CREATE TABLE "wallet_expiry_extensions" (
  "id" UUID NOT NULL PRIMARY KEY,
  "lotId" UUID NOT NULL REFERENCES "wallet_lots"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "requestId" UUID NOT NULL,
  "actorUserId" UUID NOT NULL REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE,
  "previousExpiresAt" TIMESTAMPTZ(3) NOT NULL,
  "expiresAt" TIMESTAMPTZ(3) NOT NULL,
  "reason" VARCHAR(250) NOT NULL,
  "recordedAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "wallet_expiry_extensions_valid" CHECK (
    "expiresAt" > "previousExpiresAt" AND "previousExpiresAt" > "recordedAt"
    AND char_length(btrim("reason")) >= 3
  )
);

CREATE UNIQUE INDEX "wallet_expiry_extensions_lotId_requestId_key"
  ON "wallet_expiry_extensions"("lotId", "requestId");
CREATE INDEX "wallet_expiry_extensions_lotId_recordedAt_id_idx"
  ON "wallet_expiry_extensions"("lotId", "recordedAt", "id");

CREATE TRIGGER "wallet_expiry_extensions_append_only"
  BEFORE UPDATE OR DELETE ON "wallet_expiry_extensions"
  FOR EACH ROW EXECUTE FUNCTION "prevent_wallet_ledger_mutation"();
CREATE TRIGGER "wallet_expiry_extensions_no_truncate"
  BEFORE TRUNCATE ON "wallet_expiry_extensions"
  FOR EACH STATEMENT EXECUTE FUNCTION "prevent_wallet_ledger_mutation"();
