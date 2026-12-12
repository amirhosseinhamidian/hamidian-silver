import { BadRequestException, Injectable } from '@nestjs/common';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { isNonNegativeInt32, isSignedInt32 } from '../../common/int32';
import type { Prisma } from '../../generated/prisma/client';
import {
  InventoryMovementType,
  ProductStatus,
  VariantInventoryMode,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { catalogCreation } from '../catalog/catalog-creation';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { BulkSetStockDto } from './dto/bulk-set-stock.dto';
import { CreateWarehouseDto } from './dto/create-warehouse.dto';
import { InventoryCatalogQueryDto } from './dto/inventory-catalog-query.dto';
import { ListInventoryQueryDto } from './dto/list-inventory-query.dto';
import { SetLowStockThresholdDto } from './dto/set-low-stock-threshold.dto';
import { UpdateWarehouseDto } from './dto/update-warehouse.dto';

type InventorySnapshot = {
  id: string;
  warehouseId: string;
  variantId: string;
  onHand: number;
  reserved: number;
  lowStockThreshold: number;
};

@Injectable()
export class InventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl: PublicMediaUrlService,
  ) {}

  async createWarehouse(dto: CreateWarehouseDto) {
    const code = dto.code.trim();
    const name = dto.name.trim();

    if (!code || !name) {
      throw new DomainException(
        ErrorCode.INVENTORY_STATE_CHANGED,
        'Warehouse code and name are required.',
      );
    }

    if (dto.isDefault && dto.isActive === false) {
      throw new DomainException(
        ErrorCode.INVENTORY_STATE_CHANGED,
        'The default warehouse must be active.',
      );
    }

    try {
      if (!dto.isDefault) {
        return await this.prisma.warehouse.create({
          data: {
            code,
            name,
            isDefault: false,
            isActive: dto.isActive ?? true,
          },
        });
      }

      return await this.prisma.$transaction(async (transaction) => {
        await transaction.warehouse.updateMany({
          where: {
            isDefault: true,
            deletedAt: null,
          },
          data: {
            isDefault: false,
          },
        });

        return transaction.warehouse.create({
          data: {
            code,
            name,
            isDefault: true,
            isActive: dto.isActive ?? true,
          },
        });
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        throw new DomainException(
          ErrorCode.INVENTORY_STATE_CHANGED,
          'Another warehouse already uses this code.',
        );
      }
      throw error;
    }
  }

  listWarehouses() {
    return this.prisma.warehouse.findMany({
      where: {
        deletedAt: null,
      },
      orderBy: [{ isDefault: 'desc' }, { name: 'asc' }],
    });
  }

  async updateWarehouse(warehouseId: string, dto: UpdateWarehouseDto) {
    const code = dto.code?.trim();
    const name = dto.name?.trim();

    if (code === '' || name === '') {
      throw new DomainException(
        ErrorCode.INVENTORY_STATE_CHANGED,
        'Warehouse code and name are required.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const current = await transaction.warehouse.findFirst({
        where: { id: warehouseId, deletedAt: null },
        select: { id: true, isDefault: true, isActive: true },
      });

      if (!current) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Warehouse was not found.');
      }

      const nextDefault = dto.isDefault ?? current.isDefault;
      const nextActive = dto.isActive ?? current.isActive;

      if (current.isDefault && dto.isDefault === false) {
        throw new DomainException(
          ErrorCode.INVENTORY_STATE_CHANGED,
          'Select another default warehouse before removing this default.',
        );
      }

      if (nextDefault && !nextActive) {
        throw new DomainException(
          ErrorCode.INVENTORY_STATE_CHANGED,
          'The default warehouse must be active.',
        );
      }

      if (dto.isDefault === true) {
        await transaction.warehouse.updateMany({
          where: { id: { not: warehouseId }, isDefault: true, deletedAt: null },
          data: { isDefault: false },
        });
      }

      try {
        return await transaction.warehouse.update({
          where: { id: warehouseId },
          data: {
            ...(code !== undefined ? { code } : {}),
            ...(name !== undefined ? { name } : {}),
            ...(dto.isDefault !== undefined ? { isDefault: dto.isDefault } : {}),
            ...(dto.isActive !== undefined ? { isActive: dto.isActive } : {}),
          },
        });
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new DomainException(
            ErrorCode.INVENTORY_STATE_CHANGED,
            'Another warehouse already uses this code.',
          );
        }
        throw error;
      }
    });
  }

  async adjustStock(dto: AdjustStockDto, actorUserId: string) {
    if (!isSignedInt32(dto.onHandDelta) || dto.onHandDelta === 0) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Stock adjustment exceeds the supported range.',
      );
    }

    const { idempotencyKey, expected } = dto;
    if (!idempotencyKey && !expected) {
      return this.prisma.$transaction((transaction) =>
        this.applyStockAdjustment(transaction, dto, actorUserId),
      );
    }
    const reason = dto.reason?.trim();
    if (!idempotencyKey || !expected || !reason) {
      throw new BadRequestException('برای اصلاح موجودی، دلیل، نسخهٔ فعلی و کلید درخواست لازم است.');
    }
    const input = {
      warehouseId: dto.warehouseId.toLowerCase(),
      variantId: dto.variantId.toLowerCase(),
      onHandDelta: dto.onHandDelta,
      reason,
      expected: {
        ...expected,
        updatedAt: expected.updatedAt === null ? null : new Date(expected.updatedAt).toISOString(),
      },
    };
    return catalogCreation<ReturnType<InventoryService['toStockView']>>(
      this.prisma,
      {
        actorId: actorUserId,
        scope: `stock-adjust:${input.variantId}`,
        key: idempotencyKey,
        input,
        skus: [],
        onReplay: (stock) =>
          attachHumanAuditEvent(stock, {
            title: 'نتیجهٔ ثبت قبلی اصلاح موجودی بازگردانده شد.',
            operationType: 'STOCK_ADJUSTMENT',
            entityName: null,
            changes: [],
          }),
      },
      (transaction) =>
        this.applyStockAdjustment(transaction, { ...input, idempotencyKey }, actorUserId),
    );
  }

  private async applyStockAdjustment(
    transaction: Prisma.TransactionClient,
    dto: AdjustStockDto,
    actorUserId: string,
  ) {
    if (dto.expected) {
      // Keep the warehouse active and the variant independent until the adjustment commits.
      await transaction.$queryRaw`SELECT id FROM warehouses WHERE id = ${dto.warehouseId}::uuid FOR SHARE`;
      await transaction.$queryRaw`SELECT id FROM product_variants WHERE id = ${dto.variantId}::uuid FOR SHARE`;
    }
    const warehouse = await transaction.warehouse.findFirst({
      where: {
        id: dto.warehouseId,
        isActive: true,
        deletedAt: null,
      },
      select: {
        id: true,
      },
    });

    if (!warehouse) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Warehouse was not found.');
    }

    const variant = await transaction.productVariant.findFirst({
      where: {
        id: dto.variantId,
        isActive: true,
        deletedAt: null,
        product: {
          deletedAt: null,
          ...(dto.expected ? { status: { not: ProductStatus.ARCHIVED } } : {}),
        },
      },
      select: {
        id: true,
        sku: true,
        inventoryMode: true,
      },
    });

    if (!variant) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Product variant was not found.');
    }
    if (variant.inventoryMode === VariantInventoryMode.COMPONENTS) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Composite options derive stock from their components and cannot be adjusted directly.',
      );
    }

    const current = await transaction.inventory.findUnique({
      where: {
        warehouseId_variantId: {
          warehouseId: dto.warehouseId,
          variantId: dto.variantId,
        },
      },
    });

    if (
      dto.expected &&
      (dto.expected.onHand !== (current?.onHand ?? 0) ||
        dto.expected.reserved !== (current?.reserved ?? 0) ||
        (dto.expected.updatedAt === null ? null : Date.parse(dto.expected.updatedAt)) !==
          (current?.updatedAt.getTime() ?? null))
    ) {
      throw new DomainException(
        ErrorCode.INVENTORY_STATE_CHANGED,
        'موجودی یا رزرو تغییر کرده است. مقدار تازه را بازبینی کنید.',
      );
    }

    if (!current && dto.onHandDelta < 0) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Stock cannot be reduced below zero.',
      );
    }

    const nextOnHand = (current?.onHand ?? 0) + dto.onHandDelta;
    const reserved = current?.reserved ?? 0;

    if (!isNonNegativeInt32(nextOnHand)) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Stock quantity exceeds the supported range.',
      );
    }

    if (nextOnHand < reserved) {
      throw new DomainException(
        ErrorCode.INVENTORY_RESERVATION_FAILED,
        'On-hand stock cannot be lower than reserved stock.',
      );
    }

    let inventory: InventorySnapshot;

    if (current) {
      const updated = await transaction.inventory.updateMany({
        where: {
          id: current.id,
          onHand: current.onHand,
          reserved: current.reserved,
          ...(dto.expected ? { updatedAt: current.updatedAt } : {}),
        },
        data: {
          onHand: nextOnHand,
        },
      });

      if (updated.count !== 1) {
        throw new DomainException(
          ErrorCode.INVENTORY_STATE_CHANGED,
          'Inventory changed while adjusting stock; reload and retry.',
        );
      }

      inventory = await transaction.inventory.findUniqueOrThrow({
        where: {
          id: current.id,
        },
      });
    } else {
      try {
        inventory = await transaction.inventory.create({
          data: {
            warehouseId: dto.warehouseId,
            variantId: dto.variantId,
            onHand: nextOnHand,
          },
        });
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new DomainException(
            ErrorCode.INVENTORY_STATE_CHANGED,
            'Inventory was created concurrently; reload and retry the adjustment.',
          );
        }

        throw error;
      }
    }

    await transaction.inventoryMovement.create({
      data: {
        inventoryId: inventory.id,
        actorUserId,
        type: InventoryMovementType.ADJUSTMENT,
        onHandDelta: dto.onHandDelta,
        reservedDelta: 0,
        onHandAfter: inventory.onHand,
        reservedAfter: inventory.reserved,
        reason: dto.reason,
        ...(dto.idempotencyKey
          ? {
              referenceType: 'PRODUCT_STOCK_ADJUSTMENT',
              referenceId: dto.idempotencyKey,
            }
          : {}),
      },
    });

    const stock = this.toStockView(inventory);
    const direction = dto.onHandDelta > 0 ? 'افزایش' : 'کاهش';
    return attachHumanAuditEvent(stock, {
      title: `موجودی SKU ${variant.sku} به تعداد ${Math.abs(dto.onHandDelta)} ${direction} یافت.`,
      operationType: 'STOCK_ADJUSTMENT',
      entityName: variant.sku,
      changes: [
        {
          field: 'onHand',
          label: 'موجودی فیزیکی',
          before: current?.onHand ?? 0,
          after: inventory.onHand,
        },
      ],
    });
  }

  async bulkSetStock(dto: BulkSetStockDto, actorUserId: string) {
    if (!isNonNegativeInt32(dto.onHand)) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Bulk stock quantity exceeds the supported range.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const warehouse = await transaction.warehouse.findFirst({
        where: {
          id: dto.warehouseId,
          isActive: true,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      });

      if (!warehouse) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Warehouse was not found.');
      }

      const variants = await transaction.productVariant.findMany({
        where: {
          id: {
            in: dto.variantIds,
          },
          isActive: true,
          deletedAt: null,
          product: {
            deletedAt: null,
          },
        },
        select: {
          id: true,
          inventoryMode: true,
        },
      });

      if (variants.length !== dto.variantIds.length) {
        throw new DomainException(
          ErrorCode.NOT_FOUND,
          'One or more product variants were not found.',
        );
      }
      if (variants.some((variant) => variant.inventoryMode === VariantInventoryMode.COMPONENTS)) {
        throw new DomainException(
          ErrorCode.INVENTORY_NOT_AVAILABLE,
          'Composite options derive stock from their components and cannot be adjusted directly.',
        );
      }

      for (const variantId of dto.variantIds) {
        const current = await transaction.inventory.findUnique({
          where: {
            warehouseId_variantId: {
              warehouseId: dto.warehouseId,
              variantId,
            },
          },
        });

        const reserved = current?.reserved ?? 0;

        if (dto.onHand < reserved) {
          throw new DomainException(
            ErrorCode.INVENTORY_RESERVATION_FAILED,
            'Bulk stock quantity cannot be lower than reserved stock.',
          );
        }

        let inventory: InventorySnapshot;

        if (current) {
          const updated = await transaction.inventory.updateMany({
            where: {
              id: current.id,
              onHand: current.onHand,
              reserved: current.reserved,
            },
            data: {
              onHand: dto.onHand,
            },
          });

          if (updated.count !== 1) {
            throw new DomainException(
              ErrorCode.INVENTORY_STATE_CHANGED,
              'Inventory changed while bulk-setting stock; reload and retry.',
            );
          }

          inventory = await transaction.inventory.findUniqueOrThrow({
            where: {
              id: current.id,
            },
          });
        } else {
          try {
            inventory = await transaction.inventory.create({
              data: {
                warehouseId: dto.warehouseId,
                variantId,
                onHand: dto.onHand,
              },
            });
          } catch (error) {
            if (this.isUniqueConstraintError(error)) {
              throw new DomainException(
                ErrorCode.INVENTORY_STATE_CHANGED,
                'Inventory was created concurrently; reload and retry the bulk stock update.',
              );
            }

            throw error;
          }
        }

        const delta = dto.onHand - (current?.onHand ?? 0);

        if (delta !== 0) {
          await transaction.inventoryMovement.create({
            data: {
              inventoryId: inventory.id,
              actorUserId,
              type: InventoryMovementType.ADJUSTMENT,
              onHandDelta: delta,
              reservedDelta: 0,
              onHandAfter: inventory.onHand,
              reservedAfter: inventory.reserved,
              reason: 'Bulk stock set',
            },
          });
        }
      }

      const inventory = await transaction.inventory.findMany({
        where: {
          warehouseId: dto.warehouseId,
          variantId: {
            in: dto.variantIds,
          },
        },
        orderBy: {
          variantId: 'asc',
        },
      });

      return inventory.map((item) => this.toStockView(item));
    });
  }

  async setLowStockThreshold(dto: SetLowStockThresholdDto) {
    if (!isNonNegativeInt32(dto.lowStockThreshold)) {
      throw new DomainException(
        ErrorCode.INVENTORY_NOT_AVAILABLE,
        'Low-stock threshold exceeds the supported range.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const warehouse = await transaction.warehouse.findFirst({
        where: {
          id: dto.warehouseId,
          isActive: true,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      });

      if (!warehouse) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Warehouse was not found.');
      }

      const variant = await transaction.productVariant.findFirst({
        where: {
          id: dto.variantId,
          isActive: true,
          deletedAt: null,
          product: {
            deletedAt: null,
          },
        },
        select: {
          id: true,
        },
      });

      if (!variant) {
        throw new DomainException(ErrorCode.NOT_FOUND, 'Product variant was not found.');
      }

      const inventory = await transaction.inventory.upsert({
        where: {
          warehouseId_variantId: {
            warehouseId: dto.warehouseId,
            variantId: dto.variantId,
          },
        },
        update: {
          lowStockThreshold: dto.lowStockThreshold,
        },
        create: {
          warehouseId: dto.warehouseId,
          variantId: dto.variantId,
          lowStockThreshold: dto.lowStockThreshold,
        },
      });

      return this.toStockView(inventory);
    });
  }

  async listStock(query: ListInventoryQueryDto) {
    const inventory = await this.prisma.inventory.findMany({
      where: {
        warehouseId: query.warehouseId,
        warehouse: {
          deletedAt: null,
        },
        variant: {
          deletedAt: null,
          product: {
            deletedAt: null,
          },
        },
      },
      orderBy: [{ warehouseId: 'asc' }, { variantId: 'asc' }],
      include: {
        warehouse: true,
        variant: {
          include: {
            size: true,
            product: {
              select: {
                id: true,
                name: true,
                slug: true,
              },
            },
          },
        },
      },
    });

    return inventory.map((item) => ({
      ...item,
      available: item.onHand - item.reserved,
      isLowStock: item.onHand - item.reserved <= item.lowStockThreshold,
    }));
  }

  async listStockCatalog(query: InventoryCatalogQueryDto) {
    const warehouse = await this.prisma.warehouse.findFirst({
      where: { id: query.warehouseId, deletedAt: null },
      select: {
        id: true,
        code: true,
        name: true,
        isDefault: true,
        isActive: true,
      },
    });

    if (!warehouse) {
      throw new DomainException(ErrorCode.NOT_FOUND, 'Warehouse was not found.');
    }

    const stockAtWarehouse = {
      where: { warehouseId: query.warehouseId },
      take: 1,
      select: { id: true, onHand: true, reserved: true, lowStockThreshold: true, updatedAt: true },
    } as const;
    const stockQuery = {
      where: {
        deletedAt: null,
        ...(query.productId
          ? { productId: query.productId }
          : { inventoryMode: VariantInventoryMode.OWN }),
        product: { deletedAt: null },
      },
      orderBy: [{ product: { createdAt: 'desc' } }, { productId: 'asc' }, { sku: 'asc' }],
      select: {
        id: true,
        sku: true,
        name: true,
        isActive: true,
        inventoryMode: true,
        size: { select: { label: true } },
        product: {
          select: {
            id: true,
            name: true,
            slug: true,
            status: true,
            media: {
              where: { media: { deletedAt: null } },
              orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
              take: 1,
              select: {
                altText: true,
                media: { select: { storageKey: true, altText: true } },
              },
            },
          },
        },
        inventories: stockAtWarehouse,
      },
    } satisfies Prisma.ProductVariantFindManyArgs;
    const productStockSelect = {
      ...stockQuery.select,
      bundleComponents: {
        select: {
          quantity: true,
          componentVariant: {
            select: {
              isActive: true,
              deletedAt: true,
              inventoryMode: true,
              inventories: stockAtWarehouse,
            },
          },
        },
      },
    } satisfies Prisma.ProductVariantSelect;
    type ProductStockVariant = Prisma.ProductVariantGetPayload<{
      select: typeof productStockSelect;
    }>;
    const variants: (Omit<ProductStockVariant, 'bundleComponents'> &
      Partial<Pick<ProductStockVariant, 'bundleComponents'>>)[] = query.productId
      ? await this.prisma.productVariant.findMany({ ...stockQuery, select: productStockSelect })
      : await this.prisma.productVariant.findMany(stockQuery);

    return variants.map((variant) => {
      const composite = variant.inventoryMode === VariantInventoryMode.COMPONENTS;
      const inventory = composite ? undefined : variant.inventories[0];
      const primaryMedia = variant.product.media[0];
      const componentLimits = composite
        ? (variant.bundleComponents ?? []).map(({ quantity, componentVariant }) => {
            const stock = componentVariant.inventories[0];
            if (
              !stock ||
              !componentVariant.isActive ||
              componentVariant.deletedAt ||
              componentVariant.inventoryMode !== VariantInventoryMode.OWN ||
              quantity <= 0
            ) {
              return { onHand: 0, available: 0 };
            }
            return {
              onHand: Math.floor(stock.onHand / quantity),
              available: Math.floor((stock.onHand - stock.reserved) / quantity),
            };
          })
        : [];
      const onHand = componentLimits.length
        ? Math.min(...componentLimits.map((entry) => entry.onHand))
        : (inventory?.onHand ?? 0);
      const available = componentLimits.length
        ? Math.min(...componentLimits.map((entry) => entry.available))
        : onHand - (inventory?.reserved ?? 0);
      const reserved = onHand - available;
      const lowStockThreshold = inventory?.lowStockThreshold ?? 0;

      return {
        inventoryId: inventory?.id ?? null,
        ...(query.productId ? { inventoryMode: variant.inventoryMode } : {}),
        warehouse,
        variant: {
          id: variant.id,
          sku: variant.sku,
          name: variant.name,
          isActive: variant.isActive,
          size: variant.size,
        },
        product: {
          id: variant.product.id,
          name: variant.product.name,
          slug: variant.product.slug,
          status: variant.product.status,
          primaryMedia: primaryMedia
            ? {
                url: this.publicMediaUrl.resolve(primaryMedia.media.storageKey),
                altText: primaryMedia.altText ?? primaryMedia.media.altText,
              }
            : null,
        },
        onHand,
        reserved,
        available,
        lowStockThreshold,
        isLowStock: available <= lowStockThreshold,
        updatedAt: inventory?.updatedAt ?? null,
      };
    });
  }

  private toStockView(inventory: InventorySnapshot) {
    const available = inventory.onHand - inventory.reserved;

    return {
      ...inventory,
      available,
      isLowStock: available <= inventory.lowStockThreshold,
    };
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }
}
