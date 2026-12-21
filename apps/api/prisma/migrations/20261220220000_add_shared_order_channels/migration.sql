BEGIN;

-- CreateEnum
CREATE TYPE "OrderChannel" AS ENUM ('WEBSITE', 'INSTAGRAM', 'TELEGRAM', 'WHATSAPP', 'BALE');

-- CreateEnum
CREATE TYPE "OrderItemSource" AS ENUM ('CATALOG', 'MANUAL');

-- CreateEnum
CREATE TYPE "OrderShippingPriority" AS ENUM ('NORMAL', 'URGENT');

-- AlterEnum
ALTER TYPE "NotificationOutboxEventType" ADD VALUE 'SOCIAL_ORDER_REGISTERED';

-- AlterTable
ALTER TABLE "orders" ADD COLUMN     "channel" "OrderChannel" NOT NULL DEFAULT 'WEBSITE',
ADD COLUMN     "customerSmsEnabled" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN     "shippingPriority" "OrderShippingPriority" NOT NULL DEFAULT 'NORMAL',
ADD COLUMN     "socialContact" VARCHAR(160),
ADD COLUMN     "socialCustomerName" VARCHAR(201),
ADD COLUMN     "socialRequestHash" VARCHAR(64),
ADD COLUMN     "socialRequestId" UUID;

-- AlterTable
ALTER TABLE "order_items" ADD COLUMN     "imageMediaId" UUID,
ADD COLUMN     "source" "OrderItemSource" NOT NULL DEFAULT 'CATALOG',
ALTER COLUMN "variantId" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "orders_socialRequestId_key" ON "orders"("socialRequestId");

-- CreateIndex
CREATE INDEX "orders_channel_createdAt_idx" ON "orders"("channel", "createdAt");

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_imageMediaId_fkey" FOREIGN KEY ("imageMediaId") REFERENCES "media"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "orders" ADD CONSTRAINT "orders_sales_channel_check" CHECK (
  ("channel" = 'WEBSITE' AND "socialRequestId" IS NULL AND "socialRequestHash" IS NULL
    AND "socialContact" IS NULL AND "socialCustomerName" IS NULL AND "customerSmsEnabled")
  OR ("channel" <> 'WEBSITE' AND "socialRequestId" IS NOT NULL AND "socialRequestHash" IS NOT NULL
    AND "socialCustomerName" IS NOT NULL AND "walletAppliedToman" = 0 AND "referralDiscountToman" = 0 AND "referralCheckoutAttributionId" IS NULL
    AND NOT "campaignQuotaRestricted" AND "discountTotalToman" = 0 AND "shippingTotalToman" = 0
    AND "shippingPricingModeSnapshot" IS NOT DISTINCT FROM 'COLLECT')
);

ALTER TABLE "order_items"
  DROP CONSTRAINT "order_items_supplier_snapshot_complete",
  ADD CONSTRAINT "order_items_supplier_snapshot_complete" CHECK (
    ("supplierIdSnapshot" IS NULL AND "supplierNameSnapshot" IS NULL AND "unitSupplierPriceToman" IS NULL)
    OR ("supplierIdSnapshot" IS NOT NULL AND "supplierNameSnapshot" IS NOT NULL)
  );

ALTER TABLE "order_items" ADD CONSTRAINT "order_items_sales_source_check" CHECK (
  ("source" = 'CATALOG' AND "variantId" IS NOT NULL AND "imageMediaId" IS NULL)
  OR ("source" = 'MANUAL' AND "variantId" IS NULL
    AND "supplierIdSnapshot" IS NOT NULL AND "supplierNameSnapshot" IS NOT NULL
    AND "unitWeightGrams" IS NOT NULL AND "unitWeightGrams" > 0
    AND "unitSalePriceToman" > 0 AND btrim("productNameSnapshot") <> '')
);

CREATE FUNCTION protect_order_sales_channel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.channel, NEW."socialRequestId", NEW."socialRequestHash")
    IS DISTINCT FROM (OLD.channel, OLD."socialRequestId", OLD."socialRequestHash") THEN
    RAISE EXCEPTION 'Order sales channel and registration identity are immutable' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "orders_sales_channel_immutable"
