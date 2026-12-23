\set ON_ERROR_STOP on
BEGIN;
SET LOCAL TIME ZONE 'UTC';

CREATE FUNCTION pg_temp.sof050_id(integer) RETURNS uuid LANGUAGE sql IMMUTABLE STRICT AS $$
  SELECT ('00000000-0000-4000-8000-' || lpad($1::text, 12, '0'))::uuid
$$;

INSERT INTO finance_openings (id,"startDay","startAt","actorId",rows)
VALUES (1,'2026-10-10','2026-10-09T20:30:00Z',pg_temp.sof050_id(5001),
  '[{"id":"fixture:unresolved","kind":"OTHER_LIABILITY","label":"Synthetic amount unavailable","amountToman":null}]');

INSERT INTO orders (id,"orderNumber","userId","warehouseId",status,channel,"socialRequestId","socialRequestHash",
  "socialCustomerName","shippingPricingModeSnapshot","merchandiseTotalToman","grandTotalToman","reservationExpiresAt",
  "createdAt","updatedAt","paidAt","deliveredAt")
VALUES (pg_temp.sof050_id(5051),'SOF050-BALE',pg_temp.sof050_id(5001),pg_temp.sof050_id(5003),'DELIVERED',
  'BALE',pg_temp.sof050_id(5052),repeat('c',64),'Synthetic customer','COLLECT',50000,50000,'2026-10-25T10:00:00Z',
  '2026-10-20T08:00:00Z','2026-10-20T09:30:00Z','2026-10-20T08:30:00Z','2026-10-20T09:30:00Z');

INSERT INTO order_items (id,"orderId","variantId",quantity,"productNameSnapshot","skuSnapshot",
  "unitSalePriceToman","lineTotalToman","stockSource","dedicatedStockRevision","createdAt")
VALUES (pg_temp.sof050_id(5053),pg_temp.sof050_id(5051),pg_temp.sof050_id(5007),1,'Synthetic jewelry','SOF050-OLD',
  50000,50000,'DEDICATED',1,'2026-10-20T08:00:00Z');

INSERT INTO payments (id,"orderId",status,"amountToman","verifiedReceivedToman","createdAt","updatedAt","paidAt")
VALUES (pg_temp.sof050_id(5054),pg_temp.sof050_id(5051),'PAID',50000,50000,'2026-10-20T08:00:00Z',
  '2026-10-20T08:30:00Z','2026-10-20T08:30:00Z');

INSERT INTO payment_attempts (id,"paymentId","idempotencyKey",provider,status,"amountToman","providerReference",
  "verifiedAt","receiptData","receiptMimeType","receiptOriginalName","receiptSizeBytes","receiptUploadedAt",
  "receiptVerifiedByUserId","receiptVerifiedAt","receiptAccountId","createdAt","updatedAt")
VALUES (pg_temp.sof050_id(5055),pg_temp.sof050_id(5054),'sof050-candidate-confirmed','card_to_card','VERIFIED',50000,
  'sof050-bank-proof','2026-10-20T08:30:00Z',decode('ffd8ffd9','hex'),'image/jpeg','synthetic-proof.jpg',4,
  '2026-10-20T08:15:00Z',pg_temp.sof050_id(5001),'2026-10-20T08:30:00Z',pg_temp.sof050_id(5002),'2026-10-20T08:00:00Z','2026-10-20T08:30:00Z');

INSERT INTO payment_receipt_proofs ("attemptId",issuer,reference,"accountId","amountToman","effectiveAt",journaled)
VALUES (pg_temp.sof050_id(5055),'bank:' || pg_temp.sof050_id(5002),'sof050-bank-proof',pg_temp.sof050_id(5002),
  50000,'2026-10-20T08:30:00Z',true);

INSERT INTO inventory_dedicated_lots (id,"inventoryId",quantity,"weightGrams","purityPermille","purchaseCostToman",disposition,version)
VALUES (pg_temp.sof050_id(5056),pg_temp.sof050_id(5008),1,4.125,925,2000,'AVAILABLE',2);
INSERT INTO order_dedicated_stock_allocations (id,"orderItemId","lotId",revision,quantity,"weightGrams","costToman",state)
VALUES (pg_temp.sof050_id(5057),pg_temp.sof050_id(5053),pg_temp.sof050_id(5056),1,1,4.125,2000,'SOLD');

INSERT INTO inventory_movements (id,"inventoryId","dedicatedLotId",type,"onHandAfter","reservedAfter",
  "referenceType","referenceId","dedicatedSnapshot","createdAt")
