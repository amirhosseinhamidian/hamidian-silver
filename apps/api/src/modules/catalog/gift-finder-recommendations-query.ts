import { Prisma } from '../../generated/prisma/client';
import { catalogCategorySubtreeCte } from './catalog-category-counts';
import { buildCatalogAttributeValuesCtes } from './catalog-facet-attributes';
import { catalogRankingSql } from './catalog-ranking';
import {
  buildCatalogStockCte,
  buildCatalogVariantStockSql,
  catalogActiveVariantCriteria,
  catalogVariantStockJoins,
} from './catalog-variant-filter';
import type { CatalogFacetPageRow } from './catalog-facets-query';
import {
  GIFT_FINDER_PAGE_SIZE,
  GiftFinderSort,
  type GiftFinderReasonDto,
  type GiftFinderRecommendationDto,
  type GiftFinderRecommendationsQueryDto,
} from './dto/gift-finder-recommendations.dto';
import { PublicCatalogSort } from './dto/public-catalog-query.dto';

const SECTION_SIZE = 4;
const DIRECT_MATCH_WEIGHT = 2;
const MAPPED_MATCH_WEIGHT = 1;

type GiftMatch = Pick<
  GiftFinderRecommendationDto,
  'matchedVariantId' | 'matchedPriceToman' | 'section' | 'match' | 'reasons'
>;

export type GiftFinderPageRow = Pick<CatalogFacetPageRow, 'total'> & {
  items: (CatalogFacetPageRow['items'][number] & GiftMatch)[];
  suggestedBudget: number | null;
};

export type GiftFinderCriteria = Omit<GiftFinderRecommendationsQueryDto, 'categories'> & {
  categoryIds?: readonly string[];
};

function requestedPreferences({
  recipient,
  occasion,
  styles = [],
}: GiftFinderRecommendationsQueryDto) {
  const choices: { group: GiftFinderReasonDto['group']; code: string; value: string }[] = [];
  if (recipient?.startsWith('recipient:')) {
    choices.push({ group: 'recipient', code: 'gift-recipient', value: recipient.slice(10) });
  } else if (recipient) {
    choices.push({ group: 'recipient', code: 'intended-for', value: recipient });
  }
  if (occasion) choices.push({ group: 'occasion', code: 'gift-occasion', value: occasion });
  return choices.concat(styles.map((value) => ({ group: 'style', code: 'gift-style', value })));
}

