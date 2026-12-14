import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { CatalogAttributeSource } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  giftCategoryEnabled,
  giftOptionSettings,
  giftPreferenceSettingKey,
  isGiftPreferenceAttribute,
} from '../site-settings/gift-finder-option-policy';
import type { GiftFinderConfigurationDto } from '../site-settings/dto/gift-finder-settings.dto';
import { completionVariantSelect, readAttributeCompletion } from './catalog-attribute-completion';
import {
  attributeAppliesToCategories,
  legacyAttributeOwners,
  normalizeCatalogAttributeConfig,
  normalizeLegacyAttributeValue,
  validateCatalogAttributeValue,
} from './catalog-attribute-values';
import { catalogHierarchyTransaction } from './catalog-hierarchy-transaction';
import { activePublicationBaseline, preventPublicationRegression } from './catalog-publication';
import {
  GiftAssignmentStatus,
  type GiftAttributeAssignmentDto,
  type GiftAttributeAssignmentResultDto,
} from './dto/gift-attribute-assignment.dto';
import type {
  CatalogAttributeConfigDto,
  CatalogAttributeDefinitionDto,
  CatalogAttributeValueDto,
  CatalogProductAttributeDto,
  CreateCatalogAttributeDto,
  ProductTypedAttributeInputDto,
  PublicTypedCatalogAttributeDto,
  SetCatalogProductAttributeDto,
  UpdateCatalogAttributeDto,
} from './dto/catalog-attribute.dto';

export type CatalogAttributeReader = Pick<
  PrismaService,
  'catalogAttributeDefinition' | 'catalogProductAttributeValue' | 'category' | 'product'
>;
type VersionRow = Prisma.CatalogAttributeVersionGetPayload<object>;
const latestDefinition = { versions: { orderBy: { version: 'desc' }, take: 1 } } as const;

export function validateNewGiftChoices(
  code: string,
  value: CatalogAttributeValueDto,
  previous: CatalogAttributeValueDto | null,
  context: {
    memberships: readonly string[];
    categories: ReadonlyMap<string, { id: string; parentId: string | null }>;
  },
  settings: ReturnType<typeof giftOptionSettings>,
) {
  const previousCodes = new Set(
    previous?.optionCodes ?? (previous?.optionCode ? [previous.optionCode] : []),
  );
  const values = value.optionCodes ?? (value.optionCode ? [value.optionCode] : []);
  for (const option of values) {
    if (previousCodes.has(option)) continue;
    const key = giftPreferenceSettingKey(code, option);
    const setting = key ? settings.get(key) : undefined;
    if (setting?.enabled === false) {
      throw new BadRequestException('گزینهٔ انتخاب‌شده در تنظیمات هدیه‌یاب غیرفعال است.');
    }
    if (setting?.categoryIds?.length) {
      const activeScope = setting.categoryIds.filter(
        (id) => context.categories.has(id) && giftCategoryEnabled(settings, id),
      );
      if (
        !attributeAppliesToCategories(
          { isActive: true, categoryIds: activeScope, excludedCategoryIds: [] },
          context.memberships,
          context.categories,
        )
      ) {
        throw new BadRequestException(
          'گزینهٔ انتخاب‌شدهٔ هدیه‌یاب برای دسته‌های این محصول در دسترس نیست.',
        );
      }
    }
  }
}

function projectVersion(row: VersionRow): CatalogAttributeDefinitionDto {
  return {
    code: row.attributeCode,
    version: row.version,
    label: row.label,
    kind: row.kind,
    unit: row.unit,
    source: row.source,
    isActive: row.isActive,
    isRequired: row.isRequired,
    showInProductForm: row.showInProductForm,
    showOnProductPage: row.showOnProductPage,
    legacyTextKeys: row.legacyTextKeys,
    sortOrder: row.sortOrder,
    categoryIds: row.categoryIds,
    excludedCategoryIds: row.excludedCategoryIds,
    options: row.options as unknown as CatalogAttributeDefinitionDto['options'],
    legacyMappings:
      row.legacyMappings as unknown as CatalogAttributeDefinitionDto['legacyMappings'],
  };
}

