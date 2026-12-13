BEGIN;

CREATE TYPE "PaymentGatewayInquiryOutcome" AS ENUM (
    'CONFIRMED', 'RECONCILIATION_REQUIRED', 'UNSUCCESSFUL', 'UNCONFIRMED', 'ERROR'
);

ALTER TABLE "payment_attempts"
    ADD COLUMN "nextGatewayInquiryAt" TIMESTAMPTZ(3),
    ADD COLUMN "gatewayInquiryCount" INTEGER NOT NULL DEFAULT 0;

-- Only attempts explicitly scheduled by the application enter the queue.
CREATE INDEX "payment_attempts_gateway_inquiry_due_idx"
    ON "payment_attempts" ("nextGatewayInquiryAt", "id")
    WHERE "nextGatewayInquiryAt" IS NOT NULL;

CREATE TABLE "payment_gateway_inquiries" (
    "paymentAttemptId" UUID NOT NULL,
    "sequence" INTEGER NOT NULL,
    "startedAt" TIMESTAMPTZ(3) NOT NULL,
    "completedAt" TIMESTAMPTZ(3),
    "outcome" "PaymentGatewayInquiryOutcome",
    CONSTRAINT "payment_gateway_inquiries_pkey" PRIMARY KEY ("paymentAttemptId", "sequence"),
    CONSTRAINT "payment_gateway_inquiries_paymentAttemptId_fkey" FOREIGN KEY ("paymentAttemptId")
        REFERENCES "payment_attempts" ("id") ON DELETE RESTRICT ON UPDATE CASCADE
);

ALTER TABLE "admin_order_notification_deliveries"
    ADD COLUMN "eventKey" VARCHAR(100) NOT NULL DEFAULT 'ORDER_RECEIVED';
CREATE UNIQUE INDEX "admin_order_notification_deliveries_order_event_recipient_key"
    ON "admin_order_notification_deliveries" ("orderId", "eventKey", "recipientUserId", "channel");
DROP INDEX "admin_order_notification_deliveries_orderId_recipientUserId_key";

COMMIT;
