import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type { GiftFinderConfigurationDto } from '../site-settings/dto/gift-finder-settings.dto';
import {
  giftOptionSettings,
  isGiftPreferenceAttribute,
} from '../site-settings/gift-finder-option-policy';
import {
  readCurrentCatalogAttributeDefinitions,
  validateNewGiftChoices,
} from './catalog-attributes.service';
import {
  attributeAppliesToCategories,
  validateCatalogAttributeValue,
} from './catalog-attribute-values';
import { catalogHierarchyTransaction } from './catalog-hierarchy-transaction';
import type {
  ProductFormTemplateAttributeDto,
  ProductFormTemplateDto,
  ProductFormTemplatesQueryDto,
  SaveProductFormTemplateDto,
} from './dto/product-form-template.dto';

const templateFields = {
  id: true,
  title: true,
  categoryId: true,
  sizeGroupId: true,
  defaultPlatingType: true,
  isActive: true,
  isDefault: true,
  revision: true,
  attributes: true,
} as const satisfies Prisma.ProductFormTemplateSelect;

function projectTemplate(
  row: Prisma.ProductFormTemplateGetPayload<{ select: typeof templateFields }>,
) {
  return {
    ...row,
    attributes: row.attributes as unknown as ProductFormTemplateAttributeDto[],
  } satisfies ProductFormTemplateDto;
}

@Injectable()
export class ProductFormTemplatesService {
  constructor(private readonly prisma: PrismaService) {}

  async list({ page = 1, limit = 50 }: ProductFormTemplatesQueryDto) {
    const [rows, total] = await this.prisma.$transaction(
      [
        this.prisma.productFormTemplate.findMany({
          orderBy: [{ title: 'asc' }, { id: 'asc' }],
          skip: (page - 1) * limit,
          take: limit,
          select: templateFields,
        }),
        this.prisma.productFormTemplate.count(),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { items: rows.map(projectTemplate), page, limit, total };
  }

  async save(dto: SaveProductFormTemplateDto, target?: { id: string; expectedRevision: number }) {
    if (dto.isDefault && !dto.isActive) {
      throw new BadRequestException('قالب پیش‌فرض باید فعال باشد.');
    }
    const categoryId = dto.categoryId?.toLowerCase() ?? null;
    const sizeGroupId = dto.sizeGroupId?.toLowerCase() ?? null;
    const defaultPlatingType = dto.defaultPlatingType ?? null;
    try {
      return await catalogHierarchyTransaction(this.prisma, async (transaction) => {
        const current =
          target &&
          (await transaction.productFormTemplate.findUnique({
            where: { id: target.id },
            select: templateFields,
          }));
        if (target && !current) throw new NotFoundException('قالب محصول پیدا نشد.');
        if (current && current.revision !== target?.expectedRevision) {
          throw new ConflictException('نسخهٔ قالب تغییر کرده است. قالب‌ها را دوباره بارگیری کنید.');
        }
        // Deactivation remains possible when a registry definition or lookup was retired.
        const unchanged =
          current &&
          !dto.isActive &&
          current.categoryId === categoryId &&
          current.sizeGroupId === sizeGroupId &&
          current.defaultPlatingType === defaultPlatingType &&
          isDeepStrictEqual(
            current.attributes,
            JSON.parse(
              JSON.stringify(
                dto.attributes.map(({ code, definitionVersion, defaultValue }) => ({
                  code,
                  definitionVersion,
                  ...(defaultValue ? { defaultValue } : {}),
                })),
              ),
            ),
          );
        const attributes = unchanged
          ? (current.attributes as Prisma.InputJsonArray)
          : await this.validateContents(transaction, dto, categoryId, sizeGroupId);
        if (dto.isDefault) {
          await transaction.productFormTemplate.updateMany({
            where: { categoryId, isDefault: true, ...(target ? { id: { not: target.id } } : {}) },
            data: { isDefault: false, revision: { increment: 1 } },
          });
        }
        const data = {
          title: dto.title,
          categoryId,
          sizeGroupId,
          defaultPlatingType,
          isDefault: dto.isDefault,
          isActive: dto.isActive,
          attributes,
        };
        if (!target) {
          return projectTemplate(
            await transaction.productFormTemplate.create({
              data,
              select: templateFields,
            }),
          );
        }
        const row = await transaction.productFormTemplate.update({
          where: { id: target.id, revision: target.expectedRevision },
          data: { ...data, revision: { increment: 1 } },
          select: templateFields,
        });
        return projectTemplate(row);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error &&
        'code' in error &&
        ['P2002', 'P2025', 'P2034'].includes(String(error.code))
      ) {
        throw new ConflictException('قالب یا پیش‌فرض هم‌زمان تغییر کرد. صفحه را تازه کنید.');
      }
      throw error;
    }
  }

  private async validateContents(
    transaction: Prisma.TransactionClient,
    dto: SaveProductFormTemplateDto,
    categoryId: string | null,
    sizeGroupId: string | null,
  ): Promise<Prisma.InputJsonArray> {
    const memberships = categoryId ? [categoryId] : [];
    const [categories, definitions, sizeGroup, giftFinder] = await Promise.all([
      categoryId
        ? transaction.category.findMany({
            where: { isActive: true, deletedAt: null },
            select: { id: true, parentId: true },
          })
        : [],
      dto.attributes.length ? readCurrentCatalogAttributeDefinitions(transaction) : [],
      sizeGroupId
        ? transaction.sizeGroup.findFirst({
            where: { id: sizeGroupId, isActive: true, deletedAt: null },
            select: { id: true },
          })
        : null,
      dto.attributes.some(
        ({ code, defaultValue }) => defaultValue && isGiftPreferenceAttribute(code),
      )
        ? transaction.siteSettings.findUnique({
            where: { id: 'site' },
            select: { giftFinderConfiguration: true },
          })
        : null,
    ]);
    const categoryMap = new Map(categories.map((category) => [category.id, category]));
    if (categoryId && !categoryMap.has(categoryId)) {
      throw new BadRequestException('دستهٔ قالب باید فعال باشد.');
    }
    if (sizeGroupId && !sizeGroup) throw new BadRequestException('گروه سایز قالب باید فعال باشد.');
    const settings = giftOptionSettings(
      (giftFinder?.giftFinderConfiguration as unknown as GiftFinderConfigurationDto | null)
        ?.options ?? [],
    );
    const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
    return dto.attributes.map(({ code, definitionVersion, defaultValue }) => {
      const definition = byCode.get(code);
      if (!definition || !attributeAppliesToCategories(definition, memberships, categoryMap)) {
        throw new BadRequestException(
          `ویژگی «${definition?.label ?? code}» برای دستهٔ قالب در دسترس نیست.`,
        );
      }
      if (definition.version !== definitionVersion) {
        throw new ConflictException(
          `تعریف «${definition.label}» تغییر کرده است. فهرست را تازه کنید.`,
        );
      }
      if (defaultValue == null) return { code, definitionVersion };
      if (
        definition.source !== 'MANUAL' ||
        ['GRAM', 'PER_MILLE'].includes(definition.unit) ||
        ['origin', 'origin-country', 'country-of-origin'].includes(code)
      ) {
        throw new BadRequestException(
          `برای «${definition.label}» فقط جایگاه فیلد در قالب مجاز است.`,
        );
      }
      const value = validateCatalogAttributeValue(definition, defaultValue);
      if (isGiftPreferenceAttribute(code)) {
        validateNewGiftChoices(
          code,
          value,
          null,
          { memberships, categories: categoryMap },
          settings,
        );
      }
      return { code, definitionVersion, defaultValue: { ...value } };
    });
  }
}
