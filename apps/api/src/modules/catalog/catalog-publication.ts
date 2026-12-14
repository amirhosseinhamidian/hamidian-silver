import { ConflictException, NotFoundException } from '@nestjs/common';
import { DetailedBadRequest } from '../../common/errors/detailed-bad-request';
import { TOMAN_INT_MAX } from '../../common/toman';
import type { Prisma } from '../../generated/prisma/client';
import {
  CatalogAttributeSource,
  ProductKind,
  ProductStatus,
  SizeMode,
  VariantInventoryMode,
} from '../../generated/prisma/enums';
import { giftPreferenceSettingKey } from '../site-settings/gift-finder-option-policy';
import { isSaatYekSource } from '../supplier-imports/supplier-source-policy';
import {
  completionVariantSelect,
  readAttributeCompletion,
  type CompletionItem,
} from './catalog-attribute-completion';
import {
  attributeAppliesToCategories,
  normalizeLegacyAttributeValue,
} from './catalog-attribute-values';
import { readCurrentCatalogAttributeDefinitions } from './catalog-attributes.service';
import { loadQualityCategories, loadQualityValues } from './catalog-quality';
import type {
  CatalogAttributeDefinitionDto,
  CatalogAttributeValueDto,
} from './dto/catalog-attribute.dto';
import type {
  PreviewProductPublicationDto,
  ProductPublicationQualityDto,
  PublicationIssueDto,
} from './dto/product-publication.dto';
import {
  assertProductSlugDoesNotUseAnotherRedirect,
  PRODUCT_SLUG_PATTERN,
} from './product-identity';

type Reader = Pick<
  Prisma.TransactionClient,
  | '$queryRaw'
  | 'product'
  | 'category'
  | 'catalogAttributeDefinition'
  | 'seoRedirect'
  | 'warehouse'
  | 'size'
  | 'productVariant'
  | 'supplierProductImportDraft'
>;

type Variant = CompletionItem['variants'][number] & {
  id: string;
  sku: string;
  stock: boolean;
  recipe: boolean;
  sizeId?: string;
  sizeGroupId?: string;
  inventoryMode: VariantInventoryMode;
  salePriceToman: number | null;
  compareAtPriceToman: number | null;
};

type Input = {
  kind: ProductKind | null | undefined;
  eligible: boolean;
  name: string;
  slugAvailable: boolean;
  categoryResolved: boolean;
  salePriceToman: number | null;
  compareAtPriceToman: number | null;
  primaryImages: number;
  sizeMode: SizeMode;
  variants: Variant[];
  definitions: CatalogAttributeDefinitionDto[];
  values: ReadonlyMap<string, CatalogAttributeValueDto | null>;
  rejectedSkus?: ReadonlySet<string>;
  automaticSkus?: boolean;
};

const retiredCategories = new Set(['watch', 'men-watch', 'women-watch', 'couple-watch']);
const normalizeSku = (sku: string) => sku.trim().toLocaleLowerCase('en-US');
const validPrice = (value: number | null): value is number =>
  value !== null && Number.isSafeInteger(value) && value >= 0 && value <= TOMAN_INT_MAX;

const pricePairValid = (sale: number | null, compare: number | null) =>
  validPrice(sale) && (compare === null || (validPrice(compare) && compare > sale));

