BEGIN;

CREATE TYPE "ReferralGrantRecipient" AS ENUM ('REFERRER', 'REFERRED');

ALTER TABLE "referral_grant_jobs"
  ADD COLUMN recipient "ReferralGrantRecipient" NOT NULL DEFAULT 'REFERRER',
  DROP CONSTRAINT "referral_grant_jobs_pkey",
  ADD CONSTRAINT "referral_grant_jobs_pkey" PRIMARY KEY ("attributionId", recipient);

CREATE OR REPLACE FUNCTION enqueue_referral_grant() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW."firstOrderId" IS NOT NULL AND NEW."rewardPolicyVersion" IS NOT NULL THEN
    INSERT INTO "referral_grant_jobs" ("attributionId", recipient, "nextAttemptAt")
      VALUES (NEW.id, 'REFERRER', clock_timestamp())
      ON CONFLICT ("attributionId", recipient) DO NOTHING;

    INSERT INTO "referral_grant_jobs" ("attributionId", recipient, "nextAttemptAt")
      SELECT NEW.id, 'REFERRED', j."nextAttemptAt"
      FROM "referral_reward_policy_versions" p
      JOIN "referral_grant_jobs" j ON j."attributionId" = NEW.id AND j.recipient = 'REFERRER'
      WHERE p.version = NEW."rewardPolicyVersion"
        AND p.definition->>'referredBenefit' = 'FUTURE_CREDIT'
      ON CONFLICT ("attributionId", recipient) DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION wake_referral_grant_for_order() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE purchase_id UUID;
BEGIN
  IF TG_TABLE_NAME = 'orders' THEN purchase_id := NEW.id;
  ELSE purchase_id := NEW."orderId";
  END IF;
  UPDATE "referral_grant_jobs" j SET "nextAttemptAt" = statement_timestamp(), attempts = 0
  FROM "referral_attributions" a
  WHERE a."firstOrderId" = purchase_id AND a.id = j."attributionId";
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION wake_referral_grant_for_risk() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE "referral_grant_jobs" SET "nextAttemptAt" = statement_timestamp(), attempts = 0
  WHERE "attributionId" = NEW."attributionId";
  RETURN NEW;
END;
$$;

COMMIT;