VALUES (pg_temp.sof050_id(5058),pg_temp.sof050_id(5008),pg_temp.sof050_id(5056),'SALE',7,1,
  'DEDICATED_ORDER',pg_temp.sof050_id(5051),
  '{"operation":"SALE","before":{"quantity":2,"reserved":1,"weightGrams":"8.25","purchaseCostToman":"4000"},
    "after":{"quantity":1,"reserved":0,"weightGrams":"4.125","purchaseCostToman":"2000"}}','2026-10-20T08:30:00Z');

INSERT INTO finance_journal_events (id,"sourceNamespace","sourceId",kind,"orderId","effectiveAt","totalToman","postingCount")
VALUES
  (pg_temp.sof050_id(5060),'payment.receipt',pg_temp.sof050_id(5055)::text,'CUSTOMER_RECEIPT',
   pg_temp.sof050_id(5051),'2026-10-20T08:30:00Z',50000,2),
  (pg_temp.sof050_id(5061),'order.delivery',pg_temp.sof050_id(5051)::text,'SALE_RECOGNITION',
   pg_temp.sof050_id(5051),'2026-10-20T09:30:00Z',50000,2),
  (pg_temp.sof050_id(5062),'order.dedicated-cost',pg_temp.sof050_id(5051)::text,'COST_OF_SALES',
   pg_temp.sof050_id(5051),'2026-10-20T09:30:00Z',2000,2),
  (pg_temp.sof050_id(5063),'fund.movement',pg_temp.sof050_id(5065)::text,'FUND_MOVEMENT',
   NULL,'2026-10-19T20:30:00Z',12000,2);

INSERT INTO finance_journal_postings ("eventId",position,"accountRef",side,"amountToman")
VALUES
  (pg_temp.sof050_id(5060),0,'finance-account:' || pg_temp.sof050_id(5002),'DEBIT',50000),
  (pg_temp.sof050_id(5060),1,'liability:customer-advances','CREDIT',50000),
  (pg_temp.sof050_id(5061),0,'liability:customer-advances','DEBIT',50000),
  (pg_temp.sof050_id(5061),1,'revenue:sales','CREDIT',50000),
  (pg_temp.sof050_id(5062),0,'cost:dedicated-inventory','DEBIT',2000),
  (pg_temp.sof050_id(5062),1,'asset:dedicated-inventory','CREDIT',2000),
  (pg_temp.sof050_id(5063),0,'asset:fund:' || pg_temp.sof050_id(5064) || ':silver_925','DEBIT',12000),
  (pg_temp.sof050_id(5063),1,'finance-account:' || pg_temp.sof050_id(5002),'CREDIT',12000);

INSERT INTO finance_funds (id,name,"allocationMode","createdById","createdAt")
VALUES (pg_temp.sof050_id(5064),'Synthetic reserve','MANUAL',pg_temp.sof050_id(5001),'2026-10-20T08:00:00Z');
INSERT INTO finance_fund_positions ("fundId",asset,quantity,"costBasisToman")
VALUES (pg_temp.sof050_id(5064),'SILVER_925',8,12000);
INSERT INTO finance_fund_movements (id,"fundId","accountId",kind,day,asset,quantity,"targetCostToman","actorId","requestHash",legs,"journalId")
VALUES (pg_temp.sof050_id(5065),pg_temp.sof050_id(5064),pg_temp.sof050_id(5002),'DEPOSIT','2026-10-20',
  'SILVER_925',8,12000,pg_temp.sof050_id(5001),repeat('d',64),
  jsonb_build_array(jsonb_build_object('asset','SILVER_925','fundId',pg_temp.sof050_id(5064),
    'before','0','after','8','beforeCostToman','0','afterCostToman','12000')),pg_temp.sof050_id(5063));

INSERT INTO finance_documents (id,"fundMovementId","actorId","mimeType","sizeBytes",data,"contentHash")
VALUES (pg_temp.sof050_id(5066),pg_temp.sof050_id(5065),pg_temp.sof050_id(5001),'image/jpeg',
  4,decode('ffd8ffd9','hex'),encode(sha256(decode('ffd8ffd9','hex')),'hex'));

INSERT INTO finance_periods ("startDay","endDay",version,"closedAt",snapshot,"costReviewed","taxReviewed")
VALUES ('2026-08-23','2026-09-23',1,'2026-09-24',
  '{"fixture":true,"total":{"recognizedRevenueToman":"0"}}',true,true);

UPDATE site_settings SET "dedicatedStockGoalGrams"=25.125,"dedicatedStockGoalVersion"=1 WHERE id='site';
COMMIT;