export function evaluatePublication(input: Input): ProductPublicationQualityDto {
  const blockers: PublicationIssueDto[] = [];
  const warnings: PublicationIssueDto[] = [];
  let total = 0;
  function requirement(
    valid: boolean,
    target: string,
    message: string,
    variantId?: string,
    attributeCode?: string,
  ) {
    total++;
    if (!valid)
      blockers.push({
        code: [target, attributeCode, variantId].filter(Boolean).join(':'),
        target,
        message,
        ...(variantId ? { variantId } : {}),
        ...(attributeCode ? { attributeCode } : {}),
      });
  }

  requirement(
    Boolean(input.kind && input.kind !== ProductKind.WATCH && input.eligible),
    'kind',
    'نوع و منبع کالا باید برای انتشار در فروشگاه مجاز باشند.',
  );
  requirement(Boolean(input.name.trim()), 'name', 'نام محصول را وارد کنید.');
  requirement(input.slugAvailable, 'slug', 'اسلاگ انگلیسی معتبر و یکتا وارد کنید.');
  requirement(
    input.categoryResolved,
    'category',
    'یک دستهٔ فعال با دستهٔ اصلی قابل تشخیص انتخاب کنید.',
  );
  requirement(
    pricePairValid(input.salePriceToman, input.compareAtPriceToman),
    'price',
    'قیمت پیش‌فرض معتبر لازم است. قیمت قبل از تخفیف باید بیشتر از قیمت فروش باشد.',
  );
  requirement(
    input.primaryImages === 1,
    'media',
    'گالری باید دقیقاً یک تصویر اصلی معتبر داشته باشد.',
  );
  requirement(input.variants.length > 0, 'variants', 'حداقل یک تنوع فعال لازم است.');

  const skuCounts = new Map<string, number>();
  for (const { sku } of input.variants) {
    const key = normalizeSku(sku);
    if (key) skuCounts.set(key, (skuCounts.get(key) ?? 0) + 1);
  }
  const sized = input.sizeMode === SizeMode.SIZED;
  const groups = new Set(
    input.variants.flatMap(({ sizeGroupId }) => (sizeGroupId ? [sizeGroupId] : [])),
  );
  const sizeCounts = new Map<string, number>();
  for (const { sizeId } of input.variants) {
    if (sizeId) sizeCounts.set(sizeId, (sizeCounts.get(sizeId) ?? 0) + 1);
  }
  for (const variant of input.variants) {
    const { id, sku, inventoryMode } = variant;
    const key = normalizeSku(sku);
    const validSku = key
      ? sku.length <= 100 && skuCounts.get(key) === 1 && !input.rejectedSkus?.has(sku.trim())
      : input.automaticSkus === true;
    requirement(validSku, 'sku', 'SKU این تنوع باید یکتا و معتبر باشد.', id);
    requirement(
      pricePairValid(
        variant.salePriceToman ?? input.salePriceToman,
        variant.compareAtPriceToman ?? input.compareAtPriceToman,
      ),
      'variant-price',
      'قیمت مؤثر این تنوع را بررسی کنید.',
      id,
    );
    if (sized) {
      requirement(
        Boolean(
          variant.size?.isActive &&
          !variant.size.deletedAt &&
          variant.size.group.isActive &&
          !variant.size.group.deletedAt &&
          groups.size === 1 &&
          variant.sizeId &&
          sizeCounts.get(variant.sizeId) === 1,
        ),
        'size',
        'برای این تنوع سایز فعال از گروه مشترک محصول انتخاب کنید.',
        id,
      );
    }
    if (inventoryMode === VariantInventoryMode.OWN) {
      requirement(
        variant.stock,
        'stock',
        'تعداد موجودی اولیهٔ این تنوع را در یک انبار فعال ثبت کنید. صفر مجاز است.',
        id,
      );
    } else {
      requirement(
        variant.recipe,
        'recipe',
        'اجزای مستقل و فعال بسته و تعداد هر جزء را مشخص کنید.',
        id,
      );
    }
  }

  const gift = new Map<string, { complete: boolean; code: string; label: string }>();
  for (const definition of input.definitions) {
    const { code, label } = definition;
    const giftGroup = giftPreferenceSettingKey(code, '')?.split(':')[0];
    if (!giftGroup && !definition.isRequired) continue;
    if (giftGroup) {
      const completion = readAttributeCompletion(definition, input, input.values.get(code));
      if (completion === 'not-applicable') continue;
      const previous = gift.get(giftGroup);
      if (!previous?.complete)
        gift.set(giftGroup, { code, label, complete: completion === 'complete' });
    } else if (definition.source === CatalogAttributeSource.MANUAL) {
      requirement(
        readAttributeCompletion(definition, input, input.values.get(code)) === 'complete',
        'attribute',
        `ویژگی ضروری «${label}» را تکمیل کنید.`,
        undefined,
        code,
      );
    } else {
      for (const variant of input.variants) {
        const completion = readAttributeCompletion(definition, {
          sizeMode: input.sizeMode,
          variants: [variant],
        });
        if (completion !== 'not-applicable') {
          const target =
            definition.source === CatalogAttributeSource.VARIANT_LENGTH
              ? 'length'
              : definition.source === CatalogAttributeSource.VARIANT_WEIGHT
                ? 'weight'
                : 'size';
          requirement(
            completion === 'complete',
            target,
            `ویژگی ضروری «${label}» را برای این تنوع تکمیل کنید.`,
            variant.id,
            code,
          );
        }
      }
    }
  }
  for (const { complete, code, label } of gift.values()) {
    if (!complete)
      warnings.push({
        code: `gift:${code}`,
        attributeCode: code,
        target: 'gift',
        message: `«${label}» برای پیشنهادهای هدیه‌یاب کامل نیست.`,
      });
  }
  const completed = total - blockers.length;
  return { completed, total, percent: Math.floor((completed * 100) / total), blockers, warnings };
}

