BEGIN;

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
      )))
      AND "claimedAt" IS NULL AND "processedAt" IS NOT NULL)
  );

CREATE OR REPLACE FUNCTION "queue_stock_available_notifications"()
RETURNS TRIGGER AS $$
DECLARE
  source_product_id uuid;
BEGIN
  IF
    (TG_OP = 'INSERT' AND NEW."onHand" - NEW."reserved" > 0)
    OR
    (
      TG_OP = 'UPDATE'
      AND NEW."onHand" - NEW."reserved" > 0
      AND NEW."onHand" - NEW."reserved" > OLD."onHand" - OLD."reserved"
    )
  THEN
    SELECT product."id" INTO source_product_id
    FROM "product_variants" AS variant
    JOIN "products" AS product ON product."id" = variant."productId"
    JOIN "warehouses" AS warehouse ON warehouse."id" = NEW."warehouseId"
    WHERE variant."id" = NEW."variantId"
      AND variant."inventoryMode" = 'OWN'
      AND variant."isActive" AND variant."deletedAt" IS NULL
      AND product."status" = 'ACTIVE' AND product."deletedAt" IS NULL
      AND warehouse."isActive" AND warehouse."deletedAt" IS NULL
    FOR SHARE OF product;

    IF NOT FOUND THEN
      RETURN NEW;
    END IF;

    WITH queued AS (
      UPDATE "stock_notification_subscriptions" AS subscription
      SET "status" = 'QUEUED', "queuedAt" = CURRENT_TIMESTAMP, "updatedAt" = CURRENT_TIMESTAMP
      WHERE
        subscription."status" = 'ACTIVE'
        AND EXISTS (
          SELECT 1 FROM "products" AS target
          WHERE target."id" = subscription."productId"
            AND target."status" = 'ACTIVE' AND target."deletedAt" IS NULL
          FOR SHARE
        )
        AND (
          (
            subscription."productId" = source_product_id
            AND (subscription."variantId" = NEW."variantId" OR subscription."variantId" IS NULL)
          )
          OR EXISTS (
            SELECT 1
            FROM "product_variant_components" AS changed_component
            JOIN "product_variants" AS bundle ON bundle."id" = changed_component."bundleVariantId"
            WHERE
              changed_component."componentVariantId" = NEW."variantId"
              AND subscription."variantId" = bundle."id"
              AND subscription."productId" = bundle."productId"
              AND bundle."inventoryMode" = 'COMPONENTS'
              AND bundle."isActive" = true
              AND bundle."deletedAt" IS NULL
              AND NOT EXISTS (
                SELECT 1
                FROM "product_variant_components" AS required_component
                JOIN "product_variants" AS component_variant
                  ON component_variant."id" = required_component."componentVariantId"
                JOIN "products" AS component_product ON component_product."id" = component_variant."productId"
                WHERE
                  required_component."bundleVariantId" = bundle."id"
                  AND (
                    component_product."status" <> 'ACTIVE'
                    OR component_product."deletedAt" IS NOT NULL
                    OR component_variant."inventoryMode" <> 'OWN'
                    OR component_variant."isActive" = false
                    OR component_variant."deletedAt" IS NOT NULL
                    OR COALESCE((
                      SELECT SUM(GREATEST(inventory."onHand" - inventory."reserved", 0))
                      FROM "inventory" AS inventory
                      JOIN "warehouses" AS warehouse ON warehouse."id" = inventory."warehouseId"
                      WHERE inventory."variantId" = component_variant."id"
                        AND warehouse."isActive" = true
                        AND warehouse."deletedAt" IS NULL
                    ), 0) < required_component."quantity"
                  )
              )
          )
        )
      RETURNING subscription."id"
    )
    INSERT INTO "notification_outbox_events" (
      "id", "type", "aggregateType", "aggregateId", "deduplicationKey", "payload",
      "status", "attempts", "nextAttemptAt", "createdAt", "updatedAt"
    )
    SELECT gen_random_uuid(), 'STOCK_AVAILABLE'::"NotificationOutboxEventType",
      'STOCK_SUBSCRIPTION', queued."id", 'stock-available:' || queued."id"::text,
      '{}'::jsonb, 'PENDING'::"NotificationOutboxStatus", 0,
      CURRENT_TIMESTAMP, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
    FROM queued
    ON CONFLICT ("deduplicationKey") DO NOTHING;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

COMMIT;
