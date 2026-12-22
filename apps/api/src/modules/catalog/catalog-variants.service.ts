import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isNonNegativeInt32 } from '../../common/int32';
import type { Prisma } from '../../generated/prisma/client';
import {
  ProductPurchaseMode,
  ProductStatus,
  SizeMode,
  VariantInventoryMode,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { receiveInitialProductStock } from '../inventory/initial-product-stock';
import { catalogCreation, isCatalogUniqueConflict } from './catalog-creation';
import { activePublicationBaseline, preventPublicationRegression } from './catalog-publication';
import { assignCatalogSkus, generateCatalogSku } from './catalog-variant-sku';
import {
  BulkUpdateProductVariantsDto,
  type BulkUpdateProductVariantsResultDto,
} from './dto/bulk-update-product-variants.dto';
import { CreateProductVariantDto } from './dto/create-product.dto';
import { CreateSizeDto } from './dto/create-size.dto';
import { CreateSizeGroupDto } from './dto/create-size-group.dto';
import { UpdateProductVariantDto } from './dto/update-product-variant.dto';
import { UpdateSizeDto } from './dto/update-size.dto';
import { UpdateSizeGroupDto } from './dto/update-size-group.dto';

@Injectable()
export class CatalogVariantsService {
  constructor(private readonly prisma: PrismaService) {}

  async createSizeGroup(dto: CreateSizeGroupDto) {
    const data = this.normalizeSizeGroup(dto);
    try {
      return await this.prisma.sizeGroup.create({
        data: {
          ...data,
          sortOrder: dto.sortOrder ?? 0,
          isActive: dto.isActive ?? true,
        },
      });
    } catch (error) {
      this.throwSizeGroupConflict(error);
    }
  }

  listSizeGroups() {
    return this.prisma.sizeGroup.findMany({
      where: { deletedAt: null },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
  }

  async updateSizeGroup(groupId: string, dto: UpdateSizeGroupDto) {
    const normalized = this.normalizeSizeGroup(dto, true);
    try {
      return await this.prisma.$transaction(async (transaction) => {
        const group = await transaction.sizeGroup.findFirst({
          where: { id: groupId, deletedAt: null },
          select: { id: true, isActive: true },
        });
        if (!group) throw new NotFoundException('Size group was not found.');

        if (group.isActive && dto.isActive === false) {
          const activeSizeCount = await transaction.size.count({
            where: { groupId, isActive: true, deletedAt: null },
          });
          if (activeSizeCount > 0) {
            throw new ConflictException('A size group with active sizes cannot be deactivated.');
          }
        }

        return transaction.sizeGroup.update({
          where: { id: groupId },
          data: {
            ...normalized,
            sortOrder: dto.sortOrder,
            isActive: dto.isActive,
          },
        });
      });
    } catch (error) {
      this.throwSizeGroupConflict(error);
    }
  }

  async createSize(dto: CreateSizeDto) {
    const code = dto.code.trim();
    const label = dto.label.trim();
    if (!code || !label) throw new BadRequestException('Size code and label are required.');

    try {
      const group = await this.prisma.sizeGroup.findFirst({
        where: { id: dto.groupId, isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (!group) throw new NotFoundException('Size group was not found or is inactive.');

      return await this.prisma.size.create({
        data: {
          groupId: dto.groupId,
          code,
          label,
          sortOrder: dto.sortOrder ?? 0,
          isActive: dto.isActive ?? true,
        },
        include: { group: true },
      });
    } catch (error) {
      this.throwSizeConflict(error);
    }
  }

  listSizes() {
    return this.prisma.size.findMany({
      where: { deletedAt: null },
      orderBy: [{ group: { sortOrder: 'asc' } }, { sortOrder: 'asc' }, { label: 'asc' }],
      include: { group: true },
    });
  }

  async updateSize(sizeId: string, dto: UpdateSizeDto) {
    if (dto.code !== undefined && !dto.code.trim()) {
      throw new BadRequestException('Size code cannot be empty.');
    }
    if (dto.label !== undefined && !dto.label.trim()) {
      throw new BadRequestException('Size label cannot be empty.');
    }

    try {
      return await this.prisma.$transaction(async (transaction) => {
        const size = await transaction.size.findFirst({
          where: { id: sizeId, deletedAt: null },
          select: { id: true, groupId: true, isActive: true },
        });
        if (!size) throw new NotFoundException('Size was not found.');

        if (dto.groupId && dto.groupId !== size.groupId) {
          const [group, variantCount] = await Promise.all([
            transaction.sizeGroup.findFirst({
              where: { id: dto.groupId, isActive: true, deletedAt: null },
              select: { id: true },
            }),
            transaction.productVariant.count({ where: { sizeId, deletedAt: null } }),
          ]);
          if (!group) throw new NotFoundException('Size group was not found or is inactive.');
          if (variantCount > 0) {
            throw new ConflictException('A size used by product variants cannot change groups.');
          }
        }

        if (size.isActive && dto.isActive === false) {
          const activeVariantCount = await transaction.productVariant.count({
            where: { sizeId, isActive: true, deletedAt: null },
          });
          if (activeVariantCount > 0) {
            throw new ConflictException('A size used by active variants cannot be deactivated.');
          }
        }

        return transaction.size.update({
          where: { id: sizeId },
          data: {
            groupId: dto.groupId,
            code: dto.code?.trim(),
            label: dto.label?.trim(),
            sortOrder: dto.sortOrder,
            isActive: dto.isActive,
          },
          include: { group: true },
        });
      });
    } catch (error) {
      this.throwSizeConflict(error);
    }
  }

  suggestVariantSkus(count: number) {
    return {
      skus: assignCatalogSkus(
        Array.from({ length: count }, () => ({})),
        0,
      ),
    };
  }

  async createVariant(
    productId: string,
    dto: CreateProductVariantDto,
    actorUserId?: string,
    canWriteInventory = false,
  ) {
    const [initialSku] = assignCatalogSkus([dto], 0);
    const { idempotencyKey, initialInventory, ...request } = dto;
    const inventoryMode = dto.inventoryMode ?? VariantInventoryMode.OWN;
    const quantity = initialInventory?.quantity;
    const stock =
      quantity == null
        ? undefined
        : { quantity, warehouseId: initialInventory?.warehouseId?.toLowerCase() };
    if (stock) {
      if (!actorUserId || !canWriteInventory) {
        throw new ForbiddenException('ثبت موجودی اولیه به مجوز ویرایش انبار نیاز دارد.');
      }
      if (!idempotencyKey)
        throw new BadRequestException('برای ثبت موجودی اولیه، کلید یکتای درخواست ثبت لازم است.');
      if (inventoryMode !== VariantInventoryMode.OWN) {
        throw new BadRequestException('موجودی گزینهٔ ترکیبی از اجزای آن محاسبه می‌شود.');
      }
      if (!isNonNegativeInt32(stock.quantity)) {
        throw new BadRequestException('تعداد موجودی اولیه باید عدد صحیح نامنفی باشد.');
      }
    }
    try {
      const options = {
        actorId: actorUserId,
        scope: `variant:${productId.toLowerCase()}`,
        key: idempotencyKey,
        input: stock ? { ...request, initialInventory: stock } : request,
        skus: [dto.sku],
      };
      return await catalogCreation(this.prisma, options, async (transaction, attempt) => {
        const sku = attempt === 0 ? initialSku : (dto.sku?.trim() ?? generateCatalogSku());
        const product = await transaction.product.findFirst({
          where: { id: productId, deletedAt: null },
          select: {
            id: true,
            sizeMode: true,
            purchaseMode: true,
            status: true,
            salePriceToman: true,
            compareAtPriceToman: true,
          },
        });
        if (!product) throw new NotFoundException('Product was not found.');

        this.validateInventoryMode(product.purchaseMode, inventoryMode, dto.components);
        if (
          product.status === ProductStatus.ACTIVE &&
          dto.isActive !== false &&
          inventoryMode === VariantInventoryMode.OWN &&
          !stock
        ) {
          throw new BadRequestException(
            'برای تنوع مستقل محصول منتشرشده، موجودی اولیه را مشخص کنید. صفر مجاز است.',
          );
        }

        await this.validateSizeAssignment(
          transaction,
          product.id,
          product.sizeMode,
          dto.sizeId ?? null,
        );
        this.validateVariantPrice(
          dto.salePriceToman ?? product.salePriceToman,
          dto.compareAtPriceToman ?? product.compareAtPriceToman,
        );
        const baseline =
          product.status === ProductStatus.ACTIVE && dto.isActive !== false
            ? await activePublicationBaseline(transaction, productId, product.status)
            : null;

        const variant = await transaction.productVariant.create({
          data: {
            productId,
            sku,
            name: dto.name?.trim(),
            sizeId: dto.sizeId,
            weightGrams: dto.weightGrams,
            lengthMm: dto.lengthMm,
            salePriceToman: dto.salePriceToman,
            compareAtPriceToman: dto.compareAtPriceToman,
            isActive: dto.isActive ?? true,
            inventoryMode,
          },
          include: { size: { include: { group: true } } },
        });

        if (inventoryMode === VariantInventoryMode.OWN) {
          if (stock && actorUserId) {
            await receiveInitialProductStock(
              transaction,
              { type: 'VARIANT_CREATION', id: variant.id },
              actorUserId,
              [{ ...stock, variantId: variant.id }],
            );
          }
          await preventPublicationRegression(transaction, productId, baseline);
          return { ...variant, bundleComponents: [] };
        }

        const components = await this.resolveComponents(
          transaction,
          productId,
          dto.components ?? [],
          variant.id,
        );
        await transaction.productVariantComponent.createMany({
          data: components.map((component) => ({
            bundleVariantId: variant.id,
            componentVariantId: component.id,
            quantity: component.quantity,
          })),
        });

        await preventPublicationRegression(transaction, productId, baseline);
        return transaction.productVariant.findUniqueOrThrow({
          where: { id: variant.id },
          include: {
            size: { include: { group: true } },
            bundleComponents: { include: { componentVariant: true } },
          },
        });
      });
    } catch (error) {
      this.throwVariantConflict(error);
    }
  }

  async bulkUpdateVariants(
    productId: string,
    { rows }: BulkUpdateProductVariantsDto,
  ): Promise<BulkUpdateProductVariantsResultDto> {
    const ids = rows.map(({ variantId }) => variantId.toLowerCase());
    if (!ids.length || new Set(ids).size !== ids.length) {
      throw new BadRequestException('هر تنوع فقط یک بار در درخواست گروهی مجاز است.');
    }

    return this.variantWrite(async (transaction) => {
      const product = await transaction.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { salePriceToman: true, compareAtPriceToman: true, status: true },
      });
      if (!product) throw new NotFoundException('محصول پیدا نشد.');

      const variants = await transaction.productVariant.findMany({
        where: { productId, id: { in: ids }, deletedAt: null },
        select: {
          id: true,
          sku: true,
          updatedAt: true,
          lengthMm: true,
          weightGrams: true,
          salePriceToman: true,
          compareAtPriceToman: true,
        },
      });
      if (variants.length !== ids.length) {
        throw new NotFoundException('یک یا چند تنوع در این محصول پیدا نشد.');
      }
      const byId = new Map(variants.map((variant) => [variant.id, variant]));
      const changes = rows.map(({ variantId, expectedUpdatedAt, ...fields }) => {
        const variant = byId.get(variantId.toLowerCase())!;
        if (new Date(expectedUpdatedAt).getTime() !== variant.updatedAt.getTime()) {
          throw new ConflictException(`تنوع «${variant.sku}» تغییر کرده است. صفحه را تازه کنید.`);
        }
        if (fields.salePriceToman !== undefined || fields.compareAtPriceToman !== undefined) {
          try {
            this.validateVariantPrice(
              fields.salePriceToman ?? variant.salePriceToman ?? product.salePriceToman,
              fields.compareAtPriceToman ??
                variant.compareAtPriceToman ??
                product.compareAtPriceToman,
            );
          } catch (error) {
            if (!(error instanceof BadRequestException)) throw error;
            throw new BadRequestException(
              `قیمت فروش یا قیمت قبل از تخفیف تنوع «${variant.sku}» معتبر نیست.`,
            );
          }
        }
        const data = Object.fromEntries(
          Object.entries(fields).filter(([key, value]) => {
            const previous = variant[key as keyof typeof fields];
            return value !== undefined && value !== (previous === null ? null : Number(previous));
          }),
        );
        return { variant, data };
      });

      const baseline =
        product.status === ProductStatus.ACTIVE &&
        changes.some(({ data }) => Object.keys(data).length > 0)
          ? await activePublicationBaseline(transaction, productId, product.status)
          : null;
      const updatedVariantIds: string[] = [];
      for (const { variant, data } of changes) {
        if (!Object.keys(data).length) continue;
        const result = await transaction.productVariant.updateMany({
          where: { id: variant.id, productId, deletedAt: null, updatedAt: variant.updatedAt },
          data: {
            ...data,
            updatedAt: new Date(Math.max(Date.now(), variant.updatedAt.getTime() + 1)),
          },
        });
        if (result.count !== 1) {
          throw new ConflictException(`تنوع «${variant.sku}» تغییر کرده است. صفحه را تازه کنید.`);
        }
        updatedVariantIds.push(variant.id);
      }
      await preventPublicationRegression(transaction, productId, baseline);
      return { updatedVariantIds };
    });
  }

  async updateVariant(productId: string, variantId: string, dto: UpdateProductVariantDto) {
    if (dto.sku !== undefined && !dto.sku.trim()) {
      throw new BadRequestException('SKU cannot be empty.');
    }

    try {
      return await this.variantWrite(async (transaction) => {
        const variant = await transaction.productVariant.findFirst({
          where: { id: variantId, productId, deletedAt: null },
          select: {
            id: true,
            sku: true,
            sizeId: true,
            salePriceToman: true,
            compareAtPriceToman: true,
            isActive: true,
            inventoryMode: true,
            bundleComponents: {
              select: {
                quantity: true,
                componentVariant: { select: { id: true, sku: true } },
              },
            },
            componentOf: {
              select: {
                bundleVariantId: true,
                bundleVariant: { select: { isActive: true, deletedAt: true } },
              },
            },
            _count: { select: { orderItems: true } },
            product: {
              select: {
                id: true,
                sizeMode: true,
                purchaseMode: true,
                status: true,
                salePriceToman: true,
                compareAtPriceToman: true,
              },
            },
          },
        });
        if (!variant) throw new NotFoundException('Product variant was not found.');

        const currentInventoryMode = variant.inventoryMode ?? VariantInventoryMode.OWN;
        const currentComponents = variant.bundleComponents ?? [];
        const nextInventoryMode = dto.inventoryMode ?? currentInventoryMode;
        const requestedComponents =
          dto.components === undefined
            ? currentComponents.map((component) => ({
                componentSku: component.componentVariant.sku,
                quantity: component.quantity,
              }))
            : dto.components;
        this.validateInventoryMode(
          variant.product.purchaseMode ?? ProductPurchaseMode.SIMPLE,
          nextInventoryMode,
          requestedComponents,
        );

        const identityChanged =
          (dto.sku !== undefined && dto.sku.trim() !== variant.sku) ||
          (dto.sizeId !== undefined && dto.sizeId !== variant.sizeId);
        if (identityChanged) {
          if ((variant._count?.orderItems ?? 0) > 0 || variant.componentOf.length > 0) {
            throw new ConflictException(
              'SKU یا سایز تنوعِ دارای سفارش یا وابستگی ترکیبی قابل تغییر نیست.',
            );
          }
          const stock = await transaction.inventory.findFirst({
            where: {
              variantId,
              OR: [
                { onHand: { not: 0 } },
                { reserved: { not: 0 } },
                { dedicatedLots: { some: { quantity: { gt: 0 } } } },
              ],
            },
            select: { variantId: true },
          });
          if (stock)
            throw new ConflictException('SKU یا سایز تنوعِ دارای موجودی یا رزرو قابل تغییر نیست.');
        }

        const recipeChanged =
          nextInventoryMode !== currentInventoryMode || dto.components !== undefined;
        if (recipeChanged && (variant._count?.orderItems ?? 0) > 0) {
          throw new ConflictException(
            'A variant used by an order cannot change its inventory recipe.',
          );
        }
        if (
          (variant.componentOf ?? []).length > 0 &&
          nextInventoryMode !== VariantInventoryMode.OWN
        ) {
          throw new ConflictException(
            'A variant used as a component must keep independent inventory.',
          );
        }
        if (
          currentInventoryMode === VariantInventoryMode.OWN &&
          nextInventoryMode === VariantInventoryMode.COMPONENTS
        ) {
          const inventory = await transaction.inventory.findFirst({
            where: {
              variantId,
              OR: [
                { onHand: { not: 0 } },
                { reserved: { not: 0 } },
                { dedicatedLots: { some: { quantity: { gt: 0 } } } },
              ],
            },
            select: { variantId: true },
          });
          if (inventory) {
            throw new ConflictException(
              'Clear direct stock before converting a variant to a composite option.',
            );
          }
        }

        const sizeId = dto.sizeId === undefined ? variant.sizeId : dto.sizeId;
        await this.validateSizeAssignment(
          transaction,
          variant.product.id,
          variant.product.sizeMode,
          sizeId,
          variant.id,
        );
        const salePriceToman =
          dto.salePriceToman === undefined ? variant.salePriceToman : dto.salePriceToman;
        const compareAtPriceToman =
          dto.compareAtPriceToman === undefined
            ? variant.compareAtPriceToman
            : dto.compareAtPriceToman;
        this.validateVariantPrice(
          salePriceToman ?? variant.product.salePriceToman,
          compareAtPriceToman ?? variant.product.compareAtPriceToman,
        );

        if (
          variant.isActive &&
          dto.isActive === false &&
          variant.product.status === ProductStatus.ACTIVE
        ) {
          const otherActiveVariants = await transaction.productVariant.count({
            where: {
              productId,
              id: { not: variantId },
              isActive: true,
              deletedAt: null,
            },
          });
          if (otherActiveVariants === 0) {
            throw new ConflictException(
              'A published product must keep at least one active variant.',
            );
          }
        }
        if (variant.isActive && dto.isActive === false) {
          if (
            variant.componentOf.some(
              ({ bundleVariant }) => bundleVariant.isActive && !bundleVariant.deletedAt,
            )
          ) {
            throw new ConflictException('جزء یک بستهٔ فعال را نمی‌توان غیرفعال کرد.');
          }
          const reservation = await transaction.inventory.findFirst({
            where: { variantId, reserved: { gt: 0 } },
            select: { variantId: true },
          });
          if (reservation) throw new ConflictException('تنوعِ دارای رزرو را نمی‌توان غیرفعال کرد.');
        }

        const affectsPublication = Object.keys(dto).some((key) => key !== 'name');
        const baseline =
          affectsPublication && variant.product.status === ProductStatus.ACTIVE
            ? await activePublicationBaseline(transaction, productId, variant.product.status)
            : null;
        const updated = await transaction.productVariant.update({
          where: { id: variantId },
          data: {
            sku: dto.sku?.trim(),
            name: dto.name === undefined ? undefined : dto.name?.trim() || null,
            sizeId: dto.sizeId,
            weightGrams: dto.weightGrams,
            lengthMm: dto.lengthMm,
            salePriceToman: dto.salePriceToman,
            compareAtPriceToman: dto.compareAtPriceToman,
            isActive: dto.isActive,
            inventoryMode: dto.inventoryMode,
          },
          include: { size: { include: { group: true } } },
        });

        if (!recipeChanged) {
          await preventPublicationRegression(transaction, productId, baseline);
          return { ...updated, bundleComponents: currentComponents };
        }

        const components =
          nextInventoryMode === VariantInventoryMode.COMPONENTS
            ? await this.resolveComponents(transaction, productId, requestedComponents, variantId)
            : [];
        await transaction.productVariantComponent.deleteMany({
          where: { bundleVariantId: variantId },
        });
        if (components.length > 0) {
          await transaction.productVariantComponent.createMany({
            data: components.map((component) => ({
              bundleVariantId: variantId,
              componentVariantId: component.id,
              quantity: component.quantity,
            })),
          });
        }

        await preventPublicationRegression(transaction, productId, baseline);
        return transaction.productVariant.findUniqueOrThrow({
          where: { id: variantId },
          include: {
            size: { include: { group: true } },
            bundleComponents: { include: { componentVariant: true } },
          },
        });
      });
    } catch (error) {
      if (dto.sku !== undefined && isCatalogUniqueConflict(error, 'sku')) {
        throw new ConflictException(`SKU «${dto.sku.trim()}» قبلاً ثبت شده است.`);
      }
      this.throwVariantConflict(error);
    }
  }

  private async variantWrite<T>(
    work: (transaction: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    try {
      return await this.prisma.$transaction(work, { isolationLevel: 'Serializable' });
    } catch (error) {
      if (typeof error === 'object' && error && 'code' in error && error.code === 'P2034') {
        throw new ConflictException('تنوع‌ها هم‌زمان تغییر کردند. صفحه را تازه کنید.');
      }
      throw error;
    }
  }

  private async validateSizeAssignment(
    transaction: Pick<PrismaService, 'size' | 'productVariant'>,
    productId: string,
    sizeMode: SizeMode,
    sizeId: string | null,
    ignoredVariantId?: string,
  ) {
    if (sizeMode === SizeMode.SIZED && !sizeId) {
      throw new BadRequestException('Sized products require a size for every variant.');
    }
    if (sizeMode !== SizeMode.SIZED && sizeId) {
      throw new BadRequestException('Only sized products can assign sizes to variants.');
    }
    if (!sizeId) return;

    const size = await transaction.size.findFirst({
      where: {
        id: sizeId,
        isActive: true,
        deletedAt: null,
        group: { isActive: true, deletedAt: null },
      },
      select: { id: true, groupId: true },
    });
    if (!size) throw new NotFoundException('Size was not found or is inactive.');

    const existingVariant = await transaction.productVariant.findFirst({
      where: {
        productId,
        id: ignoredVariantId ? { not: ignoredVariantId } : undefined,
        sizeId: { not: null },
        deletedAt: null,
      },
      select: { size: { select: { groupId: true } } },
    });
    if (existingVariant?.size && existingVariant.size.groupId !== size.groupId) {
      throw new BadRequestException('All sized variants of a product must use one size group.');
    }
  }

  private validateVariantPrice(salePriceToman: number | null, compareAtPriceToman: number | null) {
    if (salePriceToman === null) {
      throw new BadRequestException('A variant or its product must have a sale price.');
    }
    if (compareAtPriceToman !== null && compareAtPriceToman <= salePriceToman) {
      throw new BadRequestException('Variant compare price must be greater than its sale price.');
    }
  }

  private validateInventoryMode(
    purchaseMode: ProductPurchaseMode,
    inventoryMode: VariantInventoryMode,
    components: readonly { componentSku: string; quantity: number }[] | undefined,
  ) {
    const recipe = components ?? [];
    if (
      purchaseMode === ProductPurchaseMode.SIMPLE &&
      inventoryMode === VariantInventoryMode.COMPONENTS
    ) {
      throw new BadRequestException(
        'Enable composite purchase mode before adding a composite option.',
      );
    }
    if (inventoryMode === VariantInventoryMode.OWN && recipe.length > 0) {
      throw new BadRequestException('Independent variants cannot contain component recipes.');
    }
    if (inventoryMode === VariantInventoryMode.COMPONENTS && recipe.length === 0) {
      throw new BadRequestException('Composite options require at least one component.');
    }
  }

  private async resolveComponents(
    transaction: Prisma.TransactionClient,
    productId: string,
    recipe: readonly { componentSku: string; quantity: number }[],
    bundleVariantId: string,
  ) {
    const normalized = recipe.map((component) => ({
      sku: component.componentSku.trim(),
      normalizedSku: component.componentSku.trim().toLocaleLowerCase('en-US'),
      quantity: component.quantity,
    }));
    if (
      normalized.some(
        (component) =>
          !component.sku || !Number.isSafeInteger(component.quantity) || component.quantity < 1,
      ) ||
      new Set(normalized.map((component) => component.normalizedSku)).size !== normalized.length
    ) {
      throw new BadRequestException('Composite component recipe is invalid.');
    }

    const variants = await transaction.productVariant.findMany({
      where: {
        productId,
        sku: { in: normalized.map((component) => component.sku), mode: 'insensitive' },
        isActive: true,
        deletedAt: null,
      },
      select: { id: true, sku: true, inventoryMode: true },
    });
    if (variants.length !== normalized.length) {
      throw new BadRequestException(
        'Every composite component must be an active variant of the same product.',
      );
    }

    const bySku = new Map(
      variants.map((variant) => [variant.sku.trim().toLocaleLowerCase('en-US'), variant]),
    );
    return normalized.map((component) => {
      const variant = bySku.get(component.normalizedSku);
      if (!variant || variant.id === bundleVariantId) {
        throw new BadRequestException(
          'Composite components must reference another variant in the same product.',
        );
      }
      if ((variant.inventoryMode ?? VariantInventoryMode.OWN) !== VariantInventoryMode.OWN) {
        throw new BadRequestException('Nested composite options are not supported.');
      }
      return { id: variant.id, quantity: component.quantity };
    });
  }

  private normalizeSizeGroup(dto: CreateSizeGroupDto): {
    code: string;
    name: string;
    selectionLabel: string;
    cartLabel: string;
  };
  private normalizeSizeGroup(
    dto: UpdateSizeGroupDto,
    partial: true,
  ): {
    code?: string;
    name?: string;
    selectionLabel?: string;
    cartLabel?: string;
  };
  private normalizeSizeGroup(dto: CreateSizeGroupDto | UpdateSizeGroupDto, partial = false) {
    const normalize = (value: string | undefined, field: string) => {
      if (value === undefined && partial) return undefined;
      const normalized = value?.trim();
      if (!normalized) throw new BadRequestException(`${field} is required.`);
      return normalized;
    };
    return {
      code: normalize(dto.code, 'Size group code')?.toUpperCase(),
      name: normalize(dto.name, 'Size group name'),
      selectionLabel: normalize(dto.selectionLabel, 'Size group selection label'),
      cartLabel: normalize(dto.cartLabel, 'Size group cart label'),
    };
  }

  private throwSizeGroupConflict(error: unknown): never {
    if (this.isUniqueConstraintError(error)) {
      throw new ConflictException('A size group with this code already exists.');
    }
    throw error;
  }

  private throwSizeConflict(error: unknown): never {
    if (this.isUniqueConstraintError(error)) {
      throw new ConflictException('A size with this code already exists.');
    }
    throw error;
  }

  private throwVariantConflict(error: unknown): never {
    if (this.isUniqueConstraintError(error)) {
      throw new ConflictException('SKU or product size is already assigned to another variant.');
    }
    throw error;
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }
}