async function slugAvailable(reader: Reader, slug: string, productId?: string) {
  if (!PRODUCT_SLUG_PATTERN.test(slug) || slug.length > 220) return false;
  try {
    await assertProductSlugDoesNotUseAnotherRedirect(reader, slug, productId);
    return true;
  } catch (error) {
    if (error instanceof ConflictException) return false;
    throw error;
  }
}

async function registry(reader: Reader, ids: readonly string[]) {
  const [categories, definitions] = await Promise.all([
    loadQualityCategories(reader),
    readCurrentCatalogAttributeDefinitions(reader),
  ]);
  const members = ids.filter((id) => categories.has(id));
  return {
    members,
    definitions: definitions.filter((item) =>
      attributeAppliesToCategories(item, members, categories),
    ),
    categoryAllowed: ids.every((id) => !retiredCategories.has(categories.get(id)?.slug ?? '')),
  };
}

const sizeSelect = { ...completionVariantSelect.size.select, groupId: true, id: true } as const;

export async function previewProductPublication(
  reader: Reader,
  input: PreviewProductPublicationDto,
  canWriteInventory: boolean,
) {
  const ids = input.categoryIds.map((id) => id.toLowerCase());
  const skuList = input.variants.map(({ sku }) => sku.trim()).filter(Boolean);
  const sizeIds = input.variants.flatMap(({ sizeId }) => (sizeId ? [sizeId] : []));
  const warehouseIds = input.variants.flatMap(({ stockWarehouseId }) =>
    stockWarehouseId ? [stockWarehouseId] : [],
  );
  const [context, slug, sizes, warehouses, conflicts, supplier] = await Promise.all([
    registry(reader, ids),
    slugAvailable(reader, input.slug.trim()),
    sizeIds.length
      ? reader.size.findMany({ where: { id: { in: sizeIds } }, select: sizeSelect })
      : [],
    canWriteInventory
      ? reader.warehouse.findMany({
          where: {
            deletedAt: null,
            isActive: true,
            OR: [{ isDefault: true }, { id: { in: warehouseIds } }],
          },
          select: { id: true, isDefault: true },
        })
      : [],
    skuList.length
      ? reader.productVariant.findMany({ where: { sku: { in: skuList } }, select: { sku: true } })
      : [],
    input.supplierImportDraftId
      ? reader.supplierProductImportDraft.findUnique({
          where: { id: input.supplierImportDraftId },
          select: { supplierSource: { select: { hostname: true, adapterKey: true } } },
        })
      : null,
  ]);
  const active = input.variants.filter(({ active }) => active);
  const variants = active.map((item): Variant => {
    const size = sizes.find(({ id }) => id === item.sizeId?.toLowerCase()) ?? null;
    return {
      id: item.id,
      sku: item.sku,
      inventoryMode: item.inventoryMode,
      size,
      sizeId: size?.id,
      sizeGroupId: size?.groupId,
      lengthMm: item.lengthMm ?? null,
      weightGrams: item.weightGrams ?? null,
      salePriceToman: item.salePriceToman ?? null,
      compareAtPriceToman: item.compareAtPriceToman ?? null,
      stock:
        item.stockQuantity != null &&
        warehouses.some((warehouse) =>
          item.stockWarehouseId
            ? warehouse.id === item.stockWarehouseId.toLowerCase()
            : warehouse.isDefault,
        ),
      recipe:
        input.purchaseMode === 'COMPOSITE' &&
        item.components.length > 0 &&
        new Set(item.components.map(({ variantId }) => variantId)).size ===
          item.components.length &&
        item.components.every(
          ({ variantId }) =>
            variantId !== item.id &&
            active.some(
              (candidate) =>
                candidate.id === variantId && candidate.inventoryMode === VariantInventoryMode.OWN,
            ),
        ),
    };
  });

  const definitions = new Map(context.definitions.map((item) => [item.code, item]));
  const values = new Map(
    input.typedAttributes.flatMap((item) => {
      const definition = definitions.get(item.code);
      if (!definition || item.clear || item.definitionVersion !== definition.version) return [];
      const alias = item.legacyValue && normalizeLegacyAttributeValue(item.legacyValue);
      const value =
        item.value ??
        definition.legacyMappings.find(
          ({ legacyValue }) => normalizeLegacyAttributeValue(legacyValue) === alias,
        )?.value ??
        null;
      return [[item.code, value] as const];
    }),
  );
  return evaluatePublication({
    kind: input.kind,
    name: input.name,
    slugAvailable: slug,
    sizeMode: input.sizeMode,
    categoryResolved:
      context.members.length > 0 &&
      (!input.primaryCategoryId || context.members.includes(input.primaryCategoryId.toLowerCase())),
    eligible:
      context.categoryAllowed &&
      (!input.supplierImportDraftId ||
        Boolean(supplier && !isSaatYekSource(supplier.supplierSource))),
    salePriceToman: input.salePriceToman ?? null,
    compareAtPriceToman: input.compareAtPriceToman ?? null,
    primaryImages: input.primaryImageCount,
    variants,
    definitions: context.definitions,
    values,
    rejectedSkus: new Set(conflicts.map(({ sku }) => sku)),
    automaticSkus: true,
  });
}

