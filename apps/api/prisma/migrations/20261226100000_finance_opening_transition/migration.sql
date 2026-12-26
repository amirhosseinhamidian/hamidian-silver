BEGIN;

ALTER TABLE "finance_opening_previews" ADD COLUMN "transition" JSONB;

CREATE OR REPLACE FUNCTION protect_payment_receipt_proof() RETURNS TRIGGER
LANGUAGE plpgsql AS $$
BEGIN
    IF OLD."settlementId" IS NULL AND NEW."settlementId" IS NOT NULL
       AND (to_jsonb(OLD) - 'settlementId') = (to_jsonb(NEW) - 'settlementId')
    THEN
        RETURN NEW;
    END IF;

    IF NOT OLD."journaled" AND NEW."journaled" AND NOT OLD."unallocated"
       AND (to_jsonb(OLD) - 'journaled') = (to_jsonb(NEW) - 'journaled')
       AND EXISTS (
           SELECT 1 FROM "finance_journal_events" e
           JOIN "payment_attempts" a ON a."id" = OLD."attemptId"
           JOIN "payments" p ON p."id" = a."paymentId"
           WHERE e."sourceNamespace" = 'payment.receipt'
             AND e."sourceId" = OLD."attemptId"::text
             AND e."kind" = 'CUSTOMER_RECEIPT' AND e."occurrence" = 1
             AND e."orderId" = p."orderId"
             AND e."effectiveAt" = OLD."effectiveAt"
             AND e."totalToman" = OLD."amountToman"
             AND e."reversalOfId" IS NULL
       )
    THEN
        RETURN NEW;
    END IF;

    RAISE EXCEPTION 'Payment receipt proof is immutable' USING ERRCODE = 'check_violation';
END;
$$;

COMMIT;
