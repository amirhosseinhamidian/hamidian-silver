import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { readCurrentCatalogAttributeDefinitions } from './catalog-attributes.service';
import { attributeAppliesToCategories } from './catalog-attribute-values';
import type { ProductComplementRuleInputDto } from './dto/product-complements.dto';

@Injectable()
export class ProductComplementRulesService {
  constructor(private readonly prisma: PrismaService) {}

  list() {
    return this.prisma.productComplementRule.findMany({
      orderBy: [{ priority: 'asc' }, { id: 'asc' }],
    });
  }

  async save(id: string, input: ProductComplementRuleInputDto) {
    const sourceCategoryId = input.sourceCategoryId.toLowerCase();
    const targetCategoryId = input.targetCategoryId.toLowerCase();
    const sourceOpeningAttributeCode = input.sourceOpeningAttributeCode ?? null;
    const targetWidthAttributeCode = input.targetWidthAttributeCode ?? null;
    if (
      Boolean(sourceOpeningAttributeCode) !== Boolean(targetWidthAttributeCode) ||
      (input.requireKnownFit && !sourceOpeningAttributeCode)
    ) {
      throw new BadRequestException('برای بررسی اندازه، ویژگی دهانه و پهنای مکمل را انتخاب کنید.');
    }
    const sourceAbsentAttributeCode = input.sourceAbsentAttributeCode ?? null;
    return this.prisma.$transaction(async (transaction) => {
      const categories = new Map(
        (
          await transaction.category.findMany({
            where: { deletedAt: null, ...(input.isActive ? { isActive: true } : {}) },
            select: { id: true, parentId: true },
          })
        ).map((category) => [category.id, category]),
      );
      if (!categories.has(sourceCategoryId) || !categories.has(targetCategoryId)) {
        throw new NotFoundException('دستهٔ مبدأ یا مقصد قاعده در دسترس نیست.');
      }
      if (input.isActive && (sourceAbsentAttributeCode || sourceOpeningAttributeCode)) {
        const definitions = await readCurrentCatalogAttributeDefinitions(transaction);
        const checks = [
          {
            code: sourceAbsentAttributeCode,
            categoryId: sourceCategoryId,
            kind: 'BOOLEAN',
            unit: 'NONE',
          },
          {
            code: sourceOpeningAttributeCode,
            categoryId: sourceCategoryId,
            kind: 'NUMBER',
            unit: 'MILLIMETER',
          },
          {
            code: targetWidthAttributeCode,
            categoryId: targetCategoryId,
            kind: 'NUMBER',
            unit: 'MILLIMETER',
          },
        ];
        for (const { code, categoryId, kind, unit } of checks) {
          if (!code) continue;
          const definition = definitions.find((item) => item.code === code);
          if (
            !definition ||
            definition.source !== 'MANUAL' ||
            definition.kind !== kind ||
            definition.unit !== unit ||
            !attributeAppliesToCategories(definition, [categoryId], categories)
          ) {
            throw new BadRequestException(
              'نوع، واحد یا دامنهٔ یکی از ویژگی‌های سازگاری معتبر نیست.',
            );
          }
        }
      }
      const fields = {
        sourceCategoryId,
        targetCategoryId,
        priority: input.priority,
        isActive: input.isActive,
        requireKnownFit: input.requireKnownFit,
        sourceAbsentAttributeCode,
        sourceOpeningAttributeCode,
        targetWidthAttributeCode,
      };
      return transaction.productComplementRule.upsert({
        where: { id },
        create: { id, ...fields },
        update: fields,
      });
    });
  }
}