export async function readProductPublication(reader: Reader, productId: string) {
  const product = await reader.product.findFirst({
    where: { id: productId, deletedAt: null },
    select: {
      id: true,
      kind: true,
      name: true,
      slug: true,
      sizeMode: true,
      purchaseMode: true,
      salePriceToman: true,
      compareAtPriceToman: true,
      supplierImportDraft: {
        select: { supplierSource: { select: { hostname: true, adapterKey: true } } },
      },
      categories: { select: { categoryId: true, category: { select: { slug: true } } } },
      media: {
        where: { isPrimary: true },
        select: { media: { select: { deletedAt: true, mimeType: true } } },
      },
      variants: {
        where: { isActive: true, deletedAt: null },
        orderBy: { id: 'asc' },
        select: {
          ...completionVariantSelect,
          size: { select: sizeSelect },
          id: true,
          sku: true,
          inventoryMode: true,
          salePriceToman: true,
          compareAtPriceToman: true,
          inventories: {
            where: { warehouse: { isActive: true, deletedAt: null } },
            take: 1,
            select: { id: true },
          },
          bundleComponents: {
            select: {
              quantity: true,
              componentVariant: {
                select: {
                  id: true,
                  productId: true,
                  isActive: true,
                  deletedAt: true,
                  inventoryMode: true,
                },
              },
            },
          },
        },
      },
    },
  });
  if (!product) throw new NotFoundException('محصول در دسترس نیست.');
  const [context, stored, slug] = await Promise.all([
    registry(
      reader,
      product.categories.map(({ categoryId }) => categoryId),
    ),
    loadQualityValues(reader, [productId]),
    slugAvailable(reader, product.slug, productId),
  ]);
  return evaluatePublication({
    ...product,
    slugAvailable: slug,
    eligible:
      !product.categories.some(({ category }) => retiredCategories.has(category.slug)) &&
      !(product.supplierImportDraft && isSaatYekSource(product.supplierImportDraft.supplierSource)),
    categoryResolved: context.members.length > 0,
    primaryImages: product.media.every(
      ({ media }) => !media.deletedAt && media.mimeType.startsWith('image/'),
    )
      ? product.media.length
      : 0,
    definitions: context.definitions,
    values: stored.get(productId) ?? new Map(),
    variants: product.variants.map((variant) => ({
      ...variant,
      sizeId: variant.size?.id,
      sizeGroupId: variant.size?.groupId,
      stock: variant.inventories.length > 0,
      recipe:
        product.purchaseMode === 'COMPOSITE' &&
        variant.bundleComponents.length > 0 &&
        variant.bundleComponents.every(
          ({ quantity, componentVariant: part }) =>
            quantity > 0 &&
            part.id !== variant.id &&
            part.productId === product.id &&
            part.isActive &&
            !part.deletedAt &&
            part.inventoryMode === VariantInventoryMode.OWN,
        ),
    })),
  });
}

export function requirePublication(quality: ProductPublicationQualityDto) {
  if (quality.blockers.length) {
    throw new DetailedBadRequest('پیش‌نیازهای انتشار محصول کامل نیستند.', quality);
  }
}

export async function activePublicationBaseline(
  reader: Reader,
  productId: string,
  status?: ProductStatus,
) {
  const productStatus =
    status ??
    (
      await reader.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { status: true },
      })
    )?.status;
  if (productStatus !== ProductStatus.ACTIVE) return null;
  const { blockers } = await readProductPublication(reader, productId);
  return new Set(blockers.map(({ code }) => code));
}

export async function preventPublicationRegression(
  reader: Reader,
  productId: string,
  baseline: ReadonlySet<string> | null,
) {
  if (!baseline) return;
  const quality = await readProductPublication(reader, productId);
  const added = quality.blockers.filter(({ code }) => !baseline.has(code));
  if (added.length) {
    throw new DetailedBadRequest('این تغییر یکی از شرایط انتشار محصول فعال را ناقص می‌کند.', {
      ...quality,
      blockers: added,
      warnings: [...quality.warnings, ...quality.blockers.filter(({ code }) => baseline.has(code))],
    });
  }
}
