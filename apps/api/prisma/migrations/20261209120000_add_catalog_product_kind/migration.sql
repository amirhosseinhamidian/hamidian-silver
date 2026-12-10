CREATE TYPE "ProductKind" AS ENUM ('JEWELRY', 'ACCESSORY', 'OTHER', 'WATCH');

ALTER TABLE "products" ADD COLUMN "kind" "ProductKind";
