import { Prisma } from '../../generated/prisma/client';
import { catalogCategorySubtreeCte } from './catalog-category-counts';
import { catalogActiveVariantCriteria } from './catalog-variant-filter';
import type { PublicCatalogFacetsQueryDto } from './dto/public-catalog-facets.dto';

type CategoryDimensions = {
  sizeGroupId: string | null;
  sizeIds: Set<string>;
  lengthCode: string | null;
  lengthsMm: Set<number>;
};

const noDimensions: CategoryDimensions = {
  sizeGroupId: null,
  sizeIds: new Set(),
  lengthCode: null,
  lengthsMm: new Set(),
};

export function catalogDimensionRoots(query: PublicCatalogFacetsQueryDto) {
  return query.categories?.length
    ? query.categories
    : query.scopeCategory
      ? [query.scopeCategory]
      : [];
}

export function withinDimensionRoots(query: PublicCatalogFacetsQueryDto) {
  const roots = catalogDimensionRoots(query);
  return roots.length
    ? Prisma.sql`EXISTS (
      SELECT 1 FROM subtree path JOIN "categories" root ON root.id = path."rootId"
      WHERE path."categoryId" = membership."categoryId" AND root.slug IN (${Prisma.join(roots)})
      ${
        query.scopeCategory
          ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM subtree page JOIN "categories" category ON category.id = page."rootId"
        WHERE page."categoryId" = root.id AND category.slug = ${query.scopeCategory}
      )`
          : Prisma.empty
      }
    )`
    : Prisma.sql`FALSE`;
}

export const applicableLengthDefinition = Prisma.sql`
  EXISTS (
    SELECT 1 FROM subtree allowed WHERE allowed."rootId" = ANY(definition."categoryIds")
      AND allowed."categoryId" = membership."categoryId"
  ) AND NOT EXISTS (
    SELECT 1 FROM subtree denied WHERE denied."rootId" = ANY(definition."excludedCategoryIds")
      AND denied."categoryId" = membership."categoryId"
  )
`;

export const lengthDefinitions = Prisma.sql`
  SELECT revision.* FROM "catalog_attribute_definitions" attribute
  JOIN "catalog_attribute_versions" revision ON revision."attributeCode" = attribute.code
    AND revision.version = attribute."currentVersion"
  WHERE revision."isActive" AND revision.source = 'VARIANT_LENGTH' AND revision.unit = 'MILLIMETER'
`;

type DimensionRow = {
  root: string;
  kind: 'size' | 'length';
  meaning: string;
  values: string[];
};

export async function readCategoryDimensions(
  reader: Prisma.TransactionClient,
  query: PublicCatalogFacetsQueryDto,
): Promise<CategoryDimensions> {
  const roots = [...new Set(catalogDimensionRoots(query))];
  if (!roots.length) return noDimensions;
  // Discover compatible values independently of other filters and temporary stock changes.
  const rows = await reader.$queryRaw<DimensionRow[]>`
    WITH RECURSIVE ${catalogCategorySubtreeCte},
    category_members AS MATERIALIZED (
      SELECT DISTINCT root.slug AS root, membership."categoryId", membership."productId"
      FROM "product_categories" membership
      JOIN subtree path ON path."categoryId" = membership."categoryId"
      JOIN "categories" root ON root.id = path."rootId"
      WHERE root.slug IN (${Prisma.join(roots)})
      ${
        query.scopeCategory
          ? Prisma.sql`AND EXISTS (
        SELECT 1 FROM subtree page JOIN "categories" category ON category.id = page."rootId"
        WHERE page."categoryId" = root.id AND category.slug = ${query.scopeCategory}
      )`
          : Prisma.empty
      }
    ),
    definitions AS (${lengthDefinitions}),
    variants AS MATERIALIZED (
      SELECT DISTINCT membership.root, membership."categoryId", variant."lengthMm",
        CASE WHEN product."sizeMode" = 'SIZED' THEN size.id END AS "sizeId",
        size_group.id AS "groupId"
      FROM category_members membership JOIN "products" product ON product.id = membership."productId"
      JOIN "product_variants" variant ON variant."productId" = product.id
      LEFT JOIN "sizes" size ON size.id = variant."sizeId"
      LEFT JOIN "size_groups" size_group ON size_group.id = size."groupId"
      WHERE product.status = 'ACTIVE' AND product."deletedAt" IS NULL ${catalogActiveVariantCriteria}
    )
    SELECT root, 'size' AS kind, "groupId"::text AS meaning, array_agg(DISTINCT "sizeId"::text) AS values
    FROM variants WHERE "sizeId" IS NOT NULL GROUP BY root, "groupId"
    UNION ALL
    SELECT root, 'length', definition."attributeCode", array_agg(DISTINCT "lengthMm"::text)
    FROM variants membership CROSS JOIN definitions definition
    WHERE "lengthMm" BETWEEN 1 AND 100000 AND ${applicableLengthDefinition}
    GROUP BY root, definition."attributeCode"
  `;
  function compatible(kind: DimensionRow['kind']) {
    const matches = rows.filter((row) => row.kind === kind);
    return matches.length === roots.length &&
      new Set(matches.map(({ root }) => root)).size === roots.length &&
      new Set(matches.map(({ meaning }) => meaning)).size === 1
      ? matches
      : [];
  }
  const sizes = compatible('size');
  const lengths = compatible('length');
  return {
    sizeGroupId: sizes[0]?.meaning ?? null,
    sizeIds: new Set(sizes.flatMap(({ values }) => values)),
    lengthCode: lengths[0]?.meaning ?? null,
    lengthsMm: new Set(lengths.flatMap(({ values }) => values.map(Number))),
  };
}

export function applyCategoryDimensions(
  query: PublicCatalogFacetsQueryDto,
  dimensions: CategoryDimensions,
) {
  const values = [...dimensions.lengthsMm].sort((a, b) => a - b);
  const validBound = (bound: number | undefined) =>
    bound !== undefined && bound >= values[0] && bound <= values[values.length - 1]
      ? bound
      : undefined;
  return {
    sizeIds: (query.sizeIds ?? []).filter((id) => dimensions.sizeIds.has(id)),
    lengthsMm: (query.lengthsMm ?? []).filter((value) => dimensions.lengthsMm.has(value)),
    minLengthMm: validBound(query.minLengthMm),
    maxLengthMm: validBound(query.maxLengthMm),
  };
}
