import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../../generated/prisma/client';
import type { FundAsset } from '../../../generated/prisma/enums';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { dashboardWindows } from '../finance-dashboard';
import { isoDay, range, todayAccountingDay } from '../finance-movement';
import { MarketRatesService } from '../market-rates/market-rates.service';
import { presentFundMovement } from './fund-movements.service';
import type {
  FundHistoryEntryDto,
  FundHistoryPageDto,
  FundHistoryQueryDto,
  FundOverviewDto,
  FundOverviewQueryDto,
} from './fund-overview.dto';
import { fundHoldings } from './fund-valuation';

type Tx = Prisma.TransactionClient;
type Position = { asset: FundAsset; quantity: Prisma.Decimal; costBasisToman: bigint | null };
type PositionTotal = Omit<Position, 'costBasisToman'> & { cost: string | null };
const pageSize = 25;
const allFunds = Prisma.empty;

@Injectable()
export class FundOverviewService {
  constructor(
    private readonly db: PrismaService,
    private readonly rates: MarketRatesService,
  ) {}

  overview(query: FundOverviewQueryDto): Promise<FundOverviewDto> {
    const today = todayAccountingDay();
    const { from, to } = fundRange(query, today);
    const dates = dashboardWindows(from, to).windows.map(({ to }) => isoDay(to));
    const fund = query.fundId ?? null;
    return this.db.$transaction(
      async (tx) => {
        await ensureFund(tx, fund);
        const rates = await this.rates.latest(tx);
        const funds = fund
          ? []
          : await tx.financeFund.findMany({
              select: { id: true, name: true },
              orderBy: [{ name: 'asc' }, { id: 'asc' }],
            });
        const positionSelect = fund ? Prisma.sql`WHERE "fundId" = ${fund}::uuid` : allFunds;
        const currentPositions = await tx.$queryRaw<PositionTotal[]>`
        SELECT asset, SUM(quantity) AS quantity,
          CASE WHEN count("costBasisToman") = count(*) THEN SUM("costBasisToman")::text END AS cost
        FROM finance_fund_positions ${positionSelect}
        GROUP BY asset ORDER BY asset
      `;
        const allocation = fund ? Prisma.sql`WHERE a."fundId" = ${fund}::uuid` : allFunds;
        const historicalDays = dates.filter((date) => date !== today);
        const historicalRates = await this.rates.historical(tx, historicalDays);
        const past = historicalDays.length
          ? await historicalPositions(tx, historicalDays, fund)
          : [];
        const allocations = await tx.$queryRaw<{ day: string; amount: string }[]>`
        WITH bounds AS (
          SELECT dates.day, ((dates.day::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran') AS cutoff
          FROM unnest(${[...historicalDays, today]}::text[]) AS dates(day)
        ), approved AS (
          SELECT approval."recordedAt", a."amountToman"
          FROM finance_fund_allocations a JOIN finance_fund_allocation_approvals approval USING (month)
          ${allocation}
        )
        SELECT bounds.day, COALESCE(sum(approved."amountToman"), 0)::text AS amount
        FROM bounds LEFT JOIN approved ON approved."recordedAt" < bounds.cutoff
        GROUP BY bounds.day
      `;
        const amounts = new Map(allocations.map(({ day, amount }) => [day, amount]));
        const historicalHoldings = new Map<string, Position[]>();
        for (const row of past) {
          const sameDay = historicalHoldings.get(row.day);
          if (sameDay) sameDay.push(toPosition(row));
          else historicalHoldings.set(row.day, [toPosition(row)]);
        }
        const current = {
          ...fundHoldings(currentPositions.map(toPosition), rates),
          allocatedToman: amounts.get(today) ?? '0',
        };
        return {
          current,
          funds,
          trend: dates.map((date) =>
            date === today
              ? { ...current, day: date }
              : {
                  ...fundHoldings(
                    historicalHoldings.get(date) ?? [],
                    historicalRates.get(date) ?? [],
                  ),
                  allocatedToman: amounts.get(date) ?? '0',
                  day: date,
                },
          ),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    );
  }

  history(query: FundHistoryQueryDto): Promise<FundHistoryPageDto> {
    const { from, to } = fundRange(query, todayAccountingDay());
    const fund = query.fundId ?? null;
    return this.db.$transaction(
      async (tx) => {
        await ensureFund(tx, fund);
        const selectedMovement = fund
          ? Prisma.sql`AND (m."fundId" = ${fund}::uuid OR m."targetFundId" = ${fund}::uuid)`
          : allFunds;
        const selectedAllocation = fund ? Prisma.sql`AND a."fundId" = ${fund}::uuid` : allFunds;
        const start = isoDay(from);
        const end = isoDay(to);
        const kind = query.kind;
        const kindFilter = kind ? Prisma.sql`WHERE kind = ${kind}` : allFunds;
        type HistoryRow = Omit<FundHistoryEntryDto, 'movement'> & { total: number };
        const history = Prisma.sql`
        WITH history AS (
          SELECT m.id, m."fundId", m."targetFundId", m.kind::text, m.day, m."recordedAt",
            m.asset, m.quantity::text,
            COALESCE(m."sourceCostToman", m."targetCostToman")::text AS "amountToman", NULL::date AS month
          FROM finance_fund_movements m
          WHERE m.day BETWEEN ${start}::date AND ${end}::date ${selectedMovement}
          UNION ALL
          SELECT b.id, a."fundId", NULL::uuid, 'ALLOCATION',
            (b."recordedAt" AT TIME ZONE 'Asia/Tehran')::date, b."recordedAt",
            NULL, NULL, a."amountToman"::text, b.month
          FROM finance_fund_allocations a JOIN finance_fund_allocation_approvals b USING (month)
          WHERE a."amountToman" > 0 AND b."recordedAt" >= (${start}::date::timestamp AT TIME ZONE 'Asia/Tehran')
            AND b."recordedAt" < ((${end}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
            ${selectedAllocation}
        )
      `;
        const rows = await tx.$queryRaw<HistoryRow[]>`
        ${history}
        SELECT h.id, h.kind, to_char(h.day, 'YYYY-MM-DD') AS day, to_char(h.month, 'YYYY-MM-DD') AS month,
          h.asset, h.quantity, h."amountToman", h."fundId",
          CASE WHEN dest.id IS NULL THEN f.name ELSE concat(f.name, ' به ', dest.name) END AS "fundName",
          count(*) OVER()::int AS total
        FROM history h JOIN finance_funds f ON f.id = h."fundId"
        LEFT JOIN finance_funds dest ON dest.id = h."targetFundId"
        ${kindFilter}
        ORDER BY h.day DESC, h."recordedAt" DESC, h.id DESC, h."fundId" ASC
        LIMIT ${pageSize} OFFSET ${(query.page - 1) * pageSize}
      `;
        const total =
          rows[0]?.total ??
          (query.page > 1
            ? (
                await tx.$queryRaw<
                  { count: number }[]
                >`${history} SELECT count(*)::int AS count FROM history ${kindFilter}`
              )[0].count
            : 0);
        const movements = await tx.financeFundMovement.findMany({
          where: {
            id: { in: rows.filter((row) => row.kind !== 'ALLOCATION').map((row) => row.id) },
          },
          include: { reversedBy: { select: { id: true } } },
        });
        const byId = new Map(
          movements.map((row) => [row.id, presentFundMovement(row, Boolean(row.reversedBy))]),
        );
        return {
          rows: rows.map(({ total: _total, ...row }) => ({
            ...row,
            movement: byId.get(row.id) ?? null,
          })),
          total,
          limit: pageSize,
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    );
  }
}

function fundRange(query: FundOverviewQueryDto, today: string) {
  const window = range(query);
  if (query.to > today) throw new BadRequestException('پایان بازه نمی‌تواند در آینده باشد.');
  return window;
}

async function ensureFund(tx: Tx, fundId: string | null) {
  if (fundId && !(await tx.financeFund.count({ where: { id: fundId } })))
    throw new NotFoundException('صندوق پیدا نشد.');
}

function historicalPositions(tx: Tx, dates: string[], fund: string | null) {
  const movements = fund
    ? Prisma.sql`AND (m."fundId" = ${fund}::uuid OR m."targetFundId" = ${fund}::uuid)`
    : allFunds;
  const fundLeg = fund ? Prisma.sql`AND leg ->> 'fundId' = ${fund.toLowerCase()}` : allFunds;
  return tx.$queryRaw<(PositionTotal & { day: string })[]>`
    WITH ticks AS (SELECT day FROM unnest(${dates}::text[]) AS dates(day)),
    daily AS (
      SELECT DISTINCT ON (leg ->> 'fundId', leg ->> 'asset', m.day)
        m.day, leg ->> 'fundId' AS fund, (leg ->> 'asset')::"FundAsset" AS asset,
        (leg ->> 'after')::numeric AS quantity, (leg ->> 'afterCostToman')::numeric AS cost
      FROM finance_fund_movements m
      CROSS JOIN LATERAL jsonb_array_elements(m.legs) AS leg
      WHERE m.day <= ${dates.at(-1)}::date ${movements}
        ${fundLeg}
      ORDER BY leg ->> 'fundId', leg ->> 'asset', m.day, m.sequence DESC
    ), states AS (
      SELECT *, lead(day) OVER (PARTITION BY fund, asset ORDER BY day) AS until
      FROM daily
    )
    SELECT ticks.day, states.asset, SUM(states.quantity) AS quantity,
      CASE WHEN count(states.cost) = count(*) THEN SUM(states.cost)::text END AS cost
    FROM ticks JOIN states ON states.day <= ticks.day::date
      AND (states.until > ticks.day::date OR states.until IS NULL)
    GROUP BY ticks.day, states.asset ORDER BY states.asset
  `;
}

function toPosition({ asset, quantity, cost }: PositionTotal): Position {
  return { asset, quantity, costBasisToman: cost === null ? null : BigInt(cost) };
}
