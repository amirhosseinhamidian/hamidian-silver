\set ON_ERROR_STOP on
BEGIN;
SET LOCAL TIME ZONE 'UTC';

CREATE FUNCTION pg_temp.sof050_id(integer) RETURNS uuid LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid
$$;

INSERT INTO users (id,phone,"updatedAt")
VALUES (pg_temp.sof050_id(5001),'+08000005001','2026-10-01T08:00:00Z');

INSERT INTO roles (id,code,name,"updatedAt")
VALUES (pg_temp.sof050_id(5027),'MANAGER','Synthetic manager','2026-10-01T08:00:00Z');
INSERT INTO permissions (id,code,name,"updatedAt")
VALUES
  (pg_temp.sof050_id(5028),'orders.read','Synthetic orders read','2026-10-01T08:00:00Z'),
  (pg_temp.sof050_id(5029),'finance.read','Synthetic finance read','2026-10-01T08:00:00Z'),
  (pg_temp.sof050_id(5030),'inventory.read','Synthetic inventory read','2026-10-01T08:00:00Z');
INSERT INTO role_permissions ("roleId","permissionId")
SELECT pg_temp.sof050_id(5027), id FROM permissions WHERE id IN
  (pg_temp.sof050_id(5028),pg_temp.sof050_id(5029),pg_temp.sof050_id(5030));
INSERT INTO user_roles ("userId","roleId") VALUES (pg_temp.sof050_id(5001),pg_temp.sof050_id(5027));

INSERT INTO card_to_card_accounts (id,"cardNumber","holderName","bankName","isActive","updatedAt")
VALUES (pg_temp.sof050_id(5002),'0000000000000000','Synthetic','Synthetic bank',true,'2026-10-01T08:00:00Z');

INSERT INTO warehouses (id,code,name,"isDefault","updatedAt")
VALUES (pg_temp.sof050_id(5003),'SOF050','Synthetic warehouse',true,'2026-10-01T08:00:00Z');

INSERT INTO suppliers (id,code,name,"isActive","updatedAt")
VALUES
  (pg_temp.sof050_id(5004),'SOF050-READY','Synthetic supplier',true,'2026-10-01T08:00:00Z'),
  (pg_temp.sof050_id(5005),'SOF050-INACTIVE','Historical synthetic supplier',false,'2026-10-01T09:00:00Z');

INSERT INTO products (id,slug,name,kind,status,"salePriceToman","updatedAt")
VALUES (pg_temp.sof050_id(5006),'sof050-fixture','Synthetic jewelry','JEWELRY','ACTIVE',50000,'2026-10-01T08:00:00Z');

INSERT INTO product_variants (id,"productId",sku,"weightGrams","updatedAt")
VALUES (pg_temp.sof050_id(5007),pg_temp.sof050_id(5006),'SOF050-OLD',4.125,'2026-10-01T08:00:00Z');

INSERT INTO product_suppliers ("productId","supplierId","supplierPriceToman","isPreferred","updatedAt")
VALUES
  (pg_temp.sof050_id(5006),pg_temp.sof050_id(5004),12000,true,'2026-10-01T08:00:00Z'),
  (pg_temp.sof050_id(5006),pg_temp.sof050_id(5005),11000,true,'2026-10-01T09:00:00Z');

INSERT INTO inventory (id,"warehouseId","variantId","onHand",reserved,"updatedAt")
VALUES (pg_temp.sof050_id(5008),pg_temp.sof050_id(5003),pg_temp.sof050_id(5007),7,1,'2026-10-01T08:00:00Z');

INSERT INTO inventory_movements (id,"inventoryId",type,"onHandDelta","onHandAfter","reservedAfter",reason)
VALUES (pg_temp.sof050_id(5009),pg_temp.sof050_id(5008),'ADJUSTMENT',7,7,1,'Synthetic count');

INSERT INTO orders (id,"orderNumber","userId","warehouseId",status,"merchandiseTotalToman",
                    "grandTotalToman","discountTotalToman","reservationExpiresAt","createdAt","updatedAt","paidAt","deliveredAt")
VALUES
  (pg_temp.sof050_id(5010),'SOF050-REVIEW',pg_temp.sof050_id(5001),pg_temp.sof050_id(5003),
   'PENDING_PAYMENT',50000,50000,0,'2026-10-12T10:30:00Z','2026-10-01T09:30:00Z','2026-10-01T09:30:00Z',NULL,NULL),
  (pg_temp.sof050_id(5011),'SOF050-HISTORICAL',pg_temp.sof050_id(5001),pg_temp.sof050_id(5003),
   'DELIVERED',50000,45000,5000,'2026-10-12T10:30:00Z','2026-10-01T09:30:00Z','2026-10-02T09:30:00Z',
   '2026-10-01T10:00:00Z','2026-10-02T09:30:00Z');

INSERT INTO order_items (id,"orderId","variantId",quantity,"productNameSnapshot","skuSnapshot",
                         "unitSalePriceToman","lineTotalToman","createdAt")
VALUES
  (pg_temp.sof050_id(5012),pg_temp.sof050_id(5010),pg_temp.sof050_id(5007),1,'Synthetic jewelry','SOF050-OLD',50000,50000,'2026-10-01T09:30:00Z'),
  (pg_temp.sof050_id(5013),pg_temp.sof050_id(5011),pg_temp.sof050_id(5007),1,'Synthetic jewelry','SOF050-OLD',50000,50000,'2026-10-01T09:30:00Z');

