import { syncProductSourcing } from '../pricing/product-sourcing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  InternalServerErrorException,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { isNonNegativeInt32 } from '../../common/int32';
import { calculatePlatingPriceToman } from '../../common/plating-price';
import { PRODUCT_MEDIA_LIMIT } from '../../config/media-storage';
import { Prisma, type Media } from '../../generated/prisma/client';
import {
  ProductKind,
  ProductStatus,
  ProductPurchaseMode,
  SeoRedirectEntityType,
  SizeMode,
  SupplierProductImportStatus,
  VariantInventoryMode,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { readPublicQuotas } from '../campaigns/campaign-quota';
import { receiveInitialProductStock } from '../inventory/initial-product-stock';
import {
  bestPublicCatalogOffer,
  catalogQuotaForOffer,
  selectCatalogPromotion,
  type CatalogPromotionCandidate,
} from '../promotions/promotion-presentation';
import { PromotionsService } from '../promotions/promotions.service';
import { recordSeoSlugChange } from '../seo/seo-redirects.service';
import {
  activeSupplierSourceWhere,
  isActiveSupplierSource,
  isSaatYekSource,
  supplierSourceLifecycleSelect,
} from '../supplier-imports/supplier-source-policy';
import { readActiveCategoryProductCounts } from './catalog-category-counts';
import {
  buildPublicCatalogFacetsQuery,
  type CampaignCollectionSelection,
  type CatalogFacetPageRow,
} from './catalog-facets-query';
import { applyCategoryDimensions, readCategoryDimensions } from './catalog-category-dimensions';
import { CATALOG_RANKING_VERSION, isCommercialCatalogSort } from './catalog-ranking';
import {
  buildGiftFinderRecommendationsQuery,
  type GiftFinderCriteria,
  type GiftFinderPageRow,
} from './gift-finder-recommendations-query';
import { readRelatedProductPage } from './catalog-related-products';
import { applyReviewedProductPrice } from './catalog-product-price-review';
import { catalogCreation, isCatalogUniqueConflict } from './catalog-creation';
import { productGalleryOrder } from './product-gallery-order';
import {
  assertProductSlugDoesNotUseAnotherRedirect,
  checkProductIdentity,
  PRODUCT_DUPLICATE_SLUG_MESSAGE,
  resolveProductCanonicalOnSave,
  retargetProductCanonicalReferences,
  SUPPLIER_DRAFT_IMPORTED_MESSAGE,
  validateProductSlug,
} from './product-identity';
import type { ProductIdentityCheckDto } from './dto/product-identity-check.dto';
import { prepareProductSkus, type PreparedProduct } from './catalog-variant-sku';
import { catalogHierarchyTransaction } from './catalog-hierarchy-transaction';
import { readComplementCandidates, writeProductComplements } from './catalog-complements';
import {
  activePublicationBaseline,
  preventPublicationRegression,
  previewProductPublication,
  readProductPublication,
  requirePublication,
} from './catalog-publication';
import type { PreviewProductPublicationDto } from './dto/product-publication.dto';
import {
  CatalogAttributesService,
  type CatalogAttributeReader,
} from './catalog-attributes.service';
import { normalizeLegacyAttributeValue } from './catalog-attribute-values';
import {
  catalogProductStockSql,
  catalogStockCte,
  readCheckoutVariantStock,
  readMatchingCatalogVariants,
  type MatchingCatalogVariants,
} from './catalog-variant-filter';
import {
  availabilitySelect,
  publicInventorySelect,
  productAvailableQuantity,
  publicCatalogProductWhere,
  variantAvailableQuantity,
} from './catalog-public-availability';
import { CreateBrandDto } from './dto/create-brand.dto';
import { AdminCatalogProductsQueryDto } from './dto/admin-catalog-products-query.dto';
import { CreateCountryDto } from './dto/create-country.dto';
import { CreateProductDto } from './dto/create-product.dto';
import {
  GIFT_FINDER_MAX_PAGE,
  GIFT_FINDER_PAGE_SIZE,
  type GiftFinderRecommendationsDto,
} from './dto/gift-finder-recommendations.dto';
import type {
  PublicCatalogFacetsQueryDto,
  PublicFacetedCatalogDto,
} from './dto/public-catalog-facets.dto';
import { PublicCatalogQueryDto, PublicCatalogSort } from './dto/public-catalog-query.dto';
import { UpdateProductDto } from './dto/update-product.dto';
import { PublicMediaUrlService } from './public-media-url.service';
import { ProductImageUploadsService } from './product-image-uploads.service';
import { claimProductFormDraft } from './product-form-drafts.service';
import {
  catalogSearchMetricTerm,
  isSearchDiscoveryTerm,
  normalizeCatalogSearch,
} from './catalog-search';
import { publicNamedSuggestionSql, publicSearchMatchesSql } from './catalog-search-query';

type PublicProductSearchRow = {
  id: string;
  availableQuantity: bigint;
  total: bigint;
};

type PublicProductSuggestionRow = {
  id: string;
};

type PublicNamedSuggestionRow = {
  id: string;
  name: string;
  slug: string;
};

type CatalogPricingReader = Pick<
  PrismaService,
  | 'product'
  | 'campaign'
  | 'campaignPromotion'
  | 'orderPriceQuote'
  | 'campaignQuota'
  | 'campaignQuotaAllocation'
  | 'campaignOfferCommitment'
  | 'campaignLanding'
  | '$queryRaw'
>;

const retiredCategorySlugs = new Set(['watch', 'men-watch', 'women-watch', 'couple-watch']);
const productProvenanceSelect = {
  select: { supplierSource: { select: { hostname: true, adapterKey: true } } },
} satisfies Prisma.Product$supplierImportDraftArgs;
const productCategorySlugsSelect = { select: { category: { select: { slug: true } } } };

function assertEligibleProductKind(kind: ProductKind | null | undefined) {
  if (kind === ProductKind.WATCH) {
    throw new BadRequestException('ساعت در کاتالوگ فروشگاه پذیرفته نمی‌شود.');
  }
  if (!kind) throw new BadRequestException('پیش از ورود یا انتشار محصول، نوع کالا را مشخص کنید.');
}

function assertEligibleProductProvenance(
  draft: { supplierSource: { hostname: string; adapterKey: string | null } } | null,
  categories: readonly { slug: string }[],
) {
  if (draft && isSaatYekSource(draft.supplierSource)) {
    throw new BadRequestException('کالای منبع ساعت یک در کاتالوگ فروشگاه پذیرفته نمی‌شود.');
  }
  if (categories.some(({ slug }) => retiredCategorySlugs.has(slug))) {
    throw new BadRequestException('محصول در یکی از دسته‌های بازنشستهٔ ساعت قرار دارد.');
  }
}

export type CampaignCollectionPricing = {
  independentOffersAt?: Date;
  campaignPromotions?: readonly CatalogPromotionCandidate[];
  previewCampaignId?: string;
  festivalPreview?: { id: string; at: Date };
};

function promotionTarget(product: {
  id: string;
  categories: { category: { id: string; isActive: boolean; deletedAt: Date | null } }[];
}) {
  return {
    productId: product.id,
    categoryIds: product.categories
      .filter(({ category }) => category.isActive && !category.deletedAt)
      .map(({ category }) => category.id),
  };
}

type CatalogPrice = { salePriceToman: number | null; compareAtPriceToman: number | null };
type ProductTextAttribute = { key: string; value: string };

function isProductTextAttribute(value: unknown): value is ProductTextAttribute {
  return (
    typeof value === 'object' &&
    value !== null &&
    'key' in value &&
    typeof value.key === 'string' &&
    'value' in value &&
    typeof value.value === 'string'
  );
}

function newProductTextKeys(
  submitted: readonly ProductTextAttribute[],
  historical: readonly ProductTextAttribute[],
): string[] {
  const textIdentity = ({ key, value }: ProductTextAttribute) =>
    JSON.stringify([normalizeLegacyAttributeValue(key), value.trim()]);
  const existing = new Set(historical.map(textIdentity));
  return submitted
    .filter((attribute) => !existing.has(textIdentity(attribute)))
    .map(({ key }) => key);
}

function lowestCatalogPrice(product: CatalogPrice & { variants: readonly CatalogPrice[] }) {
  const prices = product.variants
    .map((variant) => ({
      sale: variant.salePriceToman ?? product.salePriceToman,
      compare: variant.compareAtPriceToman ?? product.compareAtPriceToman,
    }))
    .filter((price): price is { sale: number; compare: number | null } => price.sale !== null)
    .sort((left, right) => left.sale - right.sale);
  return {
    salePriceToman: prices[0]?.sale ?? product.salePriceToman,
    compareAtPriceToman: prices[0]?.compare ?? product.compareAtPriceToman,
  };
}

@Injectable()
export class CatalogService {
  private readonly logger = new Logger(CatalogService.name);
  private inFlightSuggestions = 0;
  private searchDiscoveryCache?: {
    expiresAt: number;
    result: Promise<{ popular: string[]; suggested: string[] }>;
  };

  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl: PublicMediaUrlService,
    @Optional() private readonly catalogAttributes?: CatalogAttributesService,
    @Optional() private readonly promotions?: PromotionsService,
    @Optional() private readonly imageUploads?: ProductImageUploadsService,
  ) {}

  private requireCatalogAttributes(): CatalogAttributesService {
    if (!this.catalogAttributes) {
      throw new InternalServerErrorException('Catalog attributes are unavailable.');
    }
    return this.catalogAttributes;
  }

  async createBrand(dto: CreateBrandDto) {
    if (dto.imageId) {
      await this.requireMedia(dto.imageId);
    }

    if (dto.originCountryId) {
      await this.requireCountry(dto.originCountryId);
    }

    return this.prisma.brand.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        description: dto.description,
        imageId: dto.imageId,
        originCountryId: dto.originCountryId,
        isActive: dto.isActive ?? true,
      },
      include: {
        image: true,
        originCountry: true,
      },
    });
  }

  async createCountry(dto: CreateCountryDto) {
    if (dto.imageId) {
      await this.requireMedia(dto.imageId);
    }

    return this.prisma.country.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        isoCode: dto.isoCode.toUpperCase(),
        imageId: dto.imageId,
        isActive: dto.isActive ?? true,
      },
      include: {
        image: true,
      },
    });
  }

  async createProduct(
    input: CreateProductDto,
    actorUserId?: string,
    canWriteInventory = false,
    duplicateSourceId?: string,
  ) {
    validateProductSlug(input.slug);
    const { idempotencyKey, ...request } = input;
    const formDraftId = input.formDraftId?.toLowerCase();
    const formDraftVersion = input.formDraftVersion;
    if (
      (formDraftId || formDraftVersion !== undefined) &&
      (!formDraftId ||
        !formDraftVersion ||
        !actorUserId ||
        !idempotencyKey ||
        (input.mediaSessionId && input.mediaSessionId.toLowerCase() !== formDraftId))
    ) {
      throw new BadRequestException('شناسه و نسخهٔ پیش‌نویس برای ثبت معتبر نیست.');
    }
    if (
      duplicateSourceId &&
      (!idempotencyKey ||
        input.status !== undefined ||
        input.media !== undefined ||
        input.mediaSessionId !== undefined ||
        input.supplierImportDraftId !== undefined ||
        input.seoCanonicalPath !== undefined ||
        input.seoOgMediaId !== undefined ||
        input.seoNoIndex !== undefined ||
        input.variants.some(({ initialInventory }) => initialInventory !== undefined) ||
        input.relatedProductIds?.some((id) => id.toLowerCase() === duplicateSourceId) ||
        input.complementProductIds?.some((id) => id.toLowerCase() === duplicateSourceId))
    ) {
      throw new BadRequestException('تکثیر باید پیش‌نویس مستقل با کلید ثبت معتبر بسازد.');
    }
    const initial = prepareProductSkus(input, 0);
    this.validateProductShape(initial);
    assertEligibleProductKind(input.kind);
    const attributes = this.normalizeProductAttributes(input.attributes);
    const publish = input.status === ProductStatus.ACTIVE;
    if (input.media?.some(({ staged }) => staged) && (!input.mediaSessionId || !idempotencyKey)) {
      throw new BadRequestException('برای ثبت تصاویر موقت، نشست تصویر و کلید درخواست لازم است.');
    }
    const hasInitialStock = input.variants.some(
      ({ initialInventory }) => initialInventory?.quantity != null,
    );
    if (hasInitialStock && (!actorUserId || !canWriteInventory)) {
      throw new ForbiddenException('ثبت موجودی اولیه به مجوز ویرایش انبار نیاز دارد.');
    }
    if (hasInitialStock && !idempotencyKey) {
      throw new BadRequestException('برای ثبت موجودی اولیه، کلید یکتای درخواست ثبت لازم است.');
    }
    for (const { inventoryMode, initialInventory } of input.variants) {
      const quantity = initialInventory?.quantity;
      if (quantity == null) continue;
      if (inventoryMode === VariantInventoryMode.COMPONENTS) {
        throw new BadRequestException('موجودی گزینهٔ ترکیبی از اجزای آن محاسبه می‌شود.');
      }
      if (!isNonNegativeInt32(quantity)) {
        throw new BadRequestException('تعداد موجودی اولیه باید عدد صحیح نامنفی باشد.');
      }
    }

    const options = {
      actorId: actorUserId,
      scope: duplicateSourceId ? `product-duplicate:${duplicateSourceId}` : 'product',
      key: idempotencyKey,
      input: {
        ...request,
        variants: request.variants.map(({ initialInventory, ...variant }) => ({
          ...variant,
          ...(initialInventory?.quantity != null
            ? {
                initialInventory: {
                  quantity: initialInventory.quantity,
                  warehouseId: initialInventory.warehouseId?.toLowerCase(),
                },
              }
            : {}),
        })),
      },
      skus: input.variants.map(({ sku }) => sku),
    };
    return catalogCreation(this.prisma, options, async (transaction, attempt) => {
      const dto = attempt === 0 ? initial : prepareProductSkus(input, attempt);
      if (formDraftId && formDraftVersion && actorUserId) {
        await claimProductFormDraft(
          transaction,
          formDraftId,
          actorUserId,
          formDraftVersion,
          dto.supplierImportDraftId?.toLowerCase() ?? null,
          duplicateSourceId ?? null,
          (dto.media ?? []).map(({ mediaId, staged }) => (staged ? mediaId.toLowerCase() : '')),
        );
      }
      let sourceAttributes: ProductTextAttribute[] = [];
      let importedSupplierId: string | undefined;
      if (duplicateSourceId) {
        const source = await transaction.product.findFirst({
          where: { id: duplicateSourceId, deletedAt: null },
          select: {
            kind: true,
            categories: productCategorySlugsSelect,
            supplierImportDraft: productProvenanceSelect,
            attributes: { select: { key: true, value: true } },
          },
        });
        if (!source) throw new NotFoundException('محصول مبدأ تکثیر در دسترس نیست.');
        if (source.kind === ProductKind.WATCH) assertEligibleProductKind(source.kind);
        assertEligibleProductProvenance(
          source.supplierImportDraft,
          source.categories.map(({ category }) => category),
        );
        sourceAttributes = source.attributes;
      }
      if (dto.supplierImportDraftId) {
        if (!actorUserId) {
          throw new BadRequestException('Import actor is required.');
        }
        const importDraft = await transaction.supplierProductImportDraft.findUnique({
          where: { id: dto.supplierImportDraftId },
          select: {
            status: true,
            productId: true,
            attributes: true,
            supplierSource: { select: { supplierId: true, ...supplierSourceLifecycleSelect } },
            sourceCategoryRecord: { select: { catalogCategory: { select: { slug: true } } } },
          },
        });
        if (!importDraft) {
          throw new NotFoundException('Supplier product import draft was not found.');
        }
        sourceAttributes = Array.isArray(importDraft.attributes)
          ? importDraft.attributes.filter(isProductTextAttribute)
          : [];
        if (importDraft.productId || importDraft.status === SupplierProductImportStatus.IMPORTED) {
          throw new BadRequestException(SUPPLIER_DRAFT_IMPORTED_MESSAGE);
        }
        if (importDraft.status === SupplierProductImportStatus.REJECTED) {
          throw new BadRequestException('A rejected supplier product draft cannot be imported.');
        }
        const mappedCategory = importDraft.sourceCategoryRecord?.catalogCategory;
        assertEligibleProductProvenance(importDraft, mappedCategory ? [mappedCategory] : []);
        if (!isActiveSupplierSource(importDraft.supplierSource)) {
          throw new BadRequestException('منبع این پیش‌نویس برای ورود کالا فعال نیست.');
        }
        importedSupplierId = importDraft.supplierSource.supplierId;
      }
      if (dto.brandId) {
        const brand = await transaction.brand.findFirst({
          where: {
            id: dto.brandId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        });

        if (!brand) {
          throw new NotFoundException('Brand was not found.');
        }
      }

      if (dto.countryId) {
        const country = await transaction.country.findFirst({
          where: {
            id: dto.countryId,
            isActive: true,
            deletedAt: null,
          },
          select: { id: true },
        });

        if (!country) {
          throw new NotFoundException('Country was not found.');
        }
      }

      if (dto.seoOgMediaId) {
        await this.requireSeoImage(transaction, dto.seoOgMediaId);
      }

      const categoryIds = dto.categoryIds ?? [];
      const primaryCategoryId = dto.primaryCategoryId?.toLowerCase();
      if (primaryCategoryId && !categoryIds.some((id) => id.toLowerCase() === primaryCategoryId)) {
        throw new BadRequestException('Primary category must be an active assigned category.');
      }

      if (categoryIds.length > 0) {
        const categories = await transaction.category.findMany({
          where: {
            id: { in: categoryIds },
            isActive: true,
            deletedAt: null,
          },
          select: { slug: true },
        });

        if (categories.length !== categoryIds.length) {
          throw new NotFoundException('One or more categories were not found.');
        }
        assertEligibleProductProvenance(null, categories);
      }

      const sizeIds = [
        ...new Set(
          dto.variants
            .map((variant) => variant.sizeId)
            .filter((sizeId): sizeId is string => Boolean(sizeId)),
        ),
      ];

      if (sizeIds.length > 0) {
        const sizes = await transaction.size.findMany({
          where: {
            id: { in: sizeIds },
            isActive: true,
            deletedAt: null,
            group: { isActive: true, deletedAt: null },
          },
          select: { id: true, groupId: true },
        });

        if (sizes.length !== sizeIds.length) {
          throw new NotFoundException('One or more sizes were not found.');
        }
        if (new Set(sizes.map(({ groupId }) => groupId)).size !== 1) {
          throw new BadRequestException('All sized variants of a product must use one size group.');
        }
      }

      const productMedia = (dto.media ?? [])
        .map((image, index) => ({ ...image, position: image.sortOrder ?? index }))
        .sort(
          (a, b) =>
            Number(b.isPrimary === true) - Number(a.isPrimary === true) || a.position - b.position,
        );
      const mediaIds = productMedia
        .filter(({ staged }) => !staged)
        .map(({ mediaId }) => mediaId.toLowerCase());

      if (mediaIds.length > 0) {
        const media = await transaction.media.findMany({
          where: {
            id: { in: mediaIds },
            deletedAt: null,
          },
          select: { id: true },
        });

        if (media.length !== mediaIds.length) {
          throw new NotFoundException('One or more media items were not found.');
        }
      }

      if (
        dto.compareAtPriceToman !== undefined &&
        dto.salePriceToman !== undefined &&
        dto.compareAtPriceToman <= dto.salePriceToman
      ) {
        throw new BadRequestException('Compare price must be greater than sale price.');
      }

      for (const variant of dto.variants) {
        const salePriceToman = variant.salePriceToman ?? dto.salePriceToman ?? null;
        const compareAtPriceToman = variant.compareAtPriceToman ?? dto.compareAtPriceToman ?? null;
        if (salePriceToman === null) {
          throw new BadRequestException('Every variant or its product must have a sale price.');
        }
        if (compareAtPriceToman !== null && compareAtPriceToman <= salePriceToman) {
          throw new BadRequestException(
            'Variant compare price must be greater than its sale price.',
          );
        }
      }

      if (
        dto.compareAtPriceToman !== undefined &&
        dto.salePriceToman !== undefined &&
        dto.compareAtPriceToman <= dto.salePriceToman
      ) {
        throw new BadRequestException('Compare price must be greater than sale price.');
      }

      await assertProductSlugDoesNotUseAnotherRedirect(transaction, dto.slug);
      const seoCanonicalPath = await resolveProductCanonicalOnSave(
        transaction,
        dto.seoCanonicalPath,
        dto.slug,
      );
      const product = await transaction.product.create({
        data: {
          name: dto.name,
          slug: dto.slug,
          salePriceToman: dto.salePriceToman,
          compareAtPriceToman: dto.compareAtPriceToman,
          shortDescription: dto.shortDescription,
          description: dto.description,
          seoTitle: dto.seoTitle?.trim() || null,
          seoDescription: dto.seoDescription?.trim() || null,
          seoCanonicalPath: seoCanonicalPath ?? null,
          seoNoIndex: dto.seoNoIndex ?? false,
          seoOgMediaId: dto.seoOgMediaId,
          status: publish ? ProductStatus.DRAFT : (dto.status ?? ProductStatus.DRAFT),
          kind: dto.kind,
          purchaseMode: dto.purchaseMode ?? ProductPurchaseMode.SIMPLE,
          supplierPreparationDays: dto.supplierPreparationDays,
          sizeMode: dto.sizeMode,
          defaultPlatingType: dto.defaultPlatingType,
          brandId: dto.brandId,
          countryId: dto.countryId,
          primaryCategoryId,
        },
        select: {
          id: true,
        },
      });

      if (categoryIds.length > 0) {
        await transaction.productCategory.createMany({
          data: categoryIds.map((categoryId) => ({
            productId: product.id,
            categoryId,
          })),
        });
      }

      await transaction.productVariant.createMany({
        data: dto.variants.map((variant) => ({
          productId: product.id,
          sizeId: variant.sizeId,
          sku: variant.sku,
          name: variant.name,
          weightGrams: variant.weightGrams,
          lengthMm: variant.lengthMm,
          salePriceToman: variant.salePriceToman,
          compareAtPriceToman: variant.compareAtPriceToman,
          isActive: variant.isActive ?? true,
          inventoryMode: variant.inventoryMode ?? VariantInventoryMode.OWN,
        })),
      });

      const compositeVariants = dto.variants.filter(
        (variant) =>
          (variant.inventoryMode ?? VariantInventoryMode.OWN) === VariantInventoryMode.COMPONENTS,
      );
      const createdVariants =
        hasInitialStock || compositeVariants.length > 0
          ? await transaction.productVariant.findMany({
              where: { productId: product.id, deletedAt: null },
              select: { id: true, sku: true },
            })
          : [];
      if (compositeVariants.length > 0) {
        const variantBySku = new Map(
          createdVariants.map((variant) => [
            variant.sku.trim().toLocaleLowerCase('en-US'),
            variant,
          ]),
        );
        const componentRows = compositeVariants.flatMap((variant) => {
          const bundle = variantBySku.get(variant.sku.trim().toLocaleLowerCase('en-US'));
          if (!bundle) throw new BadRequestException('Composite product option was not created.');
          return (variant.components ?? []).map((component) => {
            const target = variantBySku.get(
              component.componentSku.trim().toLocaleLowerCase('en-US'),
            );
            if (!target) {
              throw new BadRequestException(
                'A composite component SKU was not found in the product.',
              );
            }
            return {
              bundleVariantId: bundle.id,
              componentVariantId: target.id,
              quantity: component.quantity,
            };
          });
        });
        await transaction.productVariantComponent.createMany({ data: componentRows });
      }

      if (dto.platingTypes !== undefined) {
        await this.syncProductPlatingOptions(transaction, product.id, dto.platingTypes);
      }

      if (productMedia.length > 0) {
        const stagedIds = productMedia
          .filter(({ staged }) => staged)
          .map(({ mediaId }) => mediaId.toLowerCase());
        if (stagedIds.length) {
          if (!this.imageUploads || !actorUserId || !dto.mediaSessionId) {
            throw new BadRequestException('نشست معتبر برای ثبت تصاویر الزامی است.');
          }
          await this.imageUploads.attach(
            transaction,
            stagedIds,
            { actorId: actorUserId, sessionId: dto.mediaSessionId.toLowerCase() },
            dto.supplierImportDraftId?.toLowerCase(),
          );
        }
        await transaction.productMedia.createMany({
          data: productMedia.map((item, index) => ({
            productId: product.id,
            mediaId: item.mediaId,
            sortOrder: index,
            isPrimary: index === 0,
            altText: item.altText?.trim() || dto.name,
          })),
        });
      }

      if (attributes.length > 0) {
        await transaction.productAttribute.createMany({
          data: attributes.map((attribute) => ({
            productId: product.id,
            ...attribute,
          })),
        });
      }

      if (dto.typedAttributes !== undefined && (dto.typedAttributes.length || attributes.length)) {
        await this.requireCatalogAttributes().writeFormValues(
          transaction,
          product.id,
          dto.typedAttributes,
          newProductTextKeys(attributes, sourceAttributes),
        );
      }

      await syncProductSourcing(
        transaction,
        product.id,
        dto.supplierIds === undefined && dto.preferredSupplierId === undefined && importedSupplierId
          ? { supplierIds: [importedSupplierId], preferredSupplierId: importedSupplierId }
          : dto,
      );

      if (dto.supplierImportDraftId) {
        const linked = await transaction.supplierProductImportDraft.updateMany({
          where: {
            id: dto.supplierImportDraftId,
            productId: null,
            status: {
              in: [
                SupplierProductImportStatus.PENDING_REVIEW,
                SupplierProductImportStatus.REVIEWED,
              ],
            },
            supplierSource: activeSupplierSourceWhere,
          },
          data: {
            productId: product.id,
            status: SupplierProductImportStatus.IMPORTED,
            reviewedAt: new Date(),
            reviewedByUserId: actorUserId,
            importedAt: new Date(),
            importedByUserId: actorUserId,
          },
        });
        if (linked.count !== 1) {
          throw new ConflictException(
            'وضعیت پیش‌نویس یا منبع تغییر کرده است. صفحه را بازخوانی کنید.',
          );
        }
      }

      if (hasInitialStock && actorUserId) {
        const idBySku = new Map(createdVariants.map(({ sku, id }) => [sku, id]));
        const entries = dto.variants.flatMap(({ sku, initialInventory }) => {
          if (initialInventory?.quantity == null) return [];
          const variantId = idBySku.get(sku);
          if (!variantId) throw new InternalServerErrorException('تنوع ثبت‌شده پیدا نشد.');
          return [
            {
              variantId,
              warehouseId: initialInventory.warehouseId?.toLowerCase(),
              quantity: initialInventory.quantity,
            },
          ];
        });
        await receiveInitialProductStock(
          transaction,
          { type: 'PRODUCT_CREATION', id: product.id },
          actorUserId,
          entries,
        );
      }
      if (dto.relatedProductIds?.length) {
        await this.writeProductRelations(transaction, product.id, dto.relatedProductIds, false);
      }
      if (dto.complementProductIds?.length) {
        await writeProductComplements(transaction, product.id, dto.complementProductIds);
      }
      if (publish) {
        requirePublication(await readProductPublication(transaction, product.id));
        await transaction.product.update({
          where: { id: product.id },
          data: { status: ProductStatus.ACTIVE },
        });
      }

      if (formDraftId) {
        await transaction.productFormDraft.update({
          where: { id: formDraftId },
          data: { productId: product.id, title: '', payload: {}, images: [] },
        });
      }

      return transaction.product.findUniqueOrThrow({
        where: {
          id: product.id,
        },
        include: {
          brand: true,
          country: true,
          categories: {
            include: {
              category: {
                include: {
                  image: true,
                },
              },
            },
          },
          variants: {
            include: {
              size: { include: { group: true } },
              platingOptions: { where: { isActive: true }, include: { platingRate: true } },
              bundleComponents: { include: { componentVariant: true } },
            },
          },
          media: {
            orderBy: {
              sortOrder: 'asc',
            },
            include: {
              media: true,
            },
          },
          attributes: {
            orderBy: {
              sortOrder: 'asc',
            },
          },
          seoOgMedia: true,
        },
      });
    });
  }

  listBrands() {
    return this.prisma.brand.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
      include: {
        image: true,
        originCountry: true,
      },
    });
  }

  checkProductIdentity(dto: ProductIdentityCheckDto) {
    return checkProductIdentity(this.prisma, dto);
  }

  listCountries() {
    return this.prisma.country.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
      include: {
        image: true,
      },
    });
  }

  async listProducts(query: AdminCatalogProductsQueryDto) {
    const page = query.page ?? 1;
    const limit = query.limit ?? 20;
    const search = query.q?.trim();
    const where = {
      deletedAt: null,
      ...(query.status ? { status: query.status } : {}),
      ...(query.brandId ? { brandId: query.brandId } : {}),
      ...(query.categoryId ? { categories: { some: { categoryId: query.categoryId } } } : {}),
      ...(search
        ? {
            OR: [
              { name: { contains: search, mode: 'insensitive' as const } },
              { slug: { contains: search, mode: 'insensitive' as const } },
              {
                variants: {
                  some: {
                    deletedAt: null,
                    sku: { contains: search, mode: 'insensitive' as const },
                  },
                },
              },
            ],
          }
        : {}),
    };

    const [items, total] = await this.prisma.$transaction([
      this.prisma.product.findMany({
        where,
        skip: (page - 1) * limit,
        take: limit,
        orderBy: {
          createdAt: 'desc',
        },
        include: {
          brand: true,
          country: true,
          categories: {
            include: {
              category: true,
            },
          },
          variants: {
            where: {
              deletedAt: null,
            },
            include: {
              size: { include: { group: true } },
              bundleComponents: { include: { componentVariant: true } },
            },
          },
          media: {
            orderBy: {
              sortOrder: 'asc',
            },
            include: {
              media: true,
            },
          },
          attributes: {
            orderBy: {
              sortOrder: 'asc',
            },
          },
          seoOgMedia: true,
        },
      }),
      this.prisma.product.count({ where }),
    ]);

    return {
      items: items.map((product) => this.withAdminMediaUrls(product)),
      total,
      page,
      limit,
    };
  }

  async getProduct(productId: string) {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      include: {
        brand: true,
        country: true,
        categories: { include: { category: true } },
        variants: {
          where: { deletedAt: null },
          include: {
            size: { include: { group: true } },
            platingOptions: { where: { isActive: true }, include: { platingRate: true } },
            bundleComponents: { include: { componentVariant: true } },
          },
        },
        media: {
          orderBy: productGalleryOrder,
          include: { media: true },
        },
        attributes: {
          orderBy: { sortOrder: 'asc' },
        },
        seoOgMedia: true,
      },
    });

    if (!product) throw new NotFoundException('Product was not found.');
    return this.withAdminMediaUrls(product);
  }

  async updateProduct(productId: string, dto: UpdateProductDto, actorUserId?: string) {
    const attributes =
      dto.attributes === undefined ? undefined : this.normalizeProductAttributes(dto.attributes);
    const updated = await catalogHierarchyTransaction(this.prisma, async (transaction) => {
      const current = await transaction.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: {
          id: true,
          slug: true,
          seoCanonicalPath: true,
          kind: true,
          status: true,
          categories: productCategorySlugsSelect,
          supplierImportDraft: productProvenanceSelect,
          purchaseMode: true,
          primaryCategoryId: true,
          salePriceToman: true,
          compareAtPriceToman: true,
        },
      });

      if (!current) throw new NotFoundException('Product was not found.');

      const affectsPublication =
        dto.name !== undefined ||
        dto.kind !== undefined ||
        dto.slug !== undefined ||
        dto.categoryIds !== undefined ||
        dto.primaryCategoryId !== undefined ||
        dto.salePriceToman !== undefined ||
        dto.compareAtPriceToman !== undefined ||
        dto.typedAttributes?.length ||
        dto.purchaseMode !== undefined;
      const baseline =
        affectsPublication && current.status === ProductStatus.ACTIVE
          ? await activePublicationBaseline(transaction, productId, current.status)
          : null;
      if (dto.brandId) {
        const brand = await transaction.brand.findFirst({
          where: { id: dto.brandId, isActive: true, deletedAt: null },
          select: { id: true },
        });
        if (!brand) throw new NotFoundException('Brand was not found.');
      }

      if (dto.countryId) {
        const country = await transaction.country.findFirst({
          where: { id: dto.countryId, isActive: true, deletedAt: null },
          select: { id: true },
        });
        if (!country) throw new NotFoundException('Country was not found.');
      }
      if (dto.seoOgMediaId) {
        await this.requireSeoImage(transaction, dto.seoOgMediaId);
      }

      const previousCategories = current.categories.map(({ category }) => category);
      let categorySlugs = previousCategories;
      if (dto.categoryIds) {
        const categories = await transaction.category.findMany({
          where: { id: { in: dto.categoryIds }, isActive: true, deletedAt: null },
          select: { slug: true },
        });
        if (categories.length !== dto.categoryIds.length) {
          throw new NotFoundException('One or more categories were not found.');
        }
        categorySlugs = categories;
        assertEligibleProductProvenance(
          null,
          categories.filter(
            ({ slug }) => !previousCategories.some((category) => category.slug === slug),
          ),
        );
      }
      if (dto.kind !== undefined && dto.kind !== current.kind) {
        assertEligibleProductKind(dto.kind);
        assertEligibleProductProvenance(current.supplierImportDraft, categorySlugs);
      }

      let primaryCategoryId = dto.primaryCategoryId?.toLowerCase() ?? dto.primaryCategoryId;
      if (primaryCategoryId) {
        const requestedPrimaryId = primaryCategoryId;
        const assigned = dto.categoryIds
          ? dto.categoryIds.some((id) => id.toLowerCase() === requestedPrimaryId)
          : await transaction.productCategory.findFirst({
              where: {
                productId,
                categoryId: primaryCategoryId,
                category: { isActive: true, deletedAt: null },
              },
              select: { categoryId: true },
            });
        if (!assigned) {
          throw new BadRequestException('Primary category must be an active assigned category.');
        }
      } else if (
        primaryCategoryId === undefined &&
        current.primaryCategoryId &&
        dto.categoryIds &&
        !dto.categoryIds.some((id) => id.toLowerCase() === current.primaryCategoryId)
      ) {
        primaryCategoryId = null;
      }

      const salePriceToman =
        dto.salePriceToman === undefined ? current.salePriceToman : dto.salePriceToman;
      const compareAtPriceToman =
        dto.compareAtPriceToman === undefined
          ? current.compareAtPriceToman
          : dto.compareAtPriceToman;
      if (
        salePriceToman !== null &&
        compareAtPriceToman !== null &&
        compareAtPriceToman <= salePriceToman
      ) {
        throw new BadRequestException('Compare price must be greater than sale price.');
      }

      if (dto.priceReview) {
        if (!actorUserId) throw new BadRequestException('ثبت‌کنندهٔ قیمت مشخص نیست.');
        await applyReviewedProductPrice(
          transaction,
          productId,
          current,
          { salePriceToman, compareAtPriceToman },
          dto.priceReview,
          actorUserId,
        );
      }

      const nextSlug = dto.slug === current.slug ? current.slug : dto.slug?.trim();
      const slugChanged = nextSlug !== undefined && nextSlug !== current.slug;
      if (slugChanged) {
        validateProductSlug(nextSlug);
        await assertProductSlugDoesNotUseAnotherRedirect(transaction, nextSlug, productId);
      }
      const seoCanonicalPath = await resolveProductCanonicalOnSave(
        transaction,
        dto.seoCanonicalPath === undefined && slugChanged
          ? current.seoCanonicalPath
          : dto.seoCanonicalPath,
        nextSlug ?? current.slug,
        current.slug,
      );

      if (
        dto.purchaseMode === ProductPurchaseMode.SIMPLE &&
        current.purchaseMode !== ProductPurchaseMode.SIMPLE
      ) {
        const compositeVariantCount = await transaction.productVariant.count({
          where: { productId, deletedAt: null, inventoryMode: VariantInventoryMode.COMPONENTS },
        });
        if (compositeVariantCount > 0) {
          throw new BadRequestException(
            'Remove composite variant recipes before switching to simple purchase mode.',
          );
        }
      }

      await syncProductSourcing(transaction, productId, dto);
      await transaction.product.update({
        where: { id: productId },
        data: {
          name: dto.name,
          kind: dto.kind,
          slug: nextSlug,
          shortDescription: dto.shortDescription,
          description: dto.description,
          seoTitle: dto.seoTitle === undefined ? undefined : dto.seoTitle?.trim() || null,
          seoDescription:
            dto.seoDescription === undefined ? undefined : dto.seoDescription?.trim() || null,
          seoCanonicalPath,
          seoNoIndex: dto.seoNoIndex,
          seoOgMediaId: dto.seoOgMediaId,
          brandId: dto.brandId,
          countryId: dto.countryId,
          primaryCategoryId,
          salePriceToman: dto.salePriceToman,
          compareAtPriceToman: dto.compareAtPriceToman,
          defaultPlatingType: dto.defaultPlatingType,
          purchaseMode: dto.purchaseMode,
          supplierPreparationDays: dto.supplierPreparationDays,
        },
      });

      if (slugChanged) {
        await recordSeoSlugChange(
          transaction,
          SeoRedirectEntityType.PRODUCT,
          productId,
          current.slug,
          nextSlug,
        );
        await retargetProductCanonicalReferences(transaction, productId, nextSlug);
      }

      if (dto.categoryIds) {
        if (dto.typedAttributes !== undefined) {
          await this.requireCatalogAttributes().assertFormScopeChange(
            transaction,
            productId,
            dto.categoryIds,
            dto.acknowledgedOutOfScopeAttributeCodes ?? [],
          );
        }
        await transaction.productCategory.deleteMany({
          where: {
            productId,
            ...(dto.categoryIds.length ? { categoryId: { notIn: dto.categoryIds } } : {}),
          },
        });
        if (dto.categoryIds.length > 0) {
          await transaction.productCategory.createMany({
            data: dto.categoryIds.map((categoryId) => ({ productId, categoryId })),
            skipDuplicates: true,
          });
        }
      }

      if (dto.typedAttributes !== undefined && (dto.typedAttributes.length || attributes?.length)) {
        const historical = attributes?.length
          ? await transaction.productAttribute.findMany({
              where: { productId },
              select: { key: true, value: true },
            })
          : [];
        await this.requireCatalogAttributes().writeFormValues(
          transaction,
          productId,
          dto.typedAttributes,
          newProductTextKeys(attributes ?? [], historical),
        );
      }

      if (attributes !== undefined) {
        await transaction.productAttribute.deleteMany({ where: { productId } });
        if (attributes.length > 0) {
          await transaction.productAttribute.createMany({
            data: attributes.map((attribute) => ({ productId, ...attribute })),
          });
        }
      }

      if (dto.platingTypes !== undefined) {
        await this.syncProductPlatingOptions(transaction, productId, dto.platingTypes);
      }

      if (dto.complementProductIds !== undefined) {
        await writeProductComplements(transaction, productId, dto.complementProductIds);
      }
      await preventPublicationRegression(transaction, productId, baseline);
      return transaction.product.findUniqueOrThrow({
        where: { id: productId },
        include: {
          brand: true,
          country: true,
          categories: { include: { category: true } },
          variants: {
            where: { deletedAt: null },
            include: {
              size: { include: { group: true } },
              platingOptions: { where: { isActive: true }, include: { platingRate: true } },
              bundleComponents: { include: { componentVariant: true } },
            },
          },
          media: { orderBy: { sortOrder: 'asc' }, include: { media: true } },
          attributes: { orderBy: { sortOrder: 'asc' } },
          seoOgMedia: true,
        },
      });
    }).catch((error: unknown) => {
      if (isCatalogUniqueConflict(error, 'slug')) {
        throw new ConflictException(PRODUCT_DUPLICATE_SLUG_MESSAGE);
      }
      throw error;
    });

    return this.withAdminMediaUrls(updated);
  }

  getPublicationQuality(productId: string) {
    return catalogHierarchyTransaction(this.prisma, (reader) =>
      readProductPublication(reader, productId),
    );
  }

  previewPublication(dto: PreviewProductPublicationDto, canWriteInventory: boolean) {
    return previewProductPublication(this.prisma, dto, canWriteInventory);
  }

  async updateProductStatus(productId: string, status: ProductStatus) {
    if (status === ProductStatus.ACTIVE) {
      return catalogHierarchyTransaction(this.prisma, async (transaction) => {
        const product = await transaction.product.findFirst({
          where: { id: productId, deletedAt: null },
          select: {
            id: true,
            kind: true,
            status: true,
            categories: productCategorySlugsSelect,
            supplierImportDraft: productProvenanceSelect,
          },
        });
        if (!product) throw new NotFoundException('Product was not found.');
        assertEligibleProductProvenance(
          product.supplierImportDraft,
          product.categories.map(({ category }) => category),
        );
        assertEligibleProductKind(product.kind);
        if (product.status !== ProductStatus.ACTIVE) {
          requirePublication(await readProductPublication(transaction, productId));
        }
        return transaction.product.update({ where: { id: productId }, data: { status } });
      });
    }
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Product was not found.');

    return this.prisma.product.update({
      where: { id: productId },
      data: { status },
    });
  }

  async listPublicCategories() {
    const counts = await readActiveCategoryProductCounts(this.prisma);
    const categories = await this.prisma.category.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        seoTitle: true,
        seoDescription: true,
        seoCanonicalPath: true,
        seoNoIndex: true,
        updatedAt: true,
        parentId: true,
        sortOrder: true,
        image: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        featuredImage: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        heroMobileImage: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        seoOgMedia: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
      },
    });

    return categories.map((category) => ({
      id: category.id,
      name: category.name,
      slug: category.slug,
      description: category.description,
      seoTitle: category.seoTitle,
      seoDescription: category.seoDescription,
      seoCanonicalPath: category.seoCanonicalPath,
      seoNoIndex: category.seoNoIndex,
      ...(category.updatedAt ? { updatedAt: category.updatedAt.toISOString() } : {}),
      parentId: category.parentId,
      sortOrder: category.sortOrder,
      activeProductCount: counts.get(category.id)?.activeProductCount ?? 0,
      activeSubtreeProductCount: counts.get(category.id)?.activeSubtreeProductCount ?? 0,
      hasProducts: (counts.get(category.id)?.activeSubtreeProductCount ?? 0) > 0,
      image:
        category.image && !category.image.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(category.image.storageKey),
              mimeType: category.image.mimeType,
              altText: category.image.altText,
              width: category.image.width,
              height: category.image.height,
            }
          : null,
      featuredImage:
        category.featuredImage && !category.featuredImage.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(category.featuredImage.storageKey),
              mimeType: category.featuredImage.mimeType,
              altText: category.featuredImage.altText,
              width: category.featuredImage.width,
              height: category.featuredImage.height,
            }
          : null,
      heroMobileImage:
        category.heroMobileImage && !category.heroMobileImage.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(category.heroMobileImage.storageKey),
              mimeType: category.heroMobileImage.mimeType,
              altText: category.heroMobileImage.altText,
              width: category.heroMobileImage.width,
              height: category.heroMobileImage.height,
            }
          : null,
      seoOgMedia:
        category.seoOgMedia && !category.seoOgMedia.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(category.seoOgMedia.storageKey),
              mimeType: category.seoOgMedia.mimeType,
              altText: category.seoOgMedia.altText,
              width: category.seoOgMedia.width,
              height: category.seoOgMedia.height,
            }
          : null,
    }));
  }

  async listPublicBrands() {
    const brands = await this.prisma.brand.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      orderBy: {
        name: 'asc',
      },
      select: {
        id: true,
        name: true,
        slug: true,
        description: true,
        seoTitle: true,
        seoDescription: true,
        seoCanonicalPath: true,
        seoNoIndex: true,
        updatedAt: true,
        originCountry: {
          select: {
            id: true,
            name: true,
            slug: true,
            isoCode: true,
            isActive: true,
            deletedAt: true,
          },
        },
        _count: {
          select: {
            products: { where: publicCatalogProductWhere },
          },
        },
        image: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        heroImage: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        heroMobileImage: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        seoOgMedia: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
      },
    });

    return brands.map((brand) => ({
      id: brand.id,
      name: brand.name,
      slug: brand.slug,
      description: brand.description,
      hasProducts: brand._count.products > 0,
      seoTitle: brand.seoTitle,
      seoDescription: brand.seoDescription,
      seoCanonicalPath: brand.seoCanonicalPath,
      seoNoIndex: brand.seoNoIndex,
      ...(brand.updatedAt ? { updatedAt: brand.updatedAt.toISOString() } : {}),
      originCountry:
        brand.originCountry?.isActive && !brand.originCountry.deletedAt
          ? {
              id: brand.originCountry.id,
              name: brand.originCountry.name,
              slug: brand.originCountry.slug,
              isoCode: brand.originCountry.isoCode,
            }
          : null,
      image:
        brand.image && !brand.image.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(brand.image.storageKey),
              mimeType: brand.image.mimeType,
              altText: brand.image.altText,
              width: brand.image.width,
              height: brand.image.height,
            }
          : null,
      heroImage:
        brand.heroImage && !brand.heroImage.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(brand.heroImage.storageKey),
              mimeType: brand.heroImage.mimeType,
              altText: brand.heroImage.altText,
              width: brand.heroImage.width,
              height: brand.heroImage.height,
            }
          : null,
      heroMobileImage:
        brand.heroMobileImage && !brand.heroMobileImage.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(brand.heroMobileImage.storageKey),
              mimeType: brand.heroMobileImage.mimeType,
              altText: brand.heroMobileImage.altText,
              width: brand.heroMobileImage.width,
              height: brand.heroMobileImage.height,
            }
          : null,
      seoOgMedia:
        brand.seoOgMedia && !brand.seoOgMedia.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(brand.seoOgMedia.storageKey),
              mimeType: brand.seoOgMedia.mimeType,
              altText: brand.seoOgMedia.altText,
              width: brand.seoOgMedia.width,
              height: brand.seoOgMedia.height,
            }
          : null,
    }));
  }

  async listPublicProducts(query: PublicCatalogQueryDto) {
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 24;
    const sort = query.sort ?? PublicCatalogSort.NEWEST;
    const search = normalizeCatalogSearch(query.q ?? '') || undefined;
    const category = query.category?.trim();
    const brand = query.brand?.trim();
    const country = query.country?.trim();
    if (isCommercialCatalogSort(sort)) {
      const { items, total, totalPages, ranking } = await this.searchPublicCatalog({
        sort,
        page,
        pageSize,
        q: query.q,
        scopeCategory: category || undefined,
        scopeBrand: brand || undefined,
        scopeCountry: country || undefined,
        sizeIds: query.sizeId ? [query.sizeId] : undefined,
        minLengthMm: query.minLengthMm,
        maxLengthMm: query.maxLengthMm,
      });
      return { items, page, pageSize, total, totalPages, ranking };
    }
    const matches = await readMatchingCatalogVariants(this.prisma, query);
    if (matches?.size === 0) {
      if (search && page === 1) await this.recordCatalogSearch(search, true);
      return { items: [], page, pageSize, total: 0, totalPages: 0 };
    }
    const matchingProductIds = matches ? [...matches.keys()] : undefined;
    const categoryIds = category ? await this.resolvePublicCategoryIds(category) : undefined;

    const where = {
      ...publicCatalogProductWhere,
      ...(matchingProductIds ? { id: { in: matchingProductIds } } : {}),
      ...(categoryIds
        ? {
            categories: {
              some: {
                categoryId: {
                  in: categoryIds,
                },
              },
            },
          }
        : {}),
      ...(brand
        ? {
            brand: {
              is: {
                slug: brand,
                isActive: true,
                deletedAt: null,
              },
            },
          }
        : {}),
      ...(country
        ? {
            country: {
              is: {
                slug: country,
                isActive: true,
                deletedAt: null,
              },
            },
          }
        : {}),
    };

    const orderBy =
      sort === PublicCatalogSort.PRICE_ASC
        ? [
            {
              salePriceToman: {
                sort: 'asc' as const,
                nulls: 'last' as const,
              },
            },
            { createdAt: 'desc' as const },
            { id: 'asc' as const },
          ]
        : sort === PublicCatalogSort.PRICE_DESC
          ? [
              {
                salePriceToman: {
                  sort: 'desc' as const,
                  nulls: 'last' as const,
                },
              },
              { createdAt: 'desc' as const },
              { id: 'asc' as const },
            ]
          : sort === PublicCatalogSort.NAME_ASC
            ? [{ name: 'asc' as const }, { id: 'asc' as const }]
            : [{ createdAt: 'desc' as const }, { id: 'desc' as const }];

    const availabilityByProductId = new Map<string, number>();
    let total: number;
    let pageProductIds: string[];

    if (search) {
      const searchRows = await this.searchPublicProductIds({
        search,
        page,
        pageSize,
        sort,
        categoryIds,
        brand,
        country,
        matchingProductIds,
      });
      pageProductIds = searchRows.map(({ id }) => id);
      total = Number(searchRows[0]?.total ?? 0);
      for (const row of searchRows) {
        availabilityByProductId.set(row.id, Number(row.availableQuantity));
      }
    } else if (matches) {
      const [rows, count] = await Promise.all([
        this.prisma.product.findMany({
          where,
          orderBy,
          skip: (page - 1) * pageSize,
          take: pageSize,
          select: { id: true },
        }),
        this.prisma.product.count({ where }),
      ]);
      pageProductIds = rows.map(({ id }) => id);
      total = count;
    } else {
      const orderedProducts = await this.prisma.product.findMany({
        where,
        orderBy,
        select: {
          id: true,
          purchaseMode: true,
          sizeMode: true,
          variants: { where: { isActive: true, deletedAt: null }, select: availabilitySelect },
        },
      });
      for (const product of orderedProducts) {
        availabilityByProductId.set(
          product.id,
          productAvailableQuantity(
            product.purchaseMode,
            product.variants.map((variant) => variantAvailableQuantity(variant, product.sizeMode)),
          ),
        );
      }
      const prioritizedProductIds = [
        ...orderedProducts.filter((product) => (availabilityByProductId.get(product.id) ?? 0) > 0),
        ...orderedProducts.filter(
          (product) => (availabilityByProductId.get(product.id) ?? 0) === 0,
        ),
      ].map((product) => product.id);
      total = prioritizedProductIds.length;
      pageProductIds = prioritizedProductIds.slice((page - 1) * pageSize, page * pageSize);
    }
    const listing = await this.readPublicProductPage(
      this.prisma,
      pageProductIds,
      page,
      pageSize,
      total,
      availabilityByProductId,
      matches,
    );
    if (search && page === 1) await this.recordCatalogSearch(search, listing.total === 0);
    return listing;
  }

  async reviewWishlist(productIds: string[]) {
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, ...publicCatalogProductWhere },
      select: {
        id: true,
        slug: true,
        name: true,
        salePriceToman: true,
        compareAtPriceToman: true,
        variants: {
          where: { isActive: true, deletedAt: null },
          select: { salePriceToman: true, compareAtPriceToman: true },
        },
      },
    });
    return {
      items: products.map((product) => ({
        id: product.id,
        slug: product.slug,
        name: product.name,
        ...lowestCatalogPrice(product),
      })),
    };
  }

  async searchPublicCatalog(query: PublicCatalogFacetsQueryDto): Promise<PublicFacetedCatalogDto> {
    const search = normalizeCatalogSearch(query.q ?? '');
    const page = query.page ?? 1;
    const pageSize = query.pageSize ?? 24;
    const listing = await this.prisma.$transaction(
      async (reader) => {
        const dimensions = query.categoryDimensions
          ? await readCategoryDimensions(reader, query)
          : undefined;
        const appliedDimensions = dimensions
          ? applyCategoryDimensions(query, dimensions)
          : undefined;
        const statement = buildPublicCatalogFacetsQuery(
          appliedDimensions ? { ...query, ...appliedDimensions } : query,
          search ? publicSearchMatchesSql(search) : undefined,
          undefined,
          dimensions,
        );
        const [result] = await reader.$queryRaw<CatalogFacetPageRow[]>(statement);
        const products = await this.hydrateFacetPage(reader, result, page, pageSize);
        const requestedSort = query.sort;
        const ranking = isCommercialCatalogSort(requestedSort)
          ? {
              version: CATALOG_RANKING_VERSION,
              requestedSort,
              appliedSort:
                requestedSort === PublicCatalogSort.BEST_SELLING && !result.qualifiedSales
                  ? PublicCatalogSort.NEWEST
                  : requestedSort,
            }
          : undefined;
        if (dimensions) {
          const numericLabels = new Intl.Collator('fa', { numeric: true });
          result.facets.sizes.sort((a, b) => numericLabels.compare(a.label, b.label));
        }
        return {
          ...products,
          facets: result.facets,
          ...(ranking ? { ranking } : {}),
          ...(appliedDimensions ? { appliedDimensions } : {}),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
    if (search && page === 1 && !query.facetPreview)
      await this.recordCatalogSearch(search, listing.total === 0);
    return listing;
  }

  async campaignCollectionPromotions(reader: CatalogPricingReader, previewCampaignId?: string) {
    return (await this.promotions?.catalogPromotions(reader, undefined, previewCampaignId)) ?? [];
  }

  async searchGiftFinder(query: GiftFinderCriteria): Promise<GiftFinderRecommendationsDto> {
    const page = query.page ?? 1;
    return this.prisma.$transaction(
      async (reader) => {
        await reader.$executeRaw`SET LOCAL statement_timeout = '4s'`;
        const [result] = await reader.$queryRaw<GiftFinderPageRow[]>(
          buildGiftFinderRecommendationsQuery(query),
        );
        const listing = await this.hydrateFacetPage(
          reader,
          {
            ...result,
            invalidAttributeFilter: null,
          },
          page,
          GIFT_FINDER_PAGE_SIZE,
        );
        const byId = new Map(result.items.map((item) => [item.id, item]));
        return {
          ...listing,
          totalPages: Math.min(listing.totalPages, GIFT_FINDER_MAX_PAGE),
          suggestedBudget: result.suggestedBudget,
          items: listing.items.map((item) => {
            const { matchedPriceToman, matchedVariantId, section, match, reasons } = byId.get(
              item.id,
            )!;
            return { ...item, matchedPriceToman, matchedVariantId, section, match, reasons };
          }),
        };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead, timeout: 10_000 },
    );
  }

  async readCampaignCollection(
    reader: CatalogPricingReader & Pick<PrismaService, '$queryRaw'>,
    query: PublicCatalogFacetsQueryDto,
    selection: CampaignCollectionSelection,
    page = 1,
    pageSize = 24,
    pricing?: CampaignCollectionPricing,
  ) {
    const [result] = await reader.$queryRaw<CatalogFacetPageRow[]>(
      buildPublicCatalogFacetsQuery({ ...query, page, pageSize }, undefined, selection),
    );
    const products = await this.hydrateFacetPage(reader, result, page, pageSize || 1, pricing);
    return { ...products, facets: result.facets };
  }

  private async hydrateFacetPage(
    reader: CatalogPricingReader,
    result: Pick<CatalogFacetPageRow, 'total' | 'items' | 'invalidAttributeFilter'>,
    page: number,
    pageSize: number,
    pricing?: CampaignCollectionPricing,
  ) {
    if (result.invalidAttributeFilter) {
      throw new BadRequestException(
        'A catalog attribute filter is not supported by the current definition.',
      );
    }
    return this.readPublicProductPage(
      reader,
      result.items.map(({ id }) => id),
      page,
      pageSize,
      Number(result.total),
      new Map(result.items.map(({ id, availableQuantity }) => [id, availableQuantity])),
      new Map(
        result.items.flatMap(({ id, availableQuantity, variants }) =>
          variants.length ? [[id, { availableQuantity, variants }] as const] : [],
        ),
      ),
      new Map(result.items.map((item) => [item.id, item])),
      pricing,
    );
  }

  private async recordCatalogSearch(search: string, withoutResult: boolean): Promise<void> {
    const term = catalogSearchMetricTerm(search);
    try {
      await this.prisma.$executeRaw`
        INSERT INTO "catalog_search_daily" ("day", "term", "searches", "withoutResult")
        VALUES ((CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date, ${term}, 1, ${withoutResult ? 1 : 0}::bigint)
        ON CONFLICT ("day", "term") DO UPDATE SET
          "searches" = "catalog_search_daily"."searches" + 1,
          "withoutResult" = "catalog_search_daily"."withoutResult" + EXCLUDED."withoutResult"
      `;
    } catch {
      this.logger.warn('Could not record aggregate catalog search metrics.');
    }
  }

  private cardMedia(
    rows: readonly {
      isPrimary: boolean;
      altText: string | null;
      media: Pick<Media, 'storageKey' | 'mimeType' | 'altText' | 'width' | 'height' | 'deletedAt'>;
    }[],
  ) {
    const visible = rows.filter(({ media }) => !media.deletedAt);
    const primary = visible.find(({ isPrimary }) => isPrimary) ?? visible[0];
    const secondary = visible.find(
      ({ media }) =>
        media.storageKey !== primary?.media.storageKey && media.mimeType.startsWith('image/'),
    );
    const present = (row: NonNullable<typeof primary>) => ({
      url: this.publicMediaUrl.resolve(row.media.storageKey),
      mimeType: row.media.mimeType,
      altText: row.altText ?? row.media.altText,
      width: row.media.width,
      height: row.media.height,
    });
    const secondaryMedia = secondary && present(secondary);
    return {
      primaryMedia: primary ? present(primary) : null,
      ...(secondaryMedia?.url ? { secondaryMedia } : {}),
    };
  }

  private async readPublicProductPage(
    reader: CatalogPricingReader,
    pageProductIds: string[],
    page: number,
    pageSize: number,
    total: number,
    availabilityByProductId: ReadonlyMap<string, number>,
    matches?: ReadonlyMap<string, MatchingCatalogVariants>,
    facetPrices?: ReadonlyMap<
      string,
      Pick<CatalogFacetPageRow['items'][number], 'salePriceToman' | 'compareAtPriceToman'>
    >,
    pricing?: CampaignCollectionPricing,
  ) {
    const matchingVariantIds = facetPrices
      ? []
      : matches?.size
        ? pageProductIds.flatMap(
            (productId) => matches.get(productId)?.variants.map(({ id }) => id) ?? [],
          )
        : undefined;
    const products =
      pageProductIds.length === 0
        ? []
        : await reader.product.findMany({
            where: {
              id: {
                in: pageProductIds,
              },
            },
            select: {
              id: true,
              name: true,
              slug: true,
              shortDescription: true,
              seoCanonicalPath: true,
              seoNoIndex: true,
              updatedAt: true,
              salePriceToman: true,
              compareAtPriceToman: true,
              sizeMode: true,
              variants: {
                where: {
                  isActive: true,
                  deletedAt: null,
                  ...(matchingVariantIds ? { id: { in: matchingVariantIds } } : {}),
                },
                select: {
                  salePriceToman: true,
                  compareAtPriceToman: true,
                },
              },
              brand: {
                select: {
                  id: true,
                  name: true,
                  slug: true,
                  description: true,
                  isActive: true,
                  deletedAt: true,
                  originCountry: {
                    select: {
                      id: true,
                      name: true,
                      slug: true,
                      isoCode: true,
                      isActive: true,
                      deletedAt: true,
                    },
                  },
                  image: {
                    select: {
                      storageKey: true,
                      mimeType: true,
                      altText: true,
                      width: true,
                      height: true,
                      deletedAt: true,
                    },
                  },
                },
              },
              categories: {
                select: {
                  category: {
                    select: {
                      id: true,
                      name: true,
                      slug: true,
                      description: true,
                      parentId: true,
                      sortOrder: true,
                      isActive: true,
                      deletedAt: true,
                      image: {
                        select: {
                          storageKey: true,
                          mimeType: true,
                          altText: true,
                          width: true,
                          height: true,
                          deletedAt: true,
                        },
                      },
                      featuredImage: {
                        select: {
                          storageKey: true,
                          mimeType: true,
                          altText: true,
                          width: true,
                          height: true,
                          deletedAt: true,
                        },
                      },
                    },
                  },
                },
              },
              media: {
                orderBy: productGalleryOrder,
                select: {
                  isPrimary: true,
                  altText: true,
                  media: {
                    select: {
                      storageKey: true,
                      mimeType: true,
                      altText: true,
                      width: true,
                      height: true,
                      deletedAt: true,
                    },
                  },
                },
              },
            },
          });
    const productById = new Map(products.map((product) => [product.id, product] as const));
    const orderedPageProducts = pageProductIds.flatMap((productId) => {
      const product = productById.get(productId);

      return product ? [product] : [];
    });
    const [promotions, quotas, checkoutOffers] =
      this.promotions && orderedPageProducts.length
        ? await Promise.all([
            pricing?.campaignPromotions ??
              this.promotions.catalogPromotions(
                reader,
                pricing?.independentOffersAt,
                pricing?.previewCampaignId,
                Boolean(pricing?.independentOffersAt),
              ),
            readPublicQuotas(
              reader,
              orderedPageProducts.map(({ id }) => id),
              pricing?.independentOffersAt,
              pricing?.previewCampaignId,
              Boolean(pricing?.independentOffersAt),
            ),
            (pricing?.previewCampaignId || pricing?.campaignPromotions) && !pricing.festivalPreview
              ? undefined
              : this.promotions.catalogOfferPrices?.(
                  reader,
                  pageProductIds,
                  pricing?.independentOffersAt,
                  pricing?.festivalPreview,
                ),
          ])
        : [];

    return {
      items: orderedPageProducts.map((product) => {
        const legacyQuota = quotas?.get(product.id);
        const match = matches?.get(product.id);
        const facetPrice = facetPrices?.get(product.id);
        const availableQuantity =
          match?.availableQuantity ?? availabilityByProductId.get(product.id) ?? 0;
        const lowestPricedVariant = (product.variants ?? [])
          .map((variant) => ({
            salePriceToman: variant.salePriceToman ?? product.salePriceToman,
            compareAtPriceToman: variant.compareAtPriceToman ?? product.compareAtPriceToman,
          }))
          .filter(
            (variant): variant is { salePriceToman: number; compareAtPriceToman: number | null } =>
              variant.salePriceToman !== null,
          )
          .sort((left, right) => left.salePriceToman - right.salePriceToman)[0];
        const brand =
          product.brand?.isActive && !product.brand.deletedAt
            ? {
                id: product.brand.id,
                name: product.brand.name,
                slug: product.brand.slug,
                description: product.brand.description,
                originCountry:
                  product.brand.originCountry?.isActive && !product.brand.originCountry.deletedAt
                    ? {
                        id: product.brand.originCountry.id,
                        name: product.brand.originCountry.name,
                        slug: product.brand.originCountry.slug,
                        isoCode: product.brand.originCountry.isoCode,
                      }
                    : null,
                image:
                  product.brand.image && !product.brand.image.deletedAt
                    ? {
                        url: this.publicMediaUrl.resolve(product.brand.image.storageKey),
                        mimeType: product.brand.image.mimeType,
                        altText: product.brand.image.altText,
                        width: product.brand.image.width,
                        height: product.brand.image.height,
                      }
                    : null,
              }
            : null;

        const campaignOffer =
          availableQuantity > 0 && promotions
            ? bestPublicCatalogOffer(
                selectCatalogPromotion(
                  promotions,
                  promotionTarget(product),
                  product.salePriceToman,
                  legacyQuota?.remaining === 0 ? legacyQuota.campaignId : undefined,
                ),
                checkoutOffers?.products.get(product.id),
              )
            : null;
        const campaignQuota = catalogQuotaForOffer(
          campaignOffer,
          legacyQuota,
          checkoutOffers?.productQuotas.get(product.id),
        );
        const variantCampaignOffer =
          availableQuantity > 0 ? checkoutOffers?.variantCardOffers.get(product.id) : undefined;

        return {
          id: product.id,
          name: product.name,
          slug: product.slug,
          shortDescription: product.shortDescription,
          seoCanonicalPath: product.seoCanonicalPath,
          seoNoIndex: product.seoNoIndex,
          ...(product.updatedAt ? { updatedAt: product.updatedAt.toISOString() } : {}),
          salePriceToman: facetPrice
            ? facetPrice.salePriceToman
            : (lowestPricedVariant?.salePriceToman ?? product.salePriceToman),
          compareAtPriceToman: facetPrice
            ? facetPrice.compareAtPriceToman
            : (lowestPricedVariant?.compareAtPriceToman ?? product.compareAtPriceToman),
          defaultSalePriceToman: product.salePriceToman,
          defaultCompareAtPriceToman: product.compareAtPriceToman,
          ...(campaignQuota ? { campaignQuota } : {}),
          ...(variantCampaignOffer ? { variantCampaignOffer } : {}),
          campaignOffer,
          sizeMode: product.sizeMode,
          brand,
          categories: product.categories
            .filter(({ category }) => category.isActive && !category.deletedAt)
            .map(({ category }) => ({
              id: category.id,
              name: category.name,
              slug: category.slug,
              description: category.description,
              parentId: category.parentId,
              sortOrder: category.sortOrder,
              image:
                category.image && !category.image.deletedAt
                  ? {
                      url: this.publicMediaUrl.resolve(category.image.storageKey),
                      mimeType: category.image.mimeType,
                      altText: category.image.altText,
                      width: category.image.width,
                      height: category.image.height,
                    }
                  : null,
              featuredImage:
                category.featuredImage && !category.featuredImage.deletedAt
                  ? {
                      url: this.publicMediaUrl.resolve(category.featuredImage.storageKey),
                      mimeType: category.featuredImage.mimeType,
                      altText: category.featuredImage.altText,
                      width: category.featuredImage.width,
                      height: category.featuredImage.height,
                    }
                  : null,
            })),
          ...this.cardMedia(product.media),
          availableQuantity,
          isAvailable: availableQuantity > 0,
          ...(match ? { matchingVariants: match.variants } : {}),
        };
      }),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  listPublicSearchDiscovery(): Promise<{ popular: string[]; suggested: string[] }> {
    if (this.searchDiscoveryCache && this.searchDiscoveryCache.expiresAt > Date.now()) {
      return this.searchDiscoveryCache.result;
    }

    const result = this.readPublicSearchDiscovery().catch((error: unknown) => {
      if (this.searchDiscoveryCache?.result === result) this.searchDiscoveryCache = undefined;
      throw error;
    });
    this.searchDiscoveryCache = { expiresAt: Date.now() + 300_000, result };
    return result;
  }

  private async readPublicSearchDiscovery() {
    const rows = await this.prisma.$queryRaw<{ term: string }[]>`
      SELECT "term"
      FROM "catalog_search_daily"
      WHERE "day" BETWEEN (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date - 29
        AND (CURRENT_TIMESTAMP AT TIME ZONE 'UTC')::date
        AND "term" <> 'other'
        AND "searches" > "withoutResult"
        AND "searches" <= 20
      GROUP BY "term"
      HAVING COUNT(*) >= 3 AND SUM(LEAST("searches" - "withoutResult", 5)) >= 5
      ORDER BY SUM(LEAST("searches" - "withoutResult", 5)) DESC, "term" ASC
      LIMIT 16
    `;
    const popular = (
      await this.searchDiscoveryTermsWithResults(
        rows
          .map(({ term }) => term)
          .filter((term) => isSearchDiscoveryTerm(term) && catalogSearchMetricTerm(term) === term),
      )
    ).slice(0, 8);
    if (popular.length === 8) return { popular, suggested: [] };

    const seen = new Set(popular.map(normalizeCatalogSearch));
    const categoryTerms = (await this.listPublicCategories())
      .filter(({ hasProducts }) => hasProducts)
      .flatMap(({ name }) => {
        const term = normalizeCatalogSearch(name);
        if (!isSearchDiscoveryTerm(term) || seen.has(term)) return [];
        seen.add(term);
        return [name];
      })
      .slice(0, 16);
    const suggested = (await this.searchDiscoveryTermsWithResults(categoryTerms)).slice(
      0,
      8 - popular.length,
    );
    return { popular, suggested };
  }

  private async searchDiscoveryTermsWithResults(terms: string[]): Promise<string[]> {
    if (terms.length === 0) return [];

    const queries = terms.map(
      (term, index) => Prisma.sql`
      SELECT ${index}::int AS position
      WHERE EXISTS (WITH ${publicSearchMatchesSql(normalizeCatalogSearch(term))}
        SELECT 1 FROM search_matches)
    `,
    );
    const rows = await this.prisma.$queryRaw<{ position: number }[]>(
      Prisma.sql`SELECT position FROM (${Prisma.join(queries, ' UNION ALL ')}) AS matches ORDER BY position`,
    );
    return rows.map(({ position }) => terms[position]);
  }

  async listPublicProductSuggestions(query: string, limit = 8) {
    const search = normalizeCatalogSearch(query);
    if (search.length < 2 || !/[\p{L}\p{N}]/u.test(search)) {
      return { items: [], categories: [], brands: [] };
    }

    if (this.inFlightSuggestions >= 3) {
      throw new HttpException('Search suggestions are busy.', HttpStatus.TOO_MANY_REQUESTS);
    }
    this.inFlightSuggestions++;
    try {
      return await this.readPublicProductSuggestions(search, limit);
    } finally {
      this.inFlightSuggestions--;
    }
  }

  private async readPublicProductSuggestions(search: string, limit: number) {
    const [productsResult, categoriesResult, brandsResult] = await Promise.allSettled([
      this.prisma.$queryRaw<PublicProductSuggestionRow[]>(Prisma.sql`
        WITH ${publicSearchMatchesSql(search)},
        ranked_search AS (
          SELECT "productId", MAX(score) AS score
          FROM search_matches
          GROUP BY "productId"
        )
        SELECT product.id
        FROM ranked_search
        JOIN "products" AS product ON product.id = ranked_search."productId"
        WHERE product."status" = 'ACTIVE'
          AND product."deletedAt" IS NULL
        ORDER BY ranked_search.score DESC, product."createdAt" DESC, product.id ASC
        LIMIT ${Math.min(Math.max(limit, 1), 8)}
      `),
      this.prisma.$queryRaw<PublicNamedSuggestionRow[]>(
        publicNamedSuggestionSql(search, 'category'),
      ),
      this.prisma.$queryRaw<PublicNamedSuggestionRow[]>(publicNamedSuggestionSql(search, 'brand')),
    ]);
    if (productsResult.status === 'rejected') throw productsResult.reason;
    if (categoriesResult.status === 'rejected') throw categoriesResult.reason;
    if (brandsResult.status === 'rejected') throw brandsResult.reason;
    const { value: rows } = productsResult;
    const { value: categories } = categoriesResult;
    const { value: brands } = brandsResult;
    const productIds = rows.map(({ id }) => id);

    const products =
      productIds.length > 0
        ? await this.prisma.product.findMany({
            where: {
              id: { in: productIds },
              status: ProductStatus.ACTIVE,
              deletedAt: null,
            },
            select: {
              id: true,
              name: true,
              slug: true,
              salePriceToman: true,
              compareAtPriceToman: true,
              categories: {
                select: { category: { select: { id: true, isActive: true, deletedAt: true } } },
              },
              media: {
                orderBy: productGalleryOrder,
                select: {
                  isPrimary: true,
                  altText: true,
                  media: {
                    select: {
                      storageKey: true,
                      mimeType: true,
                      altText: true,
                      width: true,
                      height: true,
                      deletedAt: true,
                    },
                  },
                },
              },
            },
          })
        : [];
    const productById = new Map(products.map((product) => [product.id, product] as const));

    const [promotions, quotas, checkoutOffers] =
      this.promotions && productIds.length
        ? await Promise.all([
            this.promotions.catalogPromotions(this.prisma),
            readPublicQuotas(this.prisma, productIds),
            this.promotions.catalogOfferPrices?.(this.prisma, productIds),
          ])
        : [];
    const campaignOffers = new Map<
      string,
      NonNullable<ReturnType<typeof selectCatalogPromotion>>
    >();
    if (promotions) {
      for (const product of products) {
        const quota = quotas?.get(product.id);
        const offer = bestPublicCatalogOffer(
          selectCatalogPromotion(
            promotions,
            promotionTarget(product),
            product.salePriceToman,
            quota?.remaining === 0 ? quota.campaignId : undefined,
          ),
          checkoutOffers?.products.get(product.id),
        );
        if (offer) campaignOffers.set(product.id, offer);
      }
    }
    const stockProducts = campaignOffers.size
      ? await this.prisma.product.findMany({
          where: { id: { in: [...campaignOffers.keys()] }, ...publicCatalogProductWhere },
          select: {
            id: true,
            purchaseMode: true,
            sizeMode: true,
            variants: { where: { isActive: true, deletedAt: null }, select: availabilitySelect },
          },
        })
      : [];
    const availableProductIds = new Set(
      stockProducts
        .filter(
          (product) =>
            productAvailableQuantity(
              product.purchaseMode,
              product.variants.map((variant) =>
                variantAvailableQuantity(variant, product.sizeMode),
              ),
            ) > 0,
        )
        .map(({ id }) => id),
    );
    return {
      items: productIds.flatMap((productId) => {
        const product = productById.get(productId);
        if (!product) return [];
        const primaryMedia =
          product.media.find((item) => item.isPrimary && !item.media.deletedAt) ??
          product.media.find((item) => !item.media.deletedAt);

        const campaignQuota = quotas?.get(productId);
        const campaignOffer = availableProductIds.has(productId)
          ? campaignOffers.get(productId)
          : undefined;
        return [
          {
            id: product.id,
            name: product.name,
            slug: product.slug,
            salePriceToman: product.salePriceToman,
            compareAtPriceToman: product.compareAtPriceToman,
            ...(campaignQuota ? { campaignQuota } : {}),
            ...(campaignOffer ? { campaignOffer } : {}),
            primaryMedia: primaryMedia
              ? {
                  url: this.publicMediaUrl.resolve(primaryMedia.media.storageKey),
                  mimeType: primaryMedia.media.mimeType,
                  altText: primaryMedia.altText ?? primaryMedia.media.altText,
                  width: primaryMedia.media.width,
                  height: primaryMedia.media.height,
                }
              : null,
          },
        ];
      }),
      categories,
      brands,
    };
  }

  async getPublicProduct(slug: string, checkoutStockOnly = false) {
    const scope = { slug };
    return checkoutStockOnly
      ? this.prisma.$transaction((reader) => this.readProductDetail(reader, scope, true), {
          isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead,
        })
      : this.readProductDetail(this.prisma, scope, false);
  }

  getDraftStorefrontPreview(productId: string) {
    return this.prisma.$transaction(
      (reader) => this.readProductDetail(reader, { draftProductId: productId }, false),
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private async readProductDetail(
    reader: CatalogPricingReader & CatalogAttributeReader & Pick<PrismaService, '$queryRaw'>,
    scope: { slug: string } | { draftProductId: string },
    checkoutStockOnly: boolean,
  ) {
    const product = await reader.product.findFirst({
      where: {
        ...('slug' in scope
          ? { slug: scope.slug, status: ProductStatus.ACTIVE }
          : { id: scope.draftProductId, status: ProductStatus.DRAFT }),
        deletedAt: null,
      },
      select: {
        id: true,
        name: true,
        slug: true,
        shortDescription: true,
        primaryCategoryId: true,
        description: true,
        seoTitle: true,
        seoDescription: true,
        seoCanonicalPath: true,
        seoNoIndex: true,
        updatedAt: true,
        salePriceToman: true,
        compareAtPriceToman: true,
        purchaseMode: true,
        sizeMode: true,
        defaultPlatingType: true,
        brand: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            isActive: true,
            deletedAt: true,
            originCountry: {
              select: {
                id: true,
                name: true,
                slug: true,
                isoCode: true,
                isActive: true,
                deletedAt: true,
              },
            },
            image: {
              select: {
                storageKey: true,
                mimeType: true,
                altText: true,
                width: true,
                height: true,
                deletedAt: true,
              },
            },
          },
        },
        seoOgMedia: {
          select: {
            storageKey: true,
            mimeType: true,
            altText: true,
            width: true,
            height: true,
            deletedAt: true,
          },
        },
        country: {
          select: {
            id: true,
            name: true,
            slug: true,
            isoCode: true,
            isActive: true,
            deletedAt: true,
          },
        },
        categories: {
          select: {
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
                description: true,
                parentId: true,
                sortOrder: true,
                isActive: true,
                deletedAt: true,
                image: {
                  select: {
                    storageKey: true,
                    mimeType: true,
                    altText: true,
                    width: true,
                    height: true,
                    deletedAt: true,
                  },
                },
                featuredImage: {
                  select: {
                    storageKey: true,
                    mimeType: true,
                    altText: true,
                    width: true,
                    height: true,
                    deletedAt: true,
                  },
                },
              },
            },
          },
        },
        variants: {
          where: {
            isActive: true,
            deletedAt: null,
          },
          orderBy: {
            createdAt: 'asc',
          },
          select: {
            id: true,
            sku: true,
            name: true,
            weightGrams: true,
            lengthMm: true,
            salePriceToman: true,
            compareAtPriceToman: true,
            inventoryMode: true,
            platingEligible: true,
            platingOptions: {
              where: {
                isActive: true,
                platingRate: {
                  isActive: true,
                },
              },
              select: {
                platingRate: {
                  select: {
                    type: true,
                    pricePerGramToman: true,
                    leadTimeDays: true,
                  },
                },
              },
            },
            size: {
              select: {
                id: true,
                code: true,
                label: true,
                isActive: true,
                deletedAt: true,
                group: {
                  select: {
                    id: true,
                    code: true,
                    name: true,
                    selectionLabel: true,
                    cartLabel: true,
                    isActive: true,
                    deletedAt: true,
                  },
                },
              },
            },
            inventories: {
              select: {
                ...publicInventorySelect,
              },
            },
            bundleComponents: {
              select: {
                quantity: true,
                componentVariant: {
                  select: {
                    inventoryMode: true,
                    isActive: true,
                    deletedAt: true,
                    inventories: {
                      select: {
                        ...publicInventorySelect,
                      },
                    },
                  },
                },
              },
            },
          },
        },
        media: {
          orderBy: productGalleryOrder,
          select: {
            isPrimary: true,
            altText: true,
            media: {
              select: {
                storageKey: true,
                mimeType: true,
                altText: true,
                width: true,
                height: true,
                deletedAt: true,
              },
            },
          },
        },
        attributes: {
          orderBy: {
            sortOrder: 'asc',
          },
          select: {
            key: true,
            value: true,
            sortOrder: true,
          },
        },
      },
    });

    if (!product) {
      throw new NotFoundException('Product was not found.');
    }

    const checkoutStock = checkoutStockOnly
      ? await readCheckoutVariantStock(reader, product.id)
      : undefined;
    const variants = product.variants.map((variant) => {
      const availableQuantity = variantAvailableQuantity(variant, product.sizeMode);
      const weightGrams = variant.weightGrams;
      const platingOptions =
        variant.platingEligible && weightGrams
          ? variant.platingOptions
              .map(({ platingRate }) => ({
                type: platingRate.type,
                unitPriceToman: calculatePlatingPriceToman(
                  weightGrams.toString(),
                  platingRate.pricePerGramToman,
                ),
                leadTimeDays: platingRate.leadTimeDays,
              }))
              .sort((left, right) => left.type.localeCompare(right.type))
          : [];

      return {
        id: variant.id,
        sku: variant.sku,
        name: variant.name,
        weightGrams: variant.weightGrams === null ? null : Number(variant.weightGrams),
        ...(variant.lengthMm !== undefined ? { lengthMm: variant.lengthMm } : {}),
        salePriceToman: variant.salePriceToman ?? product.salePriceToman,
        compareAtPriceToman: variant.compareAtPriceToman ?? product.compareAtPriceToman,
        size:
          variant.size?.isActive &&
          !variant.size.deletedAt &&
          variant.size.group.isActive &&
          !variant.size.group.deletedAt
            ? {
                id: variant.size.id,
                code: variant.size.code,
                label: variant.size.label,
                group: {
                  id: variant.size.group.id,
                  code: variant.size.group.code,
                  name: variant.size.group.name,
                  selectionLabel: variant.size.group.selectionLabel,
                  cartLabel: variant.size.group.cartLabel,
                },
              }
            : null,
        availableQuantity,
        ...(checkoutStock ? { checkoutAvailableQuantity: checkoutStock.get(variant.id) ?? 0 } : {}),
        isAvailable: availableQuantity > 0,
        inventoryMode: variant.inventoryMode,
        platingOptions,
      };
    });
    const availableQuantity = productAvailableQuantity(
      product.purchaseMode,
      variants.map((variant) => variant.availableQuantity),
    );
    const media = product.media
      .filter((item) => !item.media.deletedAt)
      .map((item) => ({
        url: this.publicMediaUrl.resolve(item.media.storageKey),
        mimeType: item.media.mimeType,
        altText: item.altText ?? item.media.altText,
        width: item.media.width,
        height: item.media.height,
      }));
    const primaryMediaItem =
      product.media.find((item) => item.isPrimary && !item.media.deletedAt) ??
      product.media.find((item) => !item.media.deletedAt);
    const primaryCategoryId = product.categories.find(
      ({ category }) =>
        category.id === product.primaryCategoryId && category.isActive && !category.deletedAt,
    )?.category.id;
    const typedAttributes = await this.catalogAttributes?.listPublicValues(
      product.id,
      product.attributes.map(({ key }) => key),
      reader,
    );
    const [promotions, quotas, checkoutOffers] =
      'slug' in scope && this.promotions
        ? await Promise.all([
            availableQuantity > 0 ? this.promotions.catalogPromotions(reader) : undefined,
            readPublicQuotas(reader, [product.id]),
            availableQuantity > 0
              ? this.promotions.catalogOfferPrices?.(reader, [product.id])
              : undefined,
          ])
        : [];
    const legacyQuota = quotas?.get(product.id);
    const target = promotionTarget(product);

    const blockedCampaignId = legacyQuota?.remaining === 0 ? legacyQuota.campaignId : undefined;
    const campaignOffer = promotions
      ? bestPublicCatalogOffer(
          selectCatalogPromotion(promotions, target, product.salePriceToman, blockedCampaignId),
          checkoutOffers?.products.get(product.id),
        )
      : null;
    const campaignQuota = catalogQuotaForOffer(
      campaignOffer,
      legacyQuota,
      checkoutOffers?.productQuotas.get(product.id),
    );

    return {
      id: product.id,
      name: product.name,
      slug: product.slug,
      shortDescription: product.shortDescription,
      description: product.description,
      ...(primaryCategoryId ? { primaryCategoryId } : {}),
      seoTitle: product.seoTitle,
      seoDescription: product.seoDescription,
      seoCanonicalPath: product.seoCanonicalPath,
      seoNoIndex: product.seoNoIndex,
      ...(product.updatedAt ? { updatedAt: product.updatedAt.toISOString() } : {}),
      seoOgMedia:
        product.seoOgMedia && !product.seoOgMedia.deletedAt
          ? {
              url: this.publicMediaUrl.resolve(product.seoOgMedia.storageKey),
              mimeType: product.seoOgMedia.mimeType,
              altText: product.seoOgMedia.altText,
              width: product.seoOgMedia.width,
              height: product.seoOgMedia.height,
            }
          : null,
      salePriceToman: product.salePriceToman,
      compareAtPriceToman: product.compareAtPriceToman,
      ...(campaignQuota ? { campaignQuota } : {}),
      campaignOffer,
      purchaseMode: product.purchaseMode,
      sizeMode: product.sizeMode,
      defaultPlatingType: product.defaultPlatingType,
      brand:
        product.brand?.isActive && !product.brand.deletedAt
          ? {
              id: product.brand.id,
              name: product.brand.name,
              slug: product.brand.slug,
              description: product.brand.description,
              originCountry:
                product.brand.originCountry?.isActive && !product.brand.originCountry.deletedAt
                  ? {
                      id: product.brand.originCountry.id,
                      name: product.brand.originCountry.name,
                      slug: product.brand.originCountry.slug,
                      isoCode: product.brand.originCountry.isoCode,
                    }
                  : null,
              image:
                product.brand.image && !product.brand.image.deletedAt
                  ? {
                      url: this.publicMediaUrl.resolve(product.brand.image.storageKey),
                      mimeType: product.brand.image.mimeType,
                      altText: product.brand.image.altText,
                      width: product.brand.image.width,
                      height: product.brand.image.height,
                    }
                  : null,
            }
          : null,
      categories: product.categories
        .filter(({ category }) => category.isActive && !category.deletedAt)
        .map(({ category }) => ({
          id: category.id,
          name: category.name,
          slug: category.slug,
          description: category.description,
          parentId: category.parentId,
          sortOrder: category.sortOrder,
          image:
            category.image && !category.image.deletedAt
              ? {
                  url: this.publicMediaUrl.resolve(category.image.storageKey),
                  mimeType: category.image.mimeType,
                  altText: category.image.altText,
                  width: category.image.width,
                  height: category.image.height,
                }
              : null,
          featuredImage:
            category.featuredImage && !category.featuredImage.deletedAt
              ? {
                  url: this.publicMediaUrl.resolve(category.featuredImage.storageKey),
                  mimeType: category.featuredImage.mimeType,
                  altText: category.featuredImage.altText,
                  width: category.featuredImage.width,
                  height: category.featuredImage.height,
                }
              : null,
        })),
      primaryMedia: primaryMediaItem
        ? {
            url: this.publicMediaUrl.resolve(primaryMediaItem.media.storageKey),
            mimeType: primaryMediaItem.media.mimeType,
            altText: primaryMediaItem.altText ?? primaryMediaItem.media.altText,
            width: primaryMediaItem.media.width,
            height: primaryMediaItem.media.height,
          }
        : null,
      availableQuantity,
      isAvailable: availableQuantity > 0,
      country:
        product.country?.isActive && !product.country.deletedAt
          ? {
              id: product.country.id,
              name: product.country.name,
              slug: product.country.slug,
              isoCode: product.country.isoCode,
            }
          : null,
      variants: variants.map((variant) => {
        const offer =
          promotions && variant.isAvailable
            ? bestPublicCatalogOffer(
                selectCatalogPromotion(
                  promotions,
                  { ...target, variantId: variant.id },
                  variant.salePriceToman,
                  blockedCampaignId,
                ),
                checkoutOffers?.variants.get(variant.id),
              )
            : null;
        return {
          ...variant,
          campaignOffer: offer,
          campaignQuota:
            catalogQuotaForOffer(
              offer,
              legacyQuota,
              checkoutOffers?.variantQuotas.get(variant.id),
            ) ?? null,
        };
      }),
      media,
      attributes: product.attributes,
      ...(typedAttributes?.length ? { typedAttributes } : {}),
    };
  }

  async listProductRelations(productId: string) {
    await this.requireProduct(productId);
    const relations = await this.prisma.productRelation.findMany({
      where: {
        kind: 'RELATED',
        OR: [{ sourceProductId: productId }, { targetProductId: productId }],
      },
      orderBy: { createdAt: 'asc' },
      include: {
        sourceProduct: { select: { id: true, name: true, slug: true, status: true } },
        targetProduct: { select: { id: true, name: true, slug: true, status: true } },
      },
    });

    return relations.map((relation) =>
      relation.sourceProductId === productId ? relation.targetProduct : relation.sourceProduct,
    );
  }

  async updateProductRelations(productId: string, relatedProductIds: string[]) {
    return this.prisma.$transaction((transaction) =>
      this.writeProductRelations(transaction, productId, relatedProductIds, true),
    );
  }

  private async writeProductRelations(
    transaction: Prisma.TransactionClient,
    productId: string,
    relatedProductIds: string[],
    replaceExisting: boolean,
  ) {
    if (relatedProductIds.includes(productId)) {
      throw new BadRequestException('A product cannot be related to itself.');
    }

    const products = await transaction.product.findMany({
      where: { id: { in: [productId, ...relatedProductIds] }, deletedAt: null },
      select: { id: true },
    });
    if (products.length !== relatedProductIds.length + 1) {
      throw new NotFoundException('One or more products were not found.');
    }

    if (replaceExisting) {
      await transaction.productRelation.deleteMany({
        where: {
          kind: 'RELATED',
          OR: [{ sourceProductId: productId }, { targetProductId: productId }],
        },
      });
    }
    if (relatedProductIds.length > 0) {
      await transaction.productRelation.createMany({
        data: relatedProductIds.map((relatedProductId) => {
          const [sourceProductId, targetProductId] = [productId, relatedProductId].sort();
          return { sourceProductId: sourceProductId!, targetProductId: targetProductId! };
        }),
        skipDuplicates: true,
      });
    }

    return relatedProductIds;
  }

  async listProductComplements(productId: string) {
    await this.requireProduct(productId);
    const relations = await this.prisma.productRelation.findMany({
      where: { kind: 'COMPLEMENT', sourceProductId: productId, targetProduct: { deletedAt: null } },
      orderBy: [{ priority: 'asc' }, { targetProductId: 'asc' }],
      select: { targetProduct: { select: { id: true, name: true, slug: true, status: true } } },
    });
    return relations.map(({ targetProduct }) => targetProduct);
  }

  async listPublicComplements(sources: string[], excluded: string[]) {
    const matches = await readComplementCandidates(this.prisma, sources, excluded);
    const summaries = await this.publicProductSummariesByIds(matches.map(({ id }) => id));
    const byId = new Map(summaries.map((product) => [product.id, product]));
    return matches.flatMap(({ id, sourceSlug }) => {
      const product = byId.get(id);
      return product?.isAvailable ? [{ product, sourceSlug }] : [];
    });
  }

  async listPublicRelatedProducts(slug: string, requestedPage: number, requestedPageSize: number) {
    const page = Number.isSafeInteger(requestedPage) && requestedPage > 0 ? requestedPage : 1;
    const pageSize =
      Number.isSafeInteger(requestedPageSize) && requestedPageSize > 0
        ? Math.min(requestedPageSize, 24)
        : 8;
    const product = await this.prisma.product.findFirst({
      where: { slug, status: ProductStatus.ACTIVE, deletedAt: null },
      select: { id: true, salePriceToman: true },
    });
    if (!product) throw new NotFoundException('Product was not found.');

    const { ids, total } = await readRelatedProductPage(this.prisma, product, page, pageSize);
    const summaries = await this.publicProductSummariesByIds(ids);
    const byId = new Map(summaries.map((summary) => [summary.id, summary]));

    return {
      items: ids.flatMap((id) => {
        const summary = byId.get(id);
        return summary?.isAvailable ? [summary] : [];
      }),
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    };
  }

  private async publicProductSummariesByIds(productIds: string[]) {
    if (productIds.length === 0) return [];
    const products = await this.prisma.product.findMany({
      where: { id: { in: productIds }, status: ProductStatus.ACTIVE, deletedAt: null },
      select: {
        id: true,
        name: true,
        slug: true,
        shortDescription: true,
        seoCanonicalPath: true,
        seoNoIndex: true,
        updatedAt: true,
        salePriceToman: true,
        compareAtPriceToman: true,
        purchaseMode: true,
        sizeMode: true,
        brand: {
          select: {
            id: true,
            name: true,
            slug: true,
            description: true,
            isActive: true,
            deletedAt: true,
          },
        },
        categories: {
          select: {
            category: {
              select: {
                id: true,
                name: true,
                slug: true,
                description: true,
                parentId: true,
                sortOrder: true,
                isActive: true,
                deletedAt: true,
              },
            },
          },
        },
        variants: {
          where: { isActive: true, deletedAt: null },
          select: {
            salePriceToman: true,
            compareAtPriceToman: true,
            ...availabilitySelect,
          },
        },
        media: {
          orderBy: productGalleryOrder,
          select: {
            isPrimary: true,
            altText: true,
            media: {
              select: {
                storageKey: true,
                mimeType: true,
                altText: true,
                width: true,
                height: true,
                deletedAt: true,
              },
            },
          },
        },
      },
    });

    const [promotions, quotas, checkoutOffers] =
      this.promotions && products.length
        ? await Promise.all([
            this.promotions.catalogPromotions(this.prisma),
            readPublicQuotas(
              this.prisma,
              products.map(({ id }) => id),
            ),
            this.promotions.catalogOfferPrices?.(
              this.prisma,
              products.map(({ id }) => id),
            ),
          ])
        : [];
    return products.map((product) => {
      const legacyQuota = quotas?.get(product.id);
      const availableQuantity = productAvailableQuantity(
        product.purchaseMode,
        product.variants.map((variant) => variantAvailableQuantity(variant, product.sizeMode)),
      );
      const campaignOffer =
        availableQuantity > 0 && promotions
          ? bestPublicCatalogOffer(
              selectCatalogPromotion(
                promotions,
                promotionTarget(product),
                product.salePriceToman,
                legacyQuota?.remaining === 0 ? legacyQuota.campaignId : undefined,
              ),
              checkoutOffers?.products.get(product.id),
            )
          : null;
      const campaignQuota = catalogQuotaForOffer(
        campaignOffer,
        legacyQuota,
        checkoutOffers?.productQuotas.get(product.id),
      );
      const variantCampaignOffer =
        availableQuantity > 0 ? checkoutOffers?.variantCardOffers.get(product.id) : undefined;
      return {
        id: product.id,
        name: product.name,
        slug: product.slug,
        shortDescription: product.shortDescription,
        seoCanonicalPath: product.seoCanonicalPath,
        seoNoIndex: product.seoNoIndex,
        ...(product.updatedAt ? { updatedAt: product.updatedAt.toISOString() } : {}),
        ...lowestCatalogPrice(product),
        defaultSalePriceToman: product.salePriceToman,
        defaultCompareAtPriceToman: product.compareAtPriceToman,
        ...(campaignQuota ? { campaignQuota } : {}),
        ...(variantCampaignOffer ? { variantCampaignOffer } : {}),
        campaignOffer,
        sizeMode: product.sizeMode,
        brand:
          product.brand?.isActive && !product.brand.deletedAt
            ? {
                id: product.brand.id,
                name: product.brand.name,
                slug: product.brand.slug,
                description: product.brand.description,
                image: null,
                originCountry: null,
              }
            : null,
        categories: product.categories
          .filter(({ category }) => category.isActive && !category.deletedAt)
          .map(({ category }) => ({ ...category, image: null })),
        ...this.cardMedia(product.media),
        availableQuantity,
        isAvailable: availableQuantity > 0,
      };
    });
  }

  private async searchPublicProductIds(input: {
    search: string;
    page: number;
    pageSize: number;
    sort: PublicCatalogSort;
    categoryIds: string[] | undefined;
    brand: string | undefined;
    country: string | undefined;
    matchingProductIds?: string[];
  }): Promise<PublicProductSearchRow[]> {
    const categoryFilter =
      input.categoryIds === undefined
        ? Prisma.empty
        : input.categoryIds.length === 0
          ? Prisma.sql`AND FALSE`
          : Prisma.sql`
              AND EXISTS (
                SELECT 1
                FROM "product_categories" AS filter_category
                WHERE filter_category."productId" = product.id
                  AND filter_category."categoryId" IN (${Prisma.join(input.categoryIds.map((id) => Prisma.sql`${id}::uuid`))})
              )
            `;
    const brandFilter = input.brand
      ? Prisma.sql`
          AND EXISTS (
            SELECT 1
            FROM "brands" AS filter_brand
            WHERE filter_brand.id = product."brandId"
              AND filter_brand.slug = ${input.brand}
              AND filter_brand."isActive" = true
              AND filter_brand."deletedAt" IS NULL
          )
        `
      : Prisma.empty;
    const countryFilter = input.country
      ? Prisma.sql`
          AND EXISTS (
            SELECT 1
            FROM "countries" AS filter_country
            WHERE filter_country.id = product."countryId"
              AND filter_country.slug = ${input.country}
              AND filter_country."isActive" = true
              AND filter_country."deletedAt" IS NULL
          )
        `
      : Prisma.empty;
    const secondaryOrder =
      input.sort === PublicCatalogSort.PRICE_ASC
        ? Prisma.sql`"salePriceToman" ASC NULLS LAST, "createdAt" DESC, id ASC`
        : input.sort === PublicCatalogSort.PRICE_DESC
          ? Prisma.sql`"salePriceToman" DESC NULLS LAST, "createdAt" DESC, id ASC`
          : input.sort === PublicCatalogSort.NAME_ASC
            ? Prisma.sql`name ASC, id ASC`
            : Prisma.sql`"createdAt" DESC, id DESC`;
    const variantFilter = input.matchingProductIds?.length
      ? Prisma.sql`AND product.id IN (${Prisma.join(input.matchingProductIds.map((id) => Prisma.sql`${id}::uuid`))})`
      : Prisma.empty;

    return this.prisma.$queryRaw<PublicProductSearchRow[]>(Prisma.sql`
      WITH ${catalogStockCte}, ${publicSearchMatchesSql(input.search)},
      ranked_search AS (
        SELECT "productId", MAX(score) AS score
        FROM search_matches
        GROUP BY "productId"
      ),
      filtered_search AS (
        SELECT
          product.id,
          product.name,
          product."salePriceToman",
          product."createdAt",
          ranked_search.score,
          ${input.matchingProductIds ? Prisma.sql`0::bigint` : catalogProductStockSql} AS "availableQuantity"
        FROM ranked_search
        JOIN "products" AS product ON product.id = ranked_search."productId"
        WHERE product."status" = 'ACTIVE'
          AND product."deletedAt" IS NULL
          ${categoryFilter}
          ${brandFilter}
          ${countryFilter}
          ${variantFilter}
      )
      SELECT id, "availableQuantity", COUNT(*) OVER () AS total
      FROM filtered_search
      ORDER BY ${input.matchingProductIds ? Prisma.empty : Prisma.sql`("availableQuantity" > 0) DESC,`}
        score DESC, ${secondaryOrder}
      LIMIT ${input.pageSize}
      OFFSET ${(input.page - 1) * input.pageSize}
    `);
  }

  private async resolvePublicCategoryIds(slug: string): Promise<string[]> {
    const categories = await this.prisma.category.findMany({
      where: {
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
        slug: true,
        parentId: true,
      },
    });
    const root = categories.find((category) => category.slug === slug);

    if (!root) {
      return [];
    }

    const childIdsByParent = new Map<string, string[]>();

    for (const category of categories) {
      if (!category.parentId) {
        continue;
      }

      const childIds = childIdsByParent.get(category.parentId) ?? [];
      childIds.push(category.id);
      childIdsByParent.set(category.parentId, childIds);
    }

    const categoryIds: string[] = [];
    const visitedIds = new Set<string>();
    const pendingIds = [root.id];

    while (pendingIds.length > 0) {
      const categoryId = pendingIds.pop();

      if (!categoryId || visitedIds.has(categoryId)) {
        continue;
      }

      visitedIds.add(categoryId);
      categoryIds.push(categoryId);
      pendingIds.push(...(childIdsByParent.get(categoryId) ?? []));
    }

    return categoryIds;
  }

  private async requireMedia(mediaId: string): Promise<void> {
    const media = await this.prisma.media.findFirst({
      where: {
        id: mediaId,
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!media) {
      throw new NotFoundException('Media was not found.');
    }
  }

  private async requireProduct(productId: string): Promise<void> {
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null },
      select: { id: true },
    });
    if (!product) throw new NotFoundException('Product was not found.');
  }

  private async syncProductPlatingOptions(
    transaction: Prisma.TransactionClient,
    productId: string,
    types: readonly import('../../generated/prisma/enums').PlatingType[],
  ): Promise<void> {
    const rates = await transaction.platingRate.findMany({
      where: { type: { in: [...types] }, isActive: true },
      select: { id: true, type: true },
    });
    if (rates.length !== types.length) {
      throw new BadRequestException('Every selected plating type must have an active rate.');
    }
    const variants = await transaction.productVariant.findMany({
      where: { productId, deletedAt: null },
      select: { id: true },
    });
    await transaction.productVariant.updateMany({
      where: { productId, deletedAt: null },
      data: { platingEligible: types.length > 0 },
    });
    await transaction.productPlatingOption.updateMany({
      where: { variant: { productId }, isActive: true },
      data: { isActive: false },
    });
    for (const variant of variants) {
      for (const rate of rates) {
        await transaction.productPlatingOption.upsert({
          where: { variantId_platingRateId: { variantId: variant.id, platingRateId: rate.id } },
          create: { variantId: variant.id, platingRateId: rate.id, isActive: true },
          update: { isActive: true },
        });
      }
    }
  }

  private async requireSeoImage(
    transaction: Pick<PrismaService, 'media'>,
    mediaId: string,
  ): Promise<void> {
    const media = await transaction.media.findFirst({
      where: { id: mediaId, deletedAt: null, mimeType: { startsWith: 'image/' } },
      select: { id: true },
    });
    if (!media) throw new NotFoundException('SEO social image was not found.');
  }

  private async requireCountry(countryId: string): Promise<void> {
    const country = await this.prisma.country.findFirst({
      where: {
        id: countryId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!country) {
      throw new NotFoundException('Country was not found.');
    }
  }

  private async requireCategory(categoryId: string): Promise<void> {
    const category = await this.prisma.category.findFirst({
      where: {
        id: categoryId,
        isActive: true,
        deletedAt: null,
      },
      select: { id: true },
    });

    if (!category) {
      throw new NotFoundException('Parent category was not found.');
    }
  }

  private validateProductShape(dto: PreparedProduct): void {
    if (dto.variants.length === 0) {
      throw new BadRequestException('A product must have at least one variant.');
    }

    const skus = dto.variants.map(({ sku }) => sku.trim().toLocaleLowerCase('en-US'));

    if (new Set(skus).size !== skus.length) {
      throw new BadRequestException('Variant SKUs must be unique within a product.');
    }

    const purchaseMode = dto.purchaseMode ?? ProductPurchaseMode.SIMPLE;
    const variantsBySku = new Map(skus.map((sku, index) => [sku, dto.variants[index]!]));
    for (const variant of dto.variants) {
      const inventoryMode = variant.inventoryMode ?? VariantInventoryMode.OWN;
      const components = variant.components ?? [];
      if (
        purchaseMode === ProductPurchaseMode.SIMPLE &&
        inventoryMode !== VariantInventoryMode.OWN
      ) {
        throw new BadRequestException('Simple products cannot contain composite options.');
      }
      if (inventoryMode === VariantInventoryMode.OWN && components.length > 0) {
        throw new BadRequestException('Independent variants cannot contain component recipes.');
      }
      if (inventoryMode === VariantInventoryMode.COMPONENTS && components.length === 0) {
        throw new BadRequestException('Composite options require at least one component.');
      }
      if (
        new Set(components.map(({ componentSku }) => componentSku.toLowerCase())).size !==
        components.length
      ) {
        throw new BadRequestException('یک تنوع نمی‌تواند چند بار جزء همان بسته باشد.');
      }
      for (const component of components) {
        const normalizedComponentSku = component.componentSku.trim().toLocaleLowerCase('en-US');
        const target = variantsBySku.get(normalizedComponentSku);
        if (!target || normalizedComponentSku === variant.sku.trim().toLocaleLowerCase('en-US')) {
          throw new BadRequestException(
            'Composite components must reference another variant in the same product.',
          );
        }
        if ((target.inventoryMode ?? VariantInventoryMode.OWN) !== VariantInventoryMode.OWN) {
          throw new BadRequestException('Nested composite options are not supported.');
        }
      }
    }

    if (dto.sizeMode === SizeMode.SIZED) {
      if (dto.variants.some((variant) => !variant.sizeId)) {
        throw new BadRequestException('Every variant of a sized product must have a size.');
      }

      const sizeIds = dto.variants.map(({ sizeId }) => sizeId as string);

      if (new Set(sizeIds).size !== sizeIds.length) {
        throw new BadRequestException('A sized product cannot repeat the same size.');
      }
    } else if (dto.variants.some((variant) => variant.sizeId)) {
      throw new BadRequestException('Only sized products can assign sizes to variants.');
    }

    const images = dto.media ?? [];
    if (images.length > PRODUCT_MEDIA_LIMIT) {
      throw new BadRequestException(`A product can have at most ${PRODUCT_MEDIA_LIMIT} images.`);
    }
    const positions = images.flatMap(({ sortOrder }) => (sortOrder == null ? [] : [sortOrder]));
    if (
      positions.some((position) => !isNonNegativeInt32(position)) ||
      new Set(positions).size !== positions.length ||
      new Set(images.map(({ mediaId }) => mediaId.toLowerCase())).size !== images.length
    ) {
      throw new BadRequestException('شناسه و جایگاه تصاویر باید معتبر و یکتا باشند.');
    }
    const primaryMediaCount = images.filter(({ isPrimary }) => isPrimary).length;

    if (primaryMediaCount > 1) {
      throw new BadRequestException('A product can have only one primary media item.');
    }
  }

  private normalizeProductAttributes(
    attributes: readonly { key: string; value: string; sortOrder: number }[] | undefined,
  ): { key: string; value: string; sortOrder: number }[] {
    const normalized = (attributes ?? []).map((attribute) => ({
      key: attribute.key.trim().replace(/\s+/g, ' '),
      value: attribute.value.trim(),
      sortOrder: attribute.sortOrder,
    }));

    if (normalized.some(({ key, value }) => !key || !value)) {
      throw new BadRequestException('Product attribute keys and values cannot be blank.');
    }

    if (normalized.some(({ key, value }) => key.length > 100 || value.length > 500)) {
      throw new BadRequestException('Product attribute key or value exceeds its length limit.');
    }

    const normalizedKeys = normalized.map(({ key }) => key.toLocaleLowerCase('fa-IR'));
    if (new Set(normalizedKeys).size !== normalizedKeys.length) {
      throw new BadRequestException('Product attribute keys must be unique.');
    }

    const sortOrders = normalized.map(({ sortOrder }) => sortOrder);
    if (new Set(sortOrders).size !== sortOrders.length) {
      throw new BadRequestException('Product attribute display orders must be unique.');
    }

    return normalized.sort((left, right) => left.sortOrder - right.sortOrder);
  }

  private withAdminMediaUrls<
    T extends {
      media: readonly {
        media: { storageKey: string };
      }[];
      seoOgMedia?: {
        id: string;
        storageKey: string;
        mimeType: string;
        altText: string | null;
        deletedAt: Date | null;
      } | null;
    },
  >(product: T) {
    return {
      ...product,
      media: product.media.map((item) => ({
        ...item,
        url: this.publicMediaUrl.resolve(item.media.storageKey),
      })),
      ...(Object.prototype.hasOwnProperty.call(product, 'seoOgMedia')
        ? {
            seoOgMedia:
              product.seoOgMedia && !product.seoOgMedia.deletedAt
                ? {
                    id: product.seoOgMedia.id,
                    url: this.publicMediaUrl.resolve(product.seoOgMedia.storageKey),
                    mimeType: product.seoOgMedia.mimeType,
                    altText: product.seoOgMedia.altText,
                  }
                : null,
          }
        : {}),
    };
  }
}