export async function readCurrentCatalogAttributeDefinitions(
  reader: Pick<CatalogAttributeReader, 'catalogAttributeDefinition'>,
) {
  const definitions = await reader.catalogAttributeDefinition.findMany({
    include: latestDefinition,
  });
  return definitions
    .flatMap((definition) =>
      definition.versions[0] ? [projectVersion(definition.versions[0])] : [],
    )
    .sort((left, right) => left.sortOrder - right.sortOrder || left.code.localeCompare(right.code));
}

function versionPayload(config: CatalogAttributeConfigDto) {
  const normalized = normalizeCatalogAttributeConfig(config);
  return {
    ...normalized,
    legacyMappings: normalized.legacyMappings.map(({ legacyValue, value }) => ({
      legacyValue,
      value: { ...value },
    })),
  };
}

export async function remapCatalogAttributeCategoryScopes(
  transaction: Prisma.TransactionClient,
  sourceId: string,
  targetId: string,
) {
  const source = sourceId.toLowerCase();
  const target = targetId.toLowerCase();
  for (const definition of await readCurrentCatalogAttributeDefinitions(transaction)) {
    const allowedAtSource = definition.categoryIds.includes(source);
    const excludedAtSource = definition.excludedCategoryIds.includes(source);
    if (!allowedAtSource && !excludedAtSource) continue;

    const categoryIds = definition.categoryIds.filter((id) => id !== source);
    const excludedCategoryIds = definition.excludedCategoryIds.filter((id) => id !== source);
    if (!categoryIds.includes(target) && !excludedCategoryIds.includes(target)) {
      (allowedAtSource ? categoryIds : excludedCategoryIds).push(target);
    }
    await appendDefinitionVersion(transaction, definition, {
      ...definition,
      categoryIds,
      excludedCategoryIds,
    });
  }
}

async function appendDefinitionVersion(
  transaction: Prisma.TransactionClient,
  current: CatalogAttributeDefinitionDto,
  config: CatalogAttributeConfigDto,
) {
  const version = current.version + 1;
  const claimed = await transaction.catalogAttributeDefinition.updateMany({
    where: { code: current.code, currentVersion: current.version },
    data: { currentVersion: version },
  });
  if (claimed.count !== 1) {
    throw new ConflictException('The attribute definition has changed. Reload it before saving.');
  }
  const row = await transaction.catalogAttributeVersion.create({
    data: {
      attributeCode: current.code,
      version,
      ...versionPayload(config),
      isRequired: config.isRequired ?? current.isRequired ?? false,
      showInProductForm: config.showInProductForm ?? current.showInProductForm ?? true,
      showOnProductPage: config.showOnProductPage ?? current.showOnProductPage ?? false,
      legacyTextKeys: config.legacyTextKeys
        ? config.legacyTextKeys.map(normalizeLegacyAttributeValue)
        : (current.legacyTextKeys ?? []),
    },
  });
  return projectVersion(row);
}

@Injectable()
export class CatalogAttributesService {
  constructor(private readonly prisma: PrismaService) {}

  listDefinitions() {
    return readCurrentCatalogAttributeDefinitions(this.prisma);
  }

  async createDefinition(dto: CreateCatalogAttributeDto): Promise<CatalogAttributeDefinitionDto> {
    try {
      return await catalogHierarchyTransaction(this.prisma, async (transaction) => {
        await this.validateCategories(transaction, dto);
        await transaction.catalogAttributeDefinition.create({ data: { code: dto.code } });
        const row = await transaction.catalogAttributeVersion.create({
          data: {
            attributeCode: dto.code,
            version: 1,
            ...versionPayload(dto),
            isRequired: dto.isRequired ?? false,
            showInProductForm: dto.showInProductForm ?? true,
            showOnProductPage: dto.showOnProductPage ?? false,
          },
        });
        return projectVersion(row);
      });
    } catch (error) {
      if (
        typeof error === 'object' &&
        error !== null &&
        'code' in error &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('An attribute with this code already exists.');
      }
      throw error;
    }
  }