export function buildGiftFinderRecommendationsQuery(query: GiftFinderCriteria) {
  const { categoryIds = [], minBudget = 1, budget, page = 1, sort } = query;
  const preferences = requestedPreferences(query);
  const attributes = [...new Set(preferences.map(({ code }) => code))];
  const ranking = catalogRankingSql(PublicCatalogSort.FEATURED);
  const otherOrder =
    sort === GiftFinderSort.PRICE_ASC
      ? Prisma.sql`CASE WHEN section = 2 THEN "salePriceToman" END ASC NULLS LAST,`
      : sort === GiftFinderSort.PRICE_DESC
        ? Prisma.sql`CASE WHEN section = 2 THEN "salePriceToman" END DESC NULLS LAST,`
        : Prisma.empty;

  return Prisma.sql`
    WITH RECURSIVE ${catalogCategorySubtreeCte},
    scoped_products AS MATERIALIZED (
      SELECT product.id, product."createdAt", product."purchaseMode", product."sizeMode",
        product."salePriceToman", product."compareAtPriceToman"
      FROM "products" product
      WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL
      ${
        categoryIds.length
          ? Prisma.sql`AND product.id IN (
            SELECT membership."productId" FROM "product_categories" membership
            JOIN subtree ON subtree."categoryId" = membership."categoryId"
            WHERE subtree."rootId" IN (${Prisma.join(categoryIds.map((id) => Prisma.sql`${id}::uuid`))})
          )`
          : Prisma.empty
      }
    ),
    ${buildCatalogStockCte(true)},
    variant_candidates AS MATERIALIZED (
      SELECT variant.id, variant."productId", variant."lengthMm",
        CASE WHEN size."isActive" AND size."deletedAt" IS NULL AND size_group."isActive"
          AND size_group."deletedAt" IS NULL THEN size.id END AS "sizeId",
        COALESCE(variant."salePriceToman", product."salePriceToman") AS "salePriceToman",
        COALESCE(variant."compareAtPriceToman", product."compareAtPriceToman") AS "compareAtPriceToman",
        ${buildCatalogVariantStockSql(true)} AS quantity
      FROM scoped_products product
      JOIN "product_variants" variant ON variant."productId" = product.id
      ${catalogVariantStockJoins}
      WHERE COALESCE(variant."salePriceToman", product."salePriceToman") >= ${minBudget}
        ${catalogActiveVariantCriteria}
    ),
    eligible_products AS MATERIALIZED (
      SELECT DISTINCT ON (variant."productId") variant."productId" AS id,
        variant.id AS "variantId", variant."sizeId", variant."lengthMm", variant.quantity,
        variant."salePriceToman", variant."compareAtPriceToman", product."createdAt",
        CASE WHEN product."purchaseMode" = 'COMPOSITE' THEN MAX(variant.quantity) OVER stock_by_product
          ELSE SUM(variant.quantity) OVER stock_by_product END AS "availableQuantity"
      FROM variant_candidates variant
      JOIN scoped_products product ON product.id = variant."productId"
      WHERE variant.quantity > 0
        ${budget === undefined ? Prisma.empty : Prisma.sql`AND variant."salePriceToman" <= ${budget}`}
      WINDOW stock_by_product AS (PARTITION BY variant."productId")
      ORDER BY variant."productId", variant."salePriceToman", variant.id
    ),
    ${
      preferences.length
        ? Prisma.sql`${buildCatalogAttributeValuesCtes(attributes)},
    requested_preferences AS MATERIALIZED (
      SELECT preference.*, options.label
      FROM jsonb_to_recordset(${JSON.stringify(preferences)}::jsonb)
      AS preference("group" text, code text, value text)
      JOIN attribute_options options ON options.code = preference.code AND options.value = preference.value
    ),
    best_group_matches AS (
      SELECT DISTINCT ON (choices."productId", requested."group")
        choices."productId", requested."group", requested.label,
        CASE WHEN origin."legacyValue" IS NULL THEN ${DIRECT_MATCH_WEIGHT}::int
          ELSE ${MAPPED_MATCH_WEIGHT}::int END AS weight
      FROM valid_attribute_choices choices
      JOIN requested_preferences requested ON requested.code = choices.code AND requested.value = ANY(choices.choices)
      -- Appending another option keeps the provenance of each option already present.
      LEFT JOIN LATERAL (
        SELECT history."legacyValue"
        FROM "catalog_product_attribute_values" history
        LEFT JOIN "catalog_product_attribute_values" previous
          ON previous."productId" = history."productId" AND previous."attributeCode" = history."attributeCode"
          AND previous.revision = history.revision - 1
        WHERE history."productId" = choices."productId" AND history."attributeCode" = choices.code
          AND history.revision <= choices.revision
          AND (history.value ->> 'optionCode' = requested.value OR (history.value -> 'optionCodes') ? requested.value)
          AND NOT COALESCE(previous.value ->> 'optionCode' = requested.value OR (previous.value -> 'optionCodes') ? requested.value, false)
        ORDER BY history.revision DESC LIMIT 1
      ) origin ON TRUE
      ORDER BY choices."productId", requested."group", weight DESC, requested.value
    ),
    preferences_by_product AS (
      SELECT "productId", SUM(weight) AS score, jsonb_agg(jsonb_build_object(
        'group', "group", 'label', label,
        'match', CASE WHEN weight = ${DIRECT_MATCH_WEIGHT} THEN 'direct' ELSE 'mapped' END
      ) ORDER BY "group") AS reasons
      FROM best_group_matches GROUP BY "productId"
    ),`
        : Prisma.empty
    }
    relevance AS (
      SELECT eligible.*,
        ${preferences.length ? Prisma.sql`COALESCE(fit.score, 0) AS score, COALESCE(fit.reasons, '[]'::jsonb) AS reasons` : Prisma.sql`0 AS score, '[]'::jsonb AS reasons`}
      FROM eligible_products eligible
      ${preferences.length ? Prisma.sql`LEFT JOIN preferences_by_product fit ON fit."productId" = eligible.id` : Prisma.empty}
    ),
    ranked AS MATERIALIZED (
      SELECT p.*, ROW_NUMBER() OVER (ORDER BY p.score DESC, ${ranking.order}) AS relevance
      FROM relevance p ${ranking.join}
    ),
    economical AS (
      SELECT id FROM ranked
      WHERE relevance > ${SECTION_SIZE} AND "salePriceToman" < (
        SELECT MIN("salePriceToman") FROM ranked WHERE relevance <= ${SECTION_SIZE}
      )
      ORDER BY "salePriceToman", relevance LIMIT ${SECTION_SIZE}
    ),
    sections AS (
      SELECT ranked.*, CASE WHEN relevance <= ${SECTION_SIZE} THEN 0
        WHEN economical.id IS NOT NULL THEN 1 ELSE 2 END AS section
      FROM ranked LEFT JOIN economical ON economical.id = ranked.id
    ),
    result_page AS (
      SELECT *, ROW_NUMBER() OVER (ORDER BY section,
        CASE WHEN section = 1 THEN "salePriceToman" END ASC NULLS LAST,
        ${otherOrder} relevance) AS position
      FROM sections ORDER BY position LIMIT ${GIFT_FINDER_PAGE_SIZE} OFFSET ${(page - 1) * GIFT_FINDER_PAGE_SIZE}
    )
    SELECT (SELECT COUNT(*) FROM eligible_products) AS total,
      ${
        budget === undefined
          ? Prisma.sql`NULL::integer`
          : Prisma.sql`CASE WHEN NOT EXISTS (SELECT 1 FROM eligible_products) THEN (
        SELECT MIN("salePriceToman") FROM variant_candidates WHERE quantity > 0 AND "salePriceToman" > ${budget}
      ) END`
      } AS "suggestedBudget",
      COALESCE((SELECT jsonb_agg(jsonb_build_object(
        'id', id, 'availableQuantity', "availableQuantity", 'salePriceToman', "salePriceToman",
        'compareAtPriceToman', "compareAtPriceToman",
        'variants', jsonb_build_array(jsonb_build_object('id', "variantId", 'sizeId', "sizeId",
          'lengthMm', "lengthMm", 'availableQuantity', quantity)),
        'matchedVariantId', "variantId", 'matchedPriceToman', "salePriceToman",
        'section', CASE section WHEN 0 THEN 'best' WHEN 1 THEN 'economical' ELSE 'other' END,
        'match', CASE WHEN score > 0 THEN 'matched' WHEN ${preferences.length > 0} THEN 'nearby' ELSE 'neutral' END,
        'reasons', reasons
      ) ORDER BY position) FROM result_page), '[]'::jsonb) AS items
  `;
}
