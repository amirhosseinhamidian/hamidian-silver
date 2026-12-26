import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import {
  Prisma,
  type InventoryDedicatedLot,
  type InventoryMovement,
} from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import type {
  DedicatedInventoryPageQueryDto,
  DedicatedInventoryQueryDto,
  DedicatedLotsPageDto,
  DedicatedMovementDto,
  DedicatedMovementsPageDto,
  DedicatedStockPageDto,
  RecordDedicatedMovementDto,
  SetDedicatedPreferenceDto,
} from './dto/dedicated-inventory.dto';

const limit = 20;
const requestNamespace = 1163087694;
type Tx = Prisma.TransactionClient;
type Snapshot = Pick<DedicatedMovementDto, 'before' | 'after' | 'operation'> & {
  requestHash: string;
};
type Totals = {
  variantId: string;
  quantity: string;
  heldQuantity: string;
  dedicatedReservedQuantity: string;
  availableQuantity: string;
  weightGrams: Prisma.Decimal;
  purchaseCostToman: string | null;
};

@Injectable()
export class DedicatedInventoryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl: PublicMediaUrlService,
  ) {}

  list(query: DedicatedInventoryQueryDto): Promise<DedicatedStockPageDto> {
    return this.prisma.$transaction(
      async (tx) => {
        const warehouse = await findWarehouse(tx, query.warehouseId);
        const term = query.q?.trim();
        const match = term
          ? { contains: term.replace(/[\\%_]/g, '\\$&'), mode: 'insensitive' as const }
          : undefined;
        const filter = query.stockStatus;
        const lotFilter: Prisma.InventoryDedicatedLotWhereInput =
          filter === 'AVAILABLE'
            ? {
                disposition: 'AVAILABLE',
                quantity: { gt: tx.inventoryDedicatedLot.fields.reserved },
              }
            : filter === 'HELD'
              ? { disposition: 'HELD', quantity: { gt: 0 } }
              : filter === 'RESERVED'
                ? { reserved: { gt: 0 } }
                : {};
        const where: Prisma.ProductVariantWhereInput = {
          inventoryMode: 'OWN',
          deletedAt: null,
          productId: query.productId,
          isActive: filter === 'AVAILABLE' ? true : undefined,
          product: {
            deletedAt: null,
            status: filter === 'AVAILABLE' ? 'ACTIVE' : undefined,
            OR: query.categoryId
              ? [
                  { primaryCategoryId: query.categoryId },
                  { categories: { some: { categoryId: query.categoryId } } },
                ]
              : undefined,
          },
          ...(filter === 'AVAILABLE' && !warehouse.isActive ? { id: { in: [] } } : {}),
          ...(match && { OR: [{ sku: match }, { name: match }, { product: { name: match } }] }),
          ...((query.scope === 'registered' || filter) && {
            inventories: {
              some: { warehouseId: warehouse.id, dedicatedLots: { some: lotFilter } },
            },
          }),
        };
        const variants = await tx.productVariant.findMany({
          where,
          orderBy: [{ product: { name: 'asc' } }, { sku: 'asc' }, { id: 'asc' }],
          skip: (query.page - 1) * limit,
          take: limit,
          select: {
            id: true,
            productId: true,
            sku: true,
            name: true,
            isActive: true,
            supplyPreference: true,
            size: { select: { label: true } },
            product: {
              select: {
                name: true,
                status: true,
                media: {
                  where: { media: { deletedAt: null, mimeType: { startsWith: 'image/' } } },
                  orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }, { mediaId: 'asc' }],
                  take: 1,
                  select: { media: { select: { storageKey: true } } },
                },
              },
            },
            inventories: {
              where: { warehouseId: warehouse.id },
              select: { onHand: true, reserved: true },
            },
          },
        });
        const ids = variants.map(({ id }) => id);
        const totals = ids.length
          ? await tx.$queryRaw<Totals[]>`
        SELECT i."variantId", sum(l.quantity)::text AS quantity,
          sum(l.reserved)::text AS "dedicatedReservedQuantity",
          COALESCE(sum(l.quantity) FILTER (WHERE l.disposition = 'HELD'), 0)::text AS "heldQuantity",
          COALESCE(sum(l.quantity - l.reserved) FILTER (WHERE l.disposition = 'AVAILABLE'), 0)::text AS "availableQuantity",
          sum(l."weightGrams") AS "weightGrams",
          CASE WHEN count(*) FILTER (WHERE l.quantity > 0 AND l."purchaseCostToman" IS NULL) = 0
            THEN COALESCE(sum(l."purchaseCostToman") FILTER (WHERE l.quantity > 0), 0)::text END AS "purchaseCostToman"
        FROM inventory i JOIN inventory_dedicated_lots l ON l."inventoryId" = i.id
        WHERE i."warehouseId" = ${warehouse.id}::uuid AND i."variantId" = ANY(${ids}::uuid[])
        GROUP BY i."variantId"
      `
          : [];
        const byVariant = new Map(totals.map((row) => [row.variantId, row]));
        return {
          total: await tx.productVariant.count({ where }),
          limit,
          rows: variants.map((variant) => {
            const summary = byVariant.get(variant.id);
            const existing = variant.inventories[0];
            const cover = variant.product.media[0]?.media;
            return {
              variantId: variant.id,
              productId: variant.productId,
              productName: variant.product.name,
              thumbnailUrl: cover ? this.publicMediaUrl.resolve(cover.storageKey) : null,
              variantLabel: variant.size?.label ?? variant.name ?? variant.sku,
              sku: variant.sku,
              canReceive:
                warehouse.isActive && variant.isActive && variant.product.status !== 'ARCHIVED',
              preference: variant.supplyPreference,
              existingOnHand: existing?.onHand ?? 0,
              existingReserved: existing?.reserved ?? 0,
              quantity: summary?.quantity ?? '0',
              heldQuantity: summary?.heldQuantity ?? '0',
              availableQuantity:
                warehouse.isActive && variant.isActive && variant.product.status === 'ACTIVE'
                  ? (summary?.availableQuantity ?? '0')
                  : '0',
              dedicatedReservedQuantity: summary?.dedicatedReservedQuantity ?? '0',
              weightGrams: summary?.weightGrams.toFixed() ?? '0',
              purchaseCostToman: summary ? summary.purchaseCostToman : '0',
            };
          }),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  lots(variantId: string, query: DedicatedInventoryPageQueryDto): Promise<DedicatedLotsPageDto> {
    return this.prisma.$transaction(
      async (tx) => {
        const warehouse = await findWarehouse(tx, query.warehouseId);
        await findVariant(tx, variantId);
        const where = { inventory: { warehouseId: warehouse.id, variantId } };
        const rows = await tx.inventoryDedicatedLot.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        });
        return {
          rows: rows.map(presentLot),
          total: await tx.inventoryDedicatedLot.count({ where }),
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  movements(
    lotId: string,
    query: DedicatedInventoryPageQueryDto,
  ): Promise<DedicatedMovementsPageDto> {
    return this.prisma.$transaction(
      async (tx) => {
        const lot = await tx.inventoryDedicatedLot.findFirst({
          where: { id: lotId, inventory: { warehouseId: query.warehouseId } },
          select: { id: true },
        });
        if (!lot) throw new NotFoundException('سابقهٔ این بخش موجودی پیدا نشد.');
        const where = { dedicatedLotId: lotId };
        const rows = await tx.inventoryMovement.findMany({
          where,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        });
        return {
          rows: rows.map(presentMovement),
          total: await tx.inventoryMovement.count({ where }),
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async record(dto: RecordDedicatedMovementDto, actorId: string): Promise<DedicatedMovementDto> {
    const input = movementInput(dto);
    const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
    const movement = await this.recordTransaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(${requestNamespace}::int, hashtext(${input.id}))`;
      const replay = await tx.inventoryMovement.findUnique({ where: { id: input.id } });
      if (replay) {
        const snapshot = replay.dedicatedSnapshot as Snapshot | null;
        if (replay.actorUserId === actorId && snapshot?.requestHash === hash) return replay;
        throw new ConflictException('این شناسه برای یک گردش دیگر ثبت شده است.');
      }

      await tx.$queryRaw`SELECT id FROM warehouses WHERE id = ${input.warehouseId}::uuid FOR SHARE`;
      await tx.$queryRaw`
        SELECT v.id FROM product_variants v JOIN products p ON p.id = v."productId"
        WHERE v.id = ${input.variantId}::uuid FOR SHARE OF v, p
      `;
      const warehouse = await findWarehouse(tx, input.warehouseId);
      const variant = await findVariant(tx, input.variantId);
      if (!warehouse.isActive) throw new ConflictException('انبار غیرفعال است.');
      const canReceive = variant.isActive && variant.product.status !== 'ARCHIVED';

      const id = input.lotId ?? input.id;
      const key = { warehouseId: input.warehouseId, variantId: input.variantId };
      if (input.operation === 'RECEIPT') {
        if (!canReceive) throw new ConflictException('تنوع امکان ثبت ورود ندارد.');
        await tx.inventory.createMany({ data: key, skipDuplicates: true });
      }
      const [inventory] = await tx.$queryRaw<{ id: string; onHand: number; reserved: number }[]>`
        SELECT id, "onHand", reserved FROM inventory
        WHERE "warehouseId" = ${key.warehouseId}::uuid AND "variantId" = ${key.variantId}::uuid FOR UPDATE
      `;
      if (!inventory) throw new NotFoundException('موجودی این تنوع در انبار پیدا نشد.');

      const existing = input.lotId
        ? await tx.inventoryDedicatedLot.findFirst({ where: { id, inventoryId: inventory.id } })
        : null;
      if (input.lotId && !existing)
        throw new NotFoundException('بخش انتخاب‌شده متعلق به این تنوع و انبار نیست.');
      if (existing?.reserved)
        throw new ConflictException('ابتدا رزروهای این بخش از موجودی تعیین تکلیف شوند.');
      if (
        existing &&
        input.purityPermille !== existing.purityPermille &&
        (await tx.orderDedicatedStockAllocation.count({ where: { lotId: existing.id } }))
      ) {
        throw new ConflictException('عیار بخشی که سابقهٔ رزرو سفارش دارد قابل تغییر نیست.');
      }
      if (existing && existing.version !== input.expectedVersion)
        throw new ConflictException('موجودی تغییر کرده است. مانده را دوباره بررسی کنید.');
      if (
        existing &&
        !canReceive &&
        (input.quantity > existing.quantity || input.disposition === 'AVAILABLE')
      )
        throw new ConflictException('برای تنوع غیرفعال فقط کاهش یا نگهداری موجودی مجاز است.');

      const { quantity, weightGrams, purityPermille, purchaseCostToman, disposition } = input;
      const data = {
        quantity,
        weightGrams,
        purityPermille,
        purchaseCostToman: purchaseCostToman === null ? null : BigInt(purchaseCostToman),
        disposition,
      };
      const after = existing
        ? await tx.inventoryDedicatedLot.update({
            where: { id },
            data: { ...data, version: { increment: 1 } },
          })
        : await tx.inventoryDedicatedLot.create({
            data: { id, inventoryId: inventory.id, ...data },
          });
      const snapshot = {
        before: existing ? presentLot(existing) : null,
        after: presentLot(after),
        operation: input.operation,
        requestHash: hash,
      };
      return tx.inventoryMovement.create({
        data: {
          id: input.id,
          type: input.operation === 'RECEIPT' ? 'RECEIPT' : 'ADJUSTMENT',
          inventoryId: inventory.id,
          actorUserId: actorId,
          onHandAfter: inventory.onHand,
          reservedAfter: inventory.reserved,
          reason: input.reason,
          referenceType: 'DEDICATED_STOCK',
          referenceId: input.id,
          dedicatedLotId: after.id,
          dedicatedSnapshot: snapshot,
        },
      });
    });
    const result = presentMovement(movement);
    return attachHumanAuditEvent(result, {
      title: 'گردش موجودی اختصاصی ثبت شد.',
      operationType: 'STOCK_ADJUSTMENT',
      entityName: input.variantId,
      changes: [
        {
          field: 'quantity',
          label: 'تعداد اختصاصی',
          before: result.before?.quantity ?? 0,
          after: result.after.quantity,
        },
      ],
    });
  }

  private async recordTransaction<T>(record: (tx: Tx) => Promise<T>): Promise<T> {
    for (let retry = 0; ; retry++) {
      try {
        return await this.prisma.$transaction(record, { isolationLevel: 'Serializable' });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== 'P2034' && error.code !== 'P2002')
        )
          throw error;
        if (retry === 2)
          throw new ConflictException('گردش هم‌زمان تغییر کرد. موجودی را دوباره بررسی کنید.');
      }
    }
  }

  async setPreference(variantId: string, dto: SetDedicatedPreferenceDto) {
    const result = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM product_variants WHERE id = ${variantId}::uuid FOR UPDATE`;
      const variant = await findVariant(tx, variantId);
      if (variant.supplyPreference === dto.preference) return dto.preference;
      if (variant.supplyPreference !== dto.expectedPreference) {
        throw new ConflictException('منبع پیش‌فرض تغییر کرده است. تنظیمات را دوباره بخوانید.');
      }
      await tx.productVariant.update({
        where: { id: variant.id },
        data: { supplyPreference: dto.preference, updatedAt: variant.updatedAt },
      });
      return dto.preference;
    });
    return attachHumanAuditEvent(
      { preference: result },
      {
        title: 'منبع پیش‌فرض تأمین ثبت شد.',
        operationType: 'UPDATE',
        entityName: variantId,
        changes: [
          {
            field: 'supplyPreference',
            label: 'منبع پیش‌فرض',
            before: dto.expectedPreference,
            after: result,
          },
        ],
      },
    );
  }
}

function movementInput(dto: RecordDedicatedMovementDto) {
  const reason = dto.reason.trim();
  const receive = dto.operation === 'RECEIPT';
  const expected = dto.expectedVersion ?? null;
  const lotId = dto.lotId?.toLowerCase() ?? null;
  const weightGrams = new Prisma.Decimal(dto.weightGrams);
  if (
    !reason ||
    reason.includes('\0') ||
    (receive ? lotId !== null || expected !== null || !dto.quantity : !lotId || expected === null)
  )
    throw new BadRequestException('نوع گردش، دلیل و نسخهٔ موجودی را بررسی کنید.');
  if (weightGrams.isZero() !== (dto.quantity === 0))
    throw new BadRequestException(
      'برای تعداد مثبت، وزن واقعی باید مثبت باشد. ماندهٔ صفر وزن صفر دارد.',
    );
  if (dto.quantity === 0 && dto.purchaseCostToman && dto.purchaseCostToman !== '0')
    throw new BadRequestException('بهای ماندهٔ صفر باید صفر باشد.');

  return {
    id: dto.id.toLowerCase(),
    variantId: dto.variantId.toLowerCase(),
    warehouseId: dto.warehouseId.toLowerCase(),
    operation: dto.operation,
    lotId,
    expectedVersion: expected,
    reason,
    quantity: dto.quantity,
    weightGrams: weightGrams.toFixed(),
    purityPermille: dto.purityPermille ?? null,
    purchaseCostToman: dto.quantity === 0 ? '0' : (dto.purchaseCostToman ?? null),
    disposition: dto.disposition,
  };
}

async function findWarehouse(tx: Tx, id: string) {
  const warehouse = await tx.warehouse.findFirst({
    where: { id, deletedAt: null },
    select: { id: true, isActive: true },
  });
  if (!warehouse) throw new NotFoundException('انبار پیدا نشد.');
  return warehouse;
}

async function findVariant(tx: Tx, id: string) {
  const variant = await tx.productVariant.findFirst({
    where: { id, deletedAt: null, inventoryMode: 'OWN', product: { deletedAt: null } },
    select: {
      id: true,
      isActive: true,
      supplyPreference: true,
      updatedAt: true,
      product: { select: { status: true } },
    },
  });
  if (!variant) throw new NotFoundException('تنوع با موجودی مستقل پیدا نشد.');
  return variant;
}

function presentLot(row: InventoryDedicatedLot) {
  return {
    id: row.id,
    quantity: row.quantity,
    reserved: row.reserved,
    version: row.version,
    purityPermille: row.purityPermille,
    weightGrams: row.weightGrams.toFixed(),
    purchaseCostToman: row.purchaseCostToman?.toString() ?? null,
    disposition: row.disposition,
    createdAt: row.createdAt.toISOString(),
  };
}

export function presentMovement(
  row: Pick<InventoryMovement, 'id' | 'reason' | 'actorUserId' | 'createdAt' | 'dedicatedSnapshot'>,
): DedicatedMovementDto {
  const { before, after, operation } = row.dedicatedSnapshot as unknown as Snapshot;
  return {
    id: row.id,
    before,
    after,
    operation,
    reason: row.reason ?? '',
    actorId: row.actorUserId,
    recordedAt: row.createdAt.toISOString(),
  };
}
