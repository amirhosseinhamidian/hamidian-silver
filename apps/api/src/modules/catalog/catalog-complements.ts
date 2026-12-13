import { BadRequestException, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { ProductRelationKind } from '../../generated/prisma/enums';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  buildCatalogStockCte,
  buildCatalogVariantStockSql,
  catalogActiveVariantCriteria,
  catalogVariantStockJoins,
} from './catalog-variant-filter';

export async function writeProductComplements(
  transaction: Prisma.TransactionClient,
  productId: string,
  ids: readonly string[],
) {
  const targets = ids.map((id) => id.toLowerCase());
  if (new Set(targets).size !== targets.length || targets.includes(productId.toLowerCase())) {
    throw new BadRequestException('مکمل باید محصول دیگری باشد و هر محصول فقط یک بار انتخاب شود.');
  }
  if (targets.length) {
    const count = await transaction.product.count({
      where: { id: { in: targets }, deletedAt: null },
    });
    if (count !== targets.length) throw new NotFoundException('یکی از محصولات مکمل در دسترس نیست.');
  }
  await transaction.productRelation.deleteMany({
    where: { sourceProductId: productId, kind: ProductRelationKind.COMPLEMENT },
  });
  if (targets.length) {
    await transaction.productRelation.createMany({
      data: targets.map((targetProductId, priority) => ({
        kind: ProductRelationKind.COMPLEMENT,
        sourceProductId: productId,
        targetProductId,
        priority,
      })),
    });
  }
}

// A clear, stale revision, or retired definition means that there is no usable evidence.
function currentEvidence(productId: Prisma.Sql, code: Prisma.Sql, kind: 'NUMBER' | 'BOOLEAN') {
  return Prisma.sql`
    SELECT CASE WHEN version."isActive" AND version.source = 'MANUAL'
      AND version.kind = ${kind}::"CatalogAttributeKind"
      ${kind === 'NUMBER' ? Prisma.sql`AND version.unit = 'MILLIMETER'` : Prisma.empty}
      AND value."definitionVersion" = version.version
      THEN value.value END AS value
    FROM "catalog_product_attribute_values" value
    JOIN "catalog_attribute_definitions" definition ON definition.code = value."attributeCode"
    JOIN "catalog_attribute_versions" version ON version."attributeCode" = definition.code
      AND version.version = definition."currentVersion"
    WHERE value."productId" = ${productId} AND value."attributeCode" = ${code}
    ORDER BY value.revision DESC LIMIT 1
  `;
}

export async function readComplementCandidates(
  reader: Pick<PrismaService, '$queryRaw'>,
  sources: readonly string[],
  excluded: readonly string[],
) {
  if (!sources.length) return [];
  const input = Prisma.join(
    sources.map((slug, index) => Prisma.sql`(${slug}::text, ${index}::int)`),
  );
  const omit = [...new Set([...sources, ...excluded])];
  const relevantVariants = Prisma.sql`
    SELECT id FROM "product_variants" WHERE "productId" IN (SELECT id FROM candidates)
    UNION
    SELECT recipe."componentVariantId" FROM "product_variant_components" recipe
    JOIN "product_variants" bundle ON bundle.id = recipe."bundleVariantId"
    WHERE bundle."productId" IN (SELECT id FROM candidates)`;
  return reader.$queryRaw<{ id: string; sourceSlug: string }[]>(Prisma.sql`
    WITH input(slug, position) AS (VALUES ${input}),
    sources AS (
      SELECT product.id, product.slug, input.position
      FROM input JOIN "products" product ON product.slug = input.slug
      WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL
    ),
    rules AS (
      SELECT DISTINCT ON (source.id, target."productId") source.id AS source_id,
        target."productId" AS target_id, rule.*
      FROM sources source
      JOIN "product_categories" membership ON membership."productId" = source.id
      JOIN "product_complement_rules" rule ON rule."sourceCategoryId" = membership."categoryId"
        AND rule."isActive"
      JOIN "categories" origin ON origin.id = rule."sourceCategoryId"
        AND origin."isActive" AND origin."deletedAt" IS NULL
      JOIN "categories" destination ON destination.id = rule."targetCategoryId"
        AND destination."isActive" AND destination."deletedAt" IS NULL
      JOIN "product_categories" target ON target."categoryId" = destination.id
      ORDER BY source.id, target."productId", rule.priority, rule.id
    ),
    links AS (
      SELECT source.id AS source_id, relation."targetProductId" AS target_id, relation.priority, 0 AS tier
      FROM sources source JOIN "product_relations" relation
        ON relation."sourceProductId" = source.id AND relation.kind = 'COMPLEMENT'
      UNION ALL
      SELECT source_id, target_id, priority, 1 AS tier FROM rules
    ),
    candidates AS (
      SELECT DISTINCT ON (product.id) product.id, source.slug AS "sourceSlug",
        links.tier, links.priority, source.position
      FROM links
      JOIN sources source ON source.id = links.source_id
      JOIN "products" product ON product.id = links.target_id
      LEFT JOIN rules rule ON rule.source_id = source.id AND rule.target_id = product.id
      LEFT JOIN LATERAL (${currentEvidence(Prisma.sql`source.id`, Prisma.sql`rule."sourceAbsentAttributeCode"`, 'BOOLEAN')}) absent ON true
      LEFT JOIN LATERAL (${currentEvidence(Prisma.sql`source.id`, Prisma.sql`rule."sourceOpeningAttributeCode"`, 'NUMBER')}) opening ON true
      LEFT JOIN LATERAL (${currentEvidence(Prisma.sql`product.id`, Prisma.sql`rule."targetWidthAttributeCode"`, 'NUMBER')}) width ON true
      WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL
        AND product.slug NOT IN (${Prisma.join(omit)})
        AND (rule."sourceAbsentAttributeCode" IS NULL OR absent.value->'boolean' = 'false'::jsonb)
        AND CASE
          WHEN jsonb_typeof(opening.value->'number') = 'number' AND jsonb_typeof(width.value->'number') = 'number'
            THEN (opening.value->>'number')::numeric >= (width.value->>'number')::numeric
          ELSE NOT COALESCE(rule."requireKnownFit", false)
        END
      ORDER BY product.id, links.tier, links.priority, source.position
    ),
    ${buildCatalogStockCte(true, relevantVariants)}
    SELECT candidate.id, candidate."sourceSlug"
    FROM candidates candidate
    JOIN "products" product ON product.id = candidate.id
    WHERE EXISTS (
      SELECT 1 FROM "product_variants" variant
      ${catalogVariantStockJoins}
      WHERE variant."productId" = product.id ${catalogActiveVariantCriteria}
        AND COALESCE(variant."salePriceToman", product."salePriceToman") IS NOT NULL
        AND ${buildCatalogVariantStockSql(true)} > 0
    )
    ORDER BY candidate.tier, candidate.priority, candidate.position, candidate.id
    LIMIT 4
  `);
}