  updateDefinition(code: string, dto: UpdateCatalogAttributeDto) {
    return catalogHierarchyTransaction(this.prisma, async (transaction) => {
      const current = await this.requireDefinition(transaction, code);
      if (current.version !== dto.expectedVersion) {
        throw new ConflictException(
          'The attribute definition has changed. Reload it before saving.',
        );
      }
      await this.validateCategories(transaction, dto);
      return appendDefinitionVersion(transaction, current, {
        ...dto,
        // Old clients omit these fields. A derived definition cannot own manual display settings.
        showOnProductPage:
          dto.showOnProductPage ??
          (dto.source === CatalogAttributeSource.MANUAL && current.showOnProductPage),
        legacyTextKeys:
          dto.legacyTextKeys ??
          (dto.source === CatalogAttributeSource.MANUAL ? current.legacyTextKeys : []),
      });
    });
  }

  async listProductValues(
    productId: string,
    includeOutOfScope = false,
  ): Promise<CatalogProductAttributeDto[]> {
    const [context, definitions, stored, variants] = await Promise.all([
      this.loadCategoryContext(this.prisma, productId),
      this.listDefinitions(),
      this.latestValues(productId),
      this.prisma.productVariant.findMany({
        where: { productId, isActive: true, deletedAt: null },
        select: completionVariantSelect,
      }),
    ]);
    return definitions.flatMap((definition) => {
      const saved = stored.get(definition.code);
      const applies = attributeAppliesToCategories(
        definition,
        context.memberships,
        context.categories,
      );
      if (!applies && !(includeOutOfScope && saved)) return [];
      const item = this.productProjection(definition, saved);
      return [
        {
          ...item,
          needsCompletion:
            applies &&
            definition.isRequired === true &&
            readAttributeCompletion(
              definition,
              { sizeMode: context.sizeMode, variants },
              item.value,
            ) === 'missing',
        },
      ];
    });
  }

  async listPublicValues(
    productId: string,
    textKeys: readonly string[] = [],
    reader: CatalogAttributeReader = this.prisma,
  ): Promise<PublicTypedCatalogAttributeDto[]> {
    const stored = await this.latestValues(productId, reader);
    if (![...stored.values()].some(({ value }) => value !== null)) return [];
    const [context, definitions] = await Promise.all([
      this.loadCategoryContext(reader, productId),
      readCurrentCatalogAttributeDefinitions(reader),
    ]);
    const applicable = definitions.filter(
      (definition) =>
        definition.source === CatalogAttributeSource.MANUAL &&
        attributeAppliesToCategories(definition, context.memberships, context.categories),
    );
    const owners = legacyAttributeOwners(applicable);
    const values = applicable.map((definition) =>
      this.productProjection(definition, stored.get(definition.code)),
    );
    return values.flatMap(({ definition, value, definitionVersion }) => {
      if (value === null || definitionVersion === null) return [];
      try {
        return [
          {
            code: definition.code,
            label: definition.label,
            kind: definition.kind,
            unit: definition.unit,
            options: definition.options,
            definitionVersion,
            value: validateCatalogAttributeValue(definition, value),
            ...(definition.showOnProductPage
              ? {
                  showOnProductPage: true,
                  replacesTextKeys: textKeys.filter(
                    (key) => owners.get(normalizeLegacyAttributeValue(key)) === definition.code,
                  ),
                }
              : {}),
          },
        ];
      } catch (error) {
        if (error instanceof BadRequestException) return [];
        throw error;
      }
    });
  }

  setProductValue(productId: string, code: string, dto: SetCatalogProductAttributeDto) {
    return catalogHierarchyTransaction(this.prisma, async (transaction) => {
      const baseline =
        dto.clear && !isGiftPreferenceAttribute(code)
          ? await activePublicationBaseline(transaction, productId)
          : null;
      const saved = await this.writeProductValue(transaction, productId, code, dto);
      await preventPublicationRegression(transaction, productId, baseline);
      return saved;
    });
  }