BEFORE UPDATE OF channel, "socialRequestId", "socialRequestHash" ON "orders"
FOR EACH ROW EXECUTE FUNCTION protect_order_sales_channel();

CREATE FUNCTION protect_manual_order_item_channel() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.source = 'MANUAL' OR (NEW."supplierIdSnapshot" IS NOT NULL AND NEW."unitSupplierPriceToman" IS NULL)) AND EXISTS (
    SELECT 1 FROM "orders" WHERE "id" = NEW."orderId" AND channel = 'WEBSITE'
  ) THEN
    RAISE EXCEPTION 'A website order requires catalog items and a complete supplier cost snapshot' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "manual_order_items_require_social_order"
BEFORE INSERT OR UPDATE OF source, "orderId", "supplierIdSnapshot", "unitSupplierPriceToman" ON "order_items"
FOR EACH ROW EXECUTE FUNCTION protect_manual_order_item_channel();

CREATE OR REPLACE FUNCTION enqueue_purchase_reward_job() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.channel <> 'WEBSITE' THEN
    RETURN NEW;
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('purchase-reward-order:' || NEW."userId"::text, 0));
  INSERT INTO "purchase_reward_jobs" ("orderId", "userId", "paidAt", "nextAttemptAt")
    VALUES (NEW."id", NEW."userId", NEW."paidAt", clock_timestamp())
    ON CONFLICT ("orderId") DO NOTHING;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION record_referral_first_payment() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  customer_id UUID;
BEGIN
  SELECT "userId" INTO customer_id FROM "orders"
  WHERE "id" = NEW."orderId" AND "paidAt" = NEW."paidAt" AND channel = 'WEBSITE';
  IF customer_id IS NULL THEN
    RETURN NEW;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('purchase-reward-order:' || customer_id::text, 0));
  UPDATE "referral_attributions"
    SET "firstOrderId" = NEW."orderId", "firstPaidAt" = NEW."paidAt"
    WHERE "referredUserId" = customer_id AND "firstOrderId" IS NULL;
  RETURN NEW;
END;
$$;

ALTER TABLE "notification_outbox_events"
  DROP CONSTRAINT "notification_outbox_events_lifecycle_valid",
  ADD CONSTRAINT "notification_outbox_events_lifecycle_valid" CHECK (
    ("status"::text IN ('PENDING', 'FAILED', 'UNKNOWN')
      AND "claimedAt" IS NULL AND "processedAt" IS NULL)
    OR ("status"::text IN ('PROCESSING', 'DISPATCHING')
      AND "claimedAt" IS NOT NULL AND "processedAt" IS NULL)
    OR (("status"::text = 'SENT' OR ("status"::text = 'SKIPPED'
      AND (
        "type"::text IN ('WALLET_CREDIT_ACTIVATED', 'WALLET_CREDIT_EXPIRING')
        OR ("type"::text = 'STOCK_AVAILABLE' AND "aggregateType" = 'STOCK_SUBSCRIPTION')
        OR "aggregateType" = 'ORDER'
      )))
      AND "claimedAt" IS NULL AND "processedAt" IS NOT NULL)
  );

CREATE FUNCTION skip_disabled_order_sms() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  sms_enabled BOOLEAN;
BEGIN
  IF NEW."aggregateType" = 'ORDER' THEN
    SELECT "customerSmsEnabled" INTO sms_enabled FROM "orders"
    WHERE "id" = NEW."aggregateId" AND channel <> 'WEBSITE' FOR SHARE;
    IF sms_enabled IS FALSE THEN
      NEW.status := 'SKIPPED';
      NEW."processedAt" := clock_timestamp();
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER "outbox_respects_social_sms_preference"
BEFORE INSERT ON "notification_outbox_events"
FOR EACH ROW EXECUTE FUNCTION skip_disabled_order_sms();

INSERT INTO "permissions" ("id", "code", "name", "description", "updatedAt")
VALUES (gen_random_uuid(), 'orders.social.write', 'Register social orders',
  'Register social orders and set their customer notification preferences.', CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT role.id, permission.id FROM "roles" role CROSS JOIN "permissions" permission
WHERE role.code = 'MANAGER' AND permission.code = 'orders.social.write'
ON CONFLICT DO NOTHING;

COMMIT;
