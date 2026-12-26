ALTER TYPE "OrderItemRevisionKind" ADD VALUE 'REMOVAL';

ALTER TABLE "orders" ADD COLUMN "manualBalanceRequired" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "order_items" ADD COLUMN "removedAt" TIMESTAMPTZ(3);