  async assignGiftOption(
    input: GiftAttributeAssignmentDto,
  ): Promise<GiftAttributeAssignmentResultDto[]> {
    if (!input.preview && input.products.some(({ expectedRevision }) => expectedRevision == null)) {
      throw new BadRequestException('Preview the attribute assignment before applying it.');
    }

    const results: GiftAttributeAssignmentResultDto[] = [];
    for (const product of input.products) {
      const { productId, expectedRevision } = product;
      try {
        results.push(
          await catalogHierarchyTransaction(this.prisma, async (tx) => {
            const definition = await this.requireDefinition(tx, input.code);
            if (definition.version !== input.definitionVersion) {
              return { productId, status: GiftAssignmentStatus.STALE };
            }
            const context = await this.loadCategoryContext(tx, productId);
            const existing = await tx.catalogProductAttributeValue.findFirst({
              where: { productId, attributeCode: input.code },
              orderBy: { revision: 'desc' },
            });
            const revision = existing?.revision ?? 0;
            const result = (status: GiftAssignmentStatus) => ({ productId, revision, status });
            const multiple = definition.kind === 'MULTI_SELECT';
            if (
              definition.source !== CatalogAttributeSource.MANUAL ||
              !(multiple || definition.kind === 'SELECT') ||
              !attributeAppliesToCategories(definition, context.memberships, context.categories) ||
              !definition.options.some(({ code }) => code === input.optionCode)
            )
              return result(GiftAssignmentStatus.NOT_APPLICABLE);

            const previous = existing?.value as CatalogAttributeValueDto | null | undefined;
            if (
              previous?.optionCode === input.optionCode ||
              previous?.optionCodes?.includes(input.optionCode)
            ) {
              return result(GiftAssignmentStatus.UNCHANGED);
            }
            if (previous && (!multiple || !Array.isArray(previous.optionCodes))) {
              return result(GiftAssignmentStatus.EXISTING_VALUE);
            }
            if (!input.preview && revision !== expectedRevision)
              return result(GiftAssignmentStatus.STALE);

            const value = multiple
              ? { optionCodes: [...(previous?.optionCodes ?? []), input.optionCode] }
              : { optionCode: input.optionCode };
            validateCatalogAttributeValue(definition, value);
            if (input.preview) return result(GiftAssignmentStatus.READY);

            const saved = await this.writeProductValue(tx, productId, input.code, {
              expectedRevision: revision,
              definitionVersion: definition.version,
              value,
            });
            return { productId, revision: saved.revision, status: GiftAssignmentStatus.SAVED };
          }),
        );
      } catch (error) {
        if (error instanceof NotFoundException) {
          results.push({ productId, status: GiftAssignmentStatus.NOT_FOUND });
        } else if (error instanceof ConflictException) {
          results.push({ productId, status: GiftAssignmentStatus.STALE });
        } else if (error instanceof BadRequestException) {
          results.push({ productId, status: GiftAssignmentStatus.NOT_APPLICABLE });
        } else {
          throw error;
        }
      }
    }
    return results;
  }

  async writeProductValue(
    transaction: Prisma.TransactionClient,
    productId: string,
    code: string,
    dto: SetCatalogProductAttributeDto,
  ) {
    const [definition, context, existing] = await Promise.all([
      this.requireDefinition(transaction, code),
      this.loadCategoryContext(transaction, productId),
      transaction.catalogProductAttributeValue.findFirst({
        where: { productId, attributeCode: code },
        orderBy: { revision: 'desc' },
      }),
    ]);
    return this.appendProductValue(transaction, productId, definition, context, existing, dto);
  }

