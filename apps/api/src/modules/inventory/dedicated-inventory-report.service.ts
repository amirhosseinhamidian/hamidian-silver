import { ConflictException, Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import type { InventoryMovement, SiteSettings } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import { reportDates } from '../finance/finance-reports-v2.query';
import { MarketRatesService } from '../finance/market-rates/market-rates.service';
import { presentMovement } from './dedicated-inventory.service';
import { dedicatedStockPerformance } from './dedicated-stock-performance';
import type {
  DedicatedStockActivityPageDto,
  DedicatedStockActivityQueryDto,
  DedicatedStockPerformanceQueryDto,
  DedicatedStockSummaryDto,
  SetDedicatedStockGoalDto,
} from './dto/dedicated-inventory-report.dto';

const goalFields = { dedicatedStockGoalGrams: true, dedicatedStockGoalVersion: true };
const silverSymbols = { 925: 'SILVER_925', 990: 'SILVER_990', 999: 'SILVER_999' } as const;

type Totals = {
  grams: Prisma.Decimal;
  sellableWeight: Prisma.Decimal;
  missingReservedWeight: bigint;
  goalWeight: Prisma.Decimal;
  quantity: bigint;
  reserved: bigint;
  held: bigint;
  sellable: bigint;
  cost: string;
  unknownCost: bigint;
};

type Activity = Pick<
  InventoryMovement,
  'id' | 'reason' | 'actorUserId' | 'createdAt' | 'dedicatedSnapshot'
> & { productName: string; sku: string; warehouseName: string };

@Injectable()
export class DedicatedInventoryReportService {
  constructor(
    private readonly db: PrismaService,
    private readonly rates: MarketRatesService,
  ) {}

  summary(): Promise<DedicatedStockSummaryDto> {
    return this.db.$transaction(
      async (tx) => {
        // Prisma reads timestamptz text as UTC, regardless of the database session offset.
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        const [stock] = await tx.$queryRaw<Totals[]>`
        WITH reservations AS (
          SELECT "lotId", sum(quantity) AS quantity, sum("weightGrams") AS weight
          FROM order_dedicated_stock_allocations WHERE state = 'RESERVED'
          GROUP BY "lotId"
        ), lots AS (
          SELECT l.*, r.quantity AS "assignedQuantity", r.weight AS "assignedWeight",
            p.kind = 'JEWELRY' AS jewelry,
            l.disposition = 'AVAILABLE' AND w."isActive" AND w."deletedAt" IS NULL
              AND v."isActive" AND v."deletedAt" IS NULL AND p.status = 'ACTIVE'
              AND p."deletedAt" IS NULL AS offered
          FROM inventory_dedicated_lots l
          JOIN inventory i ON i.id = l."inventoryId"
          JOIN warehouses w ON w.id = i."warehouseId"
          JOIN product_variants v ON v.id = i."variantId"
          JOIN products p ON p.id = v."productId"
          LEFT JOIN reservations r ON r."lotId" = l.id
          WHERE l.quantity > 0
        )
        SELECT COALESCE(sum("weightGrams"), 0) AS grams,
          COALESCE(sum("weightGrams" - COALESCE("assignedWeight", 0))
            FILTER (WHERE offered AND quantity > reserved), 0) AS "sellableWeight",
          count(*) FILTER (WHERE offered AND quantity > reserved AND
            (reserved <> COALESCE("assignedQuantity", 0) OR "assignedWeight" >= "weightGrams"))
              AS "missingReservedWeight",
          COALESCE(sum("weightGrams") FILTER (WHERE jewelry), 0) AS "goalWeight",
          COALESCE(sum(quantity), 0) AS quantity, COALESCE(sum(reserved), 0) AS reserved,
          COALESCE(sum(quantity) FILTER (WHERE disposition = 'HELD'), 0) AS held,
          COALESCE(sum(quantity - reserved) FILTER (WHERE offered), 0) AS sellable,
          COALESCE(sum("purchaseCostToman"), 0)::text AS cost,
          count(*) FILTER (WHERE "purchaseCostToman" IS NULL) AS "unknownCost"
        FROM lots
      `;
        const weights = await tx.$queryRaw<{ purity: number | null; weight: Prisma.Decimal }[]>`
        SELECT l."purityPermille" AS purity, sum(l."weightGrams") AS weight
        FROM inventory_dedicated_lots l
        JOIN inventory i ON i.id = l."inventoryId"
        JOIN product_variants v ON v.id = i."variantId"
        JOIN products p ON p.id = v."productId"
        WHERE l.quantity > 0 AND p.kind = 'JEWELRY'
        GROUP BY l."purityPermille"
      `;
        const rates = weights.length ? await this.rates.latest(tx) : [];
        let estimate = new Prisma.Decimal(0);
        let estimateComplete = true;
        const usedRates = new Set<(typeof rates)[number]>();
        for (const { purity, weight } of weights) {
          const rate = rates.find(
            ({ symbol }) =>
              purity !== null && symbol === silverSymbols[purity as keyof typeof silverSymbols],
          );
          if (rate) usedRates.add(rate);
          if (!rate?.snapshot || (rate.status !== 'FRESH' && rate.status !== 'MANUAL')) {
            estimateComplete = false;
            continue;
          }
          estimate = estimate.add(weight.mul(rate.snapshot.amountToman));
        }
        return {
          quantity: stock.quantity.toString(),
          reservedQuantity: stock.reserved.toString(),
          heldQuantity: stock.held.toString(),
          sellableQuantity: stock.sellable.toString(),
          weightGrams: stock.grams.toFixed(),
          sellableWeightGrams: stock.missingReservedWeight ? null : stock.sellableWeight.toFixed(),
          purchaseCostToman: stock.unknownCost ? null : stock.cost,
          marketValueToman: estimateComplete ? estimate.toFixed(0) : null,
          marketRates: [...usedRates].map((rate) => ({
            ...rate,
            snapshot: rate.snapshot && { ...rate.snapshot, reason: null },
          })),
          goalWeightGrams: stock.goalWeight.toFixed(),
          goal: presentGoal(
            await tx.siteSettings.findUnique({ where: { id: 'site' }, select: goalFields }),
          ),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async setGoal(dto: SetDedicatedStockGoalDto, actorId: string) {
    return this.db.$transaction(async (tx) => {
      await tx.siteSettings.createMany({ data: { id: 'site' }, skipDuplicates: true });
      const where = { id: 'site', dedicatedStockGoalVersion: dto.expectedVersion };
      const previous = await tx.siteSettings.findUniqueOrThrow({
        where: { id: 'site' },
        select: goalFields,
      });
      if (previous.dedicatedStockGoalVersion !== dto.expectedVersion)
        throw new ConflictException('هدف وزنی تغییر کرده است.');
      const next = await tx.siteSettings.updateManyAndReturn({
        where,
        data: {
          dedicatedStockGoalGrams: dto.grams,
          dedicatedStockGoalVersion: { increment: 1 },
          updatedByUserId: actorId,
        },
        select: goalFields,
      });
      if (!next.length) throw new ConflictException('هدف وزنی تغییر کرده است.');
      const goal = presentGoal(next[0]);
      return attachHumanAuditEvent(goal, {
        title: 'هدف وزنی موجودی اختصاصی تغییر کرد.',
        operationType: 'UPDATE',
        entityName: 'موجودی اختصاصی',
        changes: [
          {
            field: 'grams',
            label: 'هدف وزنی (گرم)',
            before: presentGoal(previous).grams,
            after: goal.grams,
          },
        ],
      });
    });
  }

  activity(query: DedicatedStockActivityQueryDto): Promise<DedicatedStockActivityPageDto> {
    const { start, stop } = reportDates(query);
    const limit = 30;
    const source = Prisma.sql`
      FROM inventory_movements m
      JOIN inventory i ON i.id = m."inventoryId"
      WHERE m."dedicatedLotId" IS NOT NULL AND m."createdAt" >= ${start} AND m."createdAt" < ${stop}
      ${query.warehouseId ? Prisma.sql`AND i."warehouseId" = ${query.warehouseId}::uuid` : Prisma.empty}
      ${query.operation ? Prisma.sql`AND m."dedicatedSnapshot"->>'operation' = ${query.operation}` : Prisma.empty}
    `;
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        const [{ total }] = await tx.$queryRaw<
          { total: bigint }[]
        >`SELECT count(*) AS total ${source}`;
        const rows = await tx.$queryRaw<Activity[]>`
        SELECT m.id, m.reason, m."actorUserId", m."createdAt", m."dedicatedSnapshot",
          p.name AS "productName", v.sku, w.name AS "warehouseName"
        FROM (
          SELECT m.* ${source}
          ORDER BY m."createdAt" DESC, m.id DESC
          OFFSET ${(query.page - 1) * limit} LIMIT ${limit}
        ) m JOIN inventory i ON i.id = m."inventoryId"
        JOIN warehouses w ON w.id = i."warehouseId"
        JOIN product_variants v ON v.id = i."variantId"
        JOIN products p ON p.id = v."productId"
        ORDER BY m."createdAt" DESC, m.id DESC
      `;
        return {
          rows: rows.map((row) => ({
            ...presentMovement(row),
            productName: row.productName,
            sku: row.sku,
            warehouseName: row.warehouseName,
          })),
          total: Number(total),
          limit,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  performance(query: DedicatedStockPerformanceQueryDto) {
    return this.db.$transaction(
      async (tx) => {
        await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        return dedicatedStockPerformance(tx, query);
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }
}

function presentGoal(settings: Pick<SiteSettings, keyof typeof goalFields> | null) {
  return {
    grams: settings?.dedicatedStockGoalGrams?.toFixed() ?? null,
    version: settings?.dedicatedStockGoalVersion ?? 0,
  };
}
