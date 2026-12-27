import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import {
  attributeAppliesToCategories,
  validateCatalogAttributeValue,
} from './catalog-attribute-values';
import type { CatalogAttributeValueDto } from './dto/catalog-attribute.dto';

const silverFinenessCode = 'silver-fineness';

export function validSilverFineness(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 1000;
}

export async function readCatalogSilverFineness(
  tx: Pick<Prisma.TransactionClient, 'catalogAttributeDefinition' | 'category' | 'product'>,
  productIds: readonly string[],
): Promise<ReadonlyMap<string, number>> {
  const values = new Map<string, number>();
  if (productIds.length === 0) return values;
  const definition = await tx.catalogAttributeDefinition.findUnique({
    where: { code: silverFinenessCode },
    select: {
      versions: {
        orderBy: { version: 'desc' },
        take: 1,
        select: {
          kind: true,
          unit: true,
          isActive: true,
          categoryIds: true,
          excludedCategoryIds: true,
        },
      },
    },
  });
  const scope = definition?.versions[0];
  if (!scope?.isActive || scope.kind !== 'NUMBER' || scope.unit !== 'PER_MILLE') return values;

  const [products, categories] = await Promise.all([
    tx.product.findMany({
      where: { id: { in: [...new Set(productIds)] }, deletedAt: null },
      select: {
        id: true,
        kind: true,
        categories: { select: { categoryId: true } },
        typedAttributeValues: {
          where: { attributeCode: silverFinenessCode },
          orderBy: { revision: 'desc' },
          take: 1,
          select: { value: true, definition: { select: { kind: true, unit: true } } },
        },
      },
    }),
    tx.category.findMany({
      where: { isActive: true, deletedAt: null },
      select: { id: true, parentId: true },
    }),
  ]);

  const categoryTree = new Map(categories.map((category) => [category.id, category]));
  for (const product of products) {
    const current = product.typedAttributeValues[0];
    if (
      product.kind === 'WATCH' ||
      !current?.value ||
      current.definition.kind !== 'NUMBER' ||
      current.definition.unit !== 'PER_MILLE' ||
      !attributeAppliesToCategories(
        scope,
        product.categories.map(({ categoryId }) => categoryId),
        categoryTree,
      )
    )
      continue;
    try {
      const { number } = validateCatalogAttributeValue(
        { kind: 'NUMBER', unit: 'PER_MILLE', options: [] },
        current.value as CatalogAttributeValueDto,
      );
      if (validSilverFineness(number)) values.set(product.id, number);
    } catch (error) {
      if (!(error instanceof BadRequestException)) throw error;
    }
  }
  return values;
}