  async writeFormValues(
    transaction: Prisma.TransactionClient,
    productId: string,
    inputs: readonly ProductTypedAttributeInputDto[],
    newTextKeys: readonly string[],
  ): Promise<void> {
    if (inputs.length === 0 && newTextKeys.length === 0) return;
    if (new Set(inputs.map(({ code }) => code)).size !== inputs.length) {
      throw new BadRequestException('Attribute codes must be unique within the form.');
    }
    const [context, definitions, stored] = await Promise.all([
      this.loadCategoryContext(transaction, productId),
      readCurrentCatalogAttributeDefinitions(transaction),
      this.latestValues(productId, transaction),
    ]);
    const byCode = new Map(definitions.map((definition) => [definition.code, definition]));
    const owners = legacyAttributeOwners(
      definitions.filter((definition) =>
        attributeAppliesToCategories(definition, context.memberships, context.categories),
      ),
    );
    const duplicate = newTextKeys.find((key) => owners.get(normalizeLegacyAttributeValue(key)));
    if (duplicate) {
      throw new BadRequestException(`«${duplicate}» را در فیلد ساختاریافته ثبت کنید.`);
    }
    const giftSettings = inputs.some(({ code, clear }) => !clear && isGiftPreferenceAttribute(code))
      ? await transaction.siteSettings.findUnique({
          where: { id: 'site' },
          select: { giftFinderConfiguration: true },
        })
      : null;
    const settings = giftOptionSettings(
      (giftSettings?.giftFinderConfiguration as unknown as GiftFinderConfigurationDto | null)
        ?.options ?? [],
    );
    for (const input of inputs) {
      const definition = byCode.get(input.code);
      if (!definition) throw new NotFoundException('Catalog attribute definition was not found.');
      await this.appendProductValue(
        transaction,
        productId,
        definition,
        context,
        stored.get(input.code),
        input,
        isGiftPreferenceAttribute(input.code) ? settings : undefined,
      );
    }
  }

  async assertFormScopeChange(
    transaction: Prisma.TransactionClient,
    productId: string,
    nextMemberships: readonly string[],
    acknowledgements: readonly string[],
  ): Promise<void> {
    const context = await this.loadCategoryContext(transaction, productId);
    const memberships = nextMemberships.map((id) => id.toLowerCase());
    const next = new Set(memberships);
    if (next.size === context.memberships.length && context.memberships.every((id) => next.has(id)))
      return;

    const [definitions, stored] = await Promise.all([
      readCurrentCatalogAttributeDefinitions(transaction),
      this.latestValues(productId, transaction),
    ]);
    const acknowledged = new Set(acknowledgements);
    const unconfirmed = definitions.some(
      (definition) =>
        stored.get(definition.code)?.value != null &&
        attributeAppliesToCategories(definition, context.memberships, context.categories) &&
        !attributeAppliesToCategories(definition, memberships, context.categories) &&
        !acknowledged.has(definition.code),
    );
    if (unconfirmed) {
      throw new ConflictException(
        'دامنهٔ ویژگی‌های ثبت‌شده تغییر کرده است. تغییر دسته را دوباره بررسی کنید.',
      );
    }
  }