INSERT INTO payments (id,"orderId",status,"amountToman","updatedAt","createdAt","paidAt","refundAllocatedToman")
VALUES
  (pg_temp.sof050_id(5014),pg_temp.sof050_id(5010),'AWAITING_REVIEW',50000,'2026-10-01T09:30:00Z','2026-10-01T09:30:00Z',NULL,0),
  (pg_temp.sof050_id(5015),pg_temp.sof050_id(5011),'PAID',45000,'2026-10-01T10:00:00Z','2026-10-01T09:30:00Z','2026-10-01T10:00:00Z',1000);

INSERT INTO payment_attempts (id,"paymentId","idempotencyKey",provider,status,"amountToman",
  "receiptData","receiptMimeType","receiptOriginalName","receiptSizeBytes","receiptUploadedAt","createdAt","updatedAt")
VALUES (pg_temp.sof050_id(5016),pg_temp.sof050_id(5014),'sof050-old-pending','card_to_card','AWAITING_REVIEW',50000,
  decode('ffd8ffd9','hex'),'image/jpeg','synthetic.jpg',4,'2026-10-01T10:00:00Z','2026-10-01T09:30:00Z','2026-10-01T10:00:00Z');

INSERT INTO payment_attempts (id,"paymentId","idempotencyKey",provider,status,"amountToman",authority,
  "paymentUrl","providerReference","verifiedAt","createdAt","updatedAt")
VALUES (pg_temp.sof050_id(5017),pg_temp.sof050_id(5015),'sof050-old-confirmed','irandargah','VERIFIED',45000,
  'synthetic-authority','https://fixture.invalid/pay','synthetic-reference','2026-10-01T10:00:00Z',
  '2026-10-01T09:30:00Z','2026-10-01T10:00:00Z');

INSERT INTO payment_refunds (id,"paymentId","idempotencyKey",status,"amountToman","updatedAt")
VALUES (pg_temp.sof050_id(5018),pg_temp.sof050_id(5015),'sof050-old-refund','PENDING',1000,'2026-10-02T09:40:00Z');

INSERT INTO campaign_link_identities (id,campaign) VALUES ('sof050-tracking','sof050-campaign');
INSERT INTO campaigns (id,slug,name,goal,channel,"ownerId","trackingId",status,"allProducts","productIds",
  "startsAt","endsAt","budgetToman",message,"updatedAt")
VALUES (pg_temp.sof050_id(5019),'sof050-campaign','Synthetic campaign','Fixture','site',pg_temp.sof050_id(5001),
  'sof050-tracking','ENDED',false,ARRAY[pg_temp.sof050_id(5006)],'2026-09-10','2026-10-02',25000,'Fixture','2026-10-02');

INSERT INTO order_price_quotes ("orderId","tokenHash","campaignId","merchandiseDiscountToman",
  "shippingDiscountToman",snapshot)
VALUES (pg_temp.sof050_id(5011),repeat('a',64),pg_temp.sof050_id(5019),5000,0,'{"version":1,"fixture":true}');

INSERT INTO campaign_offer_commitments ("orderId","campaignId","merchandiseDiscountToman","shippingDiscountToman",state)
VALUES (pg_temp.sof050_id(5011),pg_temp.sof050_id(5019),5000,0,'CAPTURED');

INSERT INTO campaign_quotas (id,"campaignId","productId","variantId","limit")
VALUES (pg_temp.sof050_id(5020),pg_temp.sof050_id(5019),pg_temp.sof050_id(5006),pg_temp.sof050_id(5007),4);

INSERT INTO campaign_quota_allocations ("quotaId","orderId",quantity,state)
VALUES (pg_temp.sof050_id(5020),pg_temp.sof050_id(5011),1,'CAPTURED');

WITH policy AS (
  INSERT INTO reward_policy_versions ("requestId",definition,"createdById")
  VALUES (pg_temp.sof050_id(5026),'{"fixture":true}',pg_temp.sof050_id(5001))
  RETURNING version
)
INSERT INTO wallet_lots (id,"userId","orderId","policyVersion",source,"sourceKey","grantedToman","pendingToman")
SELECT pg_temp.sof050_id(5021),pg_temp.sof050_id(5001),pg_temp.sof050_id(5011),version,
  'PURCHASE','sof050-lot',1250,1250 FROM policy;
INSERT INTO wallet_operations (id,"userId","idempotencyKey",fingerprint,kind)
VALUES (pg_temp.sof050_id(5022),pg_temp.sof050_id(5001),'sof050-wallet-grant',repeat('b',64),'GRANT');
INSERT INTO wallet_ledger_entries (id,"operationId","lotId","amountToman","toBucket")
VALUES (pg_temp.sof050_id(5023),pg_temp.sof050_id(5022),pg_temp.sof050_id(5021),1250,'PENDING');

INSERT INTO media (id,"storageKey","mimeType","sizeBytes","updatedAt","deletedAt")
VALUES
  (pg_temp.sof050_id(5024),'sof050/catalog.png','image/png',68,'2026-10-01',NULL),
  (pg_temp.sof050_id(5025),'sof050/retired.png','image/png',68,'2026-10-01','2026-10-02');
INSERT INTO product_media ("productId","mediaId","isPrimary")
VALUES (pg_temp.sof050_id(5006),pg_temp.sof050_id(5024),true);

INSERT INTO site_settings (id,"galleryName","catalogHeroMediaId","giftFinderRevision","updatedAt")
VALUES ('site','SOF-050 synthetic gallery',pg_temp.sof050_id(5024),7,'2026-10-01')
ON CONFLICT (id) DO UPDATE SET "galleryName" = EXCLUDED."galleryName",
  "catalogHeroMediaId" = EXCLUDED."catalogHeroMediaId", "giftFinderRevision" = EXCLUDED."giftFinderRevision";

COMMIT;
