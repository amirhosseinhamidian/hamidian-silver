BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';

WITH facts AS (
  SELECT campaign.id, campaign.slug, campaign.kind, campaign.status, campaign.revision,
    campaign."archivedAt", campaign."startsAt", campaign."endsAt",
    campaign."trackingId", identity.campaign AS "trackingLabel",
    campaign."managementPurpose",
    COALESCE((to_jsonb(campaign.*)->>'activityVersion')::int, 1) AS "contractVersion",
    (to_jsonb(campaign.*)->>'salesFestivalId')::uuid AS "salesFestivalId",
    campaign."relatedFestivalId", campaign."relatedSalesCampaignId",
    (to_jsonb(related_sale.*)->>'salesFestivalId')::uuid AS "relatedSalesFestivalId",
    split_part(campaign."marketingDestinationPath", '?', 1) AS "destinationPath",
    landing.slug AS "publicSlug",
    COALESCE(landing.publication->>'schemaVersion' = '1', false) OR EXISTS (
      SELECT 1 FROM campaign_revisions AS revision
      WHERE revision."campaignId" = campaign.id
        AND revision.snapshot #>> '{publishedLanding,schemaVersion}' = '1'
    ) AS "hasPublishedSnapshot",
    promotion.version AS "promotionVersion",
    quotes.total AS "quoteCount", attribution.total AS "attributedOrders",
    quotas.total AS "quotaCount", quotas."manualSold", allocation.reserved, allocation.captured,
    campaign."marketingDestinationPath" IS NOT NULL
      OR campaign."relatedFestivalId" IS NOT NULL
      OR campaign."relatedSalesCampaignId" IS NOT NULL AS "explicitMarketing",
    COALESCE(campaign."plannedChannelCostToman" > 0, false) OR EXISTS (
      SELECT 1 FROM growth_campaign_costs AS cost
      WHERE cost."campaignId" = campaign."trackingId" AND cost."amountToman" > 0
    ) AS "hasChannelCost"
  FROM campaigns AS campaign
  JOIN campaign_link_identities AS identity ON identity.id = campaign."trackingId"
  LEFT JOIN campaign_landings AS landing ON landing."campaignId" = campaign.id
  LEFT JOIN campaign_promotions AS promotion ON promotion."campaignId" = campaign.id
  LEFT JOIN campaigns AS related_sale ON related_sale.id = campaign."relatedSalesCampaignId"
  CROSS JOIN LATERAL (
    SELECT count(*) AS total FROM order_price_quotes AS quote WHERE quote."campaignId" = campaign.id
  ) AS quotes
  CROSS JOIN LATERAL (
    SELECT count(*) AS total FROM order_attributions AS touch WHERE touch."campaignId" = campaign."trackingId"
  ) AS attribution
  CROSS JOIN LATERAL (
    SELECT count(*) AS total, COALESCE(sum(quota."manualSold"), 0) AS "manualSold"
    FROM campaign_quotas AS quota WHERE quota."campaignId" = campaign.id
  ) AS quotas
  CROSS JOIN LATERAL (
    SELECT COALESCE(sum(entry.quantity) FILTER (WHERE entry.state = 'RESERVED'), 0) AS reserved,
      COALESCE(sum(entry.quantity) FILTER (WHERE entry.state = 'CAPTURED'), 0) AS captured
    FROM campaign_quotas AS quota
    JOIN campaign_quota_allocations AS entry ON entry."quotaId" = quota.id
    WHERE quota."campaignId" = campaign.id
  ) AS allocation
), signals AS (
  SELECT facts.*,
    COALESCE("managementPurpose" = 'SALES', false) OR "promotionVersion" IS NOT NULL
      OR "quotaCount" > 0 OR "quoteCount" > 0 AS "salesEvidence",
    kind = 'MARKETING' OR "explicitMarketing" OR "hasChannelCost" AS "marketingEvidence"
  FROM facts
), roles AS (
  SELECT signals.*, CASE
    WHEN kind = 'FESTIVAL' THEN 'FESTIVAL'
    WHEN "salesEvidence" AND "marketingEvidence" THEN 'MIXED'
    WHEN "salesEvidence" THEN 'SALES'
    WHEN "marketingEvidence" THEN 'MARKETING'
    ELSE 'UNCLASSIFIED'
  END AS role
  FROM signals
), review AS (
  SELECT roles.*, array_remove(ARRAY[
    CASE WHEN role = 'MIXED' THEN 'MIXED_EVIDENCE' END,
    CASE WHEN role = 'UNCLASSIFIED' THEN 'MISSING_ROLE_EVIDENCE' END,
    CASE WHEN role = 'FESTIVAL' AND "salesEvidence" THEN 'FESTIVAL_OWNS_LEGACY_SALES' END,
    CASE WHEN "relatedFestivalId" IS NOT NULL AND "relatedSalesCampaignId" IS NOT NULL
      AND "relatedFestivalId" IS DISTINCT FROM "relatedSalesFestivalId" THEN 'UNVERIFIED_DUAL_LINK' END,
    CASE WHEN reserved > 0 THEN 'OPEN_QUOTA_RESERVATION' END,
    CASE WHEN "publicSlug" IS NOT NULL AND status = 'ENDED'
      AND NOT "hasPublishedSnapshot" THEN 'MISSING_PUBLICATION_SNAPSHOT' END
  ], NULL) AS "reviewReasons"
  FROM roles
), conflicts AS (
  SELECT earlier.id AS "firstId", later.id AS "secondId"
  FROM roles AS earlier
  JOIN roles AS later ON earlier.id < later.id
    AND earlier."startsAt" < later."endsAt" AND later."startsAt" < earlier."endsAt"
  WHERE earlier.role = 'FESTIVAL' AND later.role = 'FESTIVAL'
    AND earlier."archivedAt" IS NULL AND later."archivedAt" IS NULL
    AND earlier.status IN ('APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED')
    AND later.status IN ('APPROVED', 'SCHEDULED', 'ACTIVE', 'PAUSED')
)
SELECT jsonb_build_object(
  'campaigns', COALESCE((SELECT jsonb_agg(to_jsonb(review) ORDER BY slug, id) FROM review), '[]'::jsonb),
  'counts', COALESCE((SELECT jsonb_agg(to_jsonb(totals) ORDER BY "contractVersion", role) FROM (
    SELECT "contractVersion", role, count(*) AS total,
      count(*) FILTER (WHERE cardinality("reviewReasons") > 0) AS "needsReview"
    FROM review GROUP BY "contractVersion", role
  ) AS totals), '[]'::jsonb),
  'festivalConflicts', COALESCE((SELECT jsonb_agg(to_jsonb(conflicts) ORDER BY "firstId", "secondId") FROM conflicts), '[]'::jsonb)
);

COMMIT;