  private async appendProductValue(
    transaction: Prisma.TransactionClient,
    productId: string,
    definition: CatalogAttributeDefinitionDto,
    context: Awaited<ReturnType<CatalogAttributesService['loadCategoryContext']>>,
    existing: Prisma.CatalogProductAttributeValueGetPayload<object> | null | undefined,
    dto: SetCatalogProductAttributeDto,
    giftSettings?: ReturnType<typeof giftOptionSettings>,
  ) {
    if (
      definition.version !== dto.definitionVersion ||
      (existing?.revision ?? 0) !== dto.expectedRevision
    ) {
      throw new ConflictException(
        'The attribute definition or value has changed. Reload before saving.',
      );
    }
    const clear = dto.clear === true;
    const legacyValue = dto.legacyValue?.trim() || null;
    const requested = [clear, Boolean(legacyValue), Boolean(dto.value)].filter(Boolean);
    if (requested.length !== 1 || (dto.legacyValue != null && !legacyValue)) {
      throw new BadRequestException(
        'Provide one typed value, one mapped legacy value, or clear the value.',
      );
    }
    if (
      !clear &&
      (definition.source !== CatalogAttributeSource.MANUAL ||
        !attributeAppliesToCategories(definition, context.memberships, context.categories))
    ) {
      throw new BadRequestException('This product cannot set a manual value for this attribute.');
    }
    const mapped = legacyValue
      ? definition.legacyMappings.find(
          (entry) =>
            normalizeLegacyAttributeValue(entry.legacyValue) ===
            normalizeLegacyAttributeValue(legacyValue),
        )?.value
      : dto.value;
    if (!clear && !mapped)
      throw new BadRequestException('This legacy value has no approved mapping.');
    const validated = clear || !mapped ? null : validateCatalogAttributeValue(definition, mapped);
    if (validated && giftSettings) {
      validateNewGiftChoices(
        definition.code,
        validated,
        (existing?.value as CatalogAttributeValueDto | null | undefined) ?? null,
        context,
        giftSettings,
      );
    }
    const saved = await transaction.catalogProductAttributeValue
      .create({
        data: {
          productId,
          attributeCode: definition.code,
          revision: (existing?.revision ?? 0) + 1,
          definitionVersion: definition.version,
          value: validated ? { ...validated } : Prisma.DbNull,
          legacyValue,
        },
      })
      .catch((error: unknown) => {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          throw new ConflictException('The attribute value has changed. Reload before saving.');
        }
        throw error;
      });
    return this.productProjection(definition, saved);
  }

  private async requireDefinition(
    reader: Pick<CatalogAttributeReader, 'catalogAttributeDefinition'>,
    code: string,
  ) {
    const definition = await reader.catalogAttributeDefinition.findUnique({
      where: { code },
      include: latestDefinition,
    });
    if (!definition?.versions[0])
      throw new NotFoundException('Catalog attribute definition was not found.');
    return projectVersion(definition.versions[0]);
  }

  private async validateCategories(
    reader: Pick<CatalogAttributeReader, 'category'>,
    config: Pick<CatalogAttributeConfigDto, 'categoryIds' | 'excludedCategoryIds'>,
  ) {
    const ids = [
      ...new Set(
        [...config.categoryIds, ...config.excludedCategoryIds].map((id) => id.toLowerCase()),
      ),
    ];
    if (ids.length === 0) return;
    const count = await reader.category.count({ where: { id: { in: ids }, deletedAt: null } });
    if (count !== ids.length)
      throw new BadRequestException('One or more attribute categories were not found.');
  }

  private async loadCategoryContext(
    reader: Pick<CatalogAttributeReader, 'category' | 'product'>,
    productId: string,
  ) {
    const [product, categories] = await Promise.all([
      reader.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { sizeMode: true, categories: { select: { categoryId: true } } },
      }),
      reader.category.findMany({
        where: { isActive: true, deletedAt: null },
        select: { id: true, parentId: true },
      }),
    ]);
    if (!product) throw new NotFoundException('Product was not found.');
    return {
      sizeMode: product.sizeMode,
      memberships: product.categories.map(({ categoryId }) => categoryId),
      categories: new Map(categories.map((category) => [category.id, category] as const)),
    };
  }

  private async latestValues(productId: string, reader: CatalogAttributeReader = this.prisma) {
    const rows = await reader.catalogProductAttributeValue.findMany({
      where: { productId },
      orderBy: [{ attributeCode: 'asc' }, { revision: 'desc' }],
      distinct: ['attributeCode'],
    });
    return new Map(rows.map((row) => [row.attributeCode, row] as const));
  }

  private productProjection(
    definition: CatalogAttributeDefinitionDto,
    stored?: Prisma.CatalogProductAttributeValueGetPayload<object>,
  ): CatalogProductAttributeDto {
    return {
      definition,
      value: (stored?.value as unknown as CatalogAttributeValueDto | null | undefined) ?? null,
      definitionVersion: stored?.definitionVersion ?? null,
      revision: stored?.revision ?? 0,
      legacyValue: stored?.legacyValue ?? null,
    };
  }
}
