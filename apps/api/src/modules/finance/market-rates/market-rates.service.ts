import { ConflictException, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { attachHumanAuditEvent } from '../../audit/audit-event';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { MarketRateSymbol } from '../../../generated/prisma/enums';
import type { MarketRateSnapshot, Prisma } from '../../../generated/prisma/client';
import { requiredReason } from '../finance-movement';
import { MarketRateProviders } from './market-rate-providers';
import {
  type MarketRateDto,
  type MarketRateSnapshotDto,
  type RecordMarketRateDto,
  rateUnits,
} from './market-rates.dto';

const symbols = Object.values(MarketRateSymbol);
const minute = 60_000;
const automaticLifetime = 30 * minute;
const manualLifetime = 24 * 60 * minute;
const historyLimit = 30;

@Injectable()
export class MarketRatesService {
  private readonly logger = new Logger(MarketRatesService.name);

  constructor(
    private readonly db: PrismaService,
    private readonly providers: MarketRateProviders,
  ) {}

  @Cron('15 */10 * * * *', { name: 'market-rate-refresh', waitForCompletion: true })
  async refresh() {
    if (process.env.HAMIDIAN_SOF_MARKET_RATE_POLLING !== 'true') return;
    const claimed = await this.db.$executeRaw`
      INSERT INTO market_rate_refresh (id, "attemptedAt") VALUES (1, now())
      ON CONFLICT (id) DO UPDATE SET "attemptedAt" = EXCLUDED."attemptedAt"
      WHERE market_rate_refresh."attemptedAt" < EXCLUDED."attemptedAt" - interval '9 minutes'
    `;
    if (!claimed) return;

    const { rates, failed } = await this.providers.read();
    if (rates.length)
      await this.db.marketRateSnapshot.createMany({ data: rates, skipDuplicates: true });
    if (failed.length) this.logger.warn('Market rate providers unavailable: ' + failed.join(', '));
  }

  async latest(
    db: Pick<Prisma.TransactionClient, '$queryRaw'> = this.db,
  ): Promise<MarketRateDto[]> {
    const rows = await db.$queryRaw<MarketRateSnapshot[]>`
      SELECT latest.* FROM unnest(enum_range(NULL::"MarketRateSymbol")) AS symbols(symbol)
      CROSS JOIN unnest(enum_range(NULL::"MarketRateSource")) AS sources(source)
      CROSS JOIN LATERAL (
        SELECT * FROM market_rate_snapshots snapshot
        WHERE snapshot.symbol = symbols.symbol AND snapshot.source = sources.source
        ORDER BY "observedAt" DESC, "recordedAt" DESC, id DESC LIMIT 1
      ) latest
      ORDER BY "observedAt" DESC, "recordedAt" DESC, id DESC
    `;
    const now = Date.now();
    return symbols.map((symbol) => {
      const matching = rows.filter((row) => row.symbol === symbol);
      const automatic = matching.find(
        (row) => row.source !== 'MANUAL' && now - +row.observedAt <= automaticLifetime,
      );
      const manual = matching.find(
        (row) => row.source === 'MANUAL' && now - +row.observedAt <= manualLifetime,
      );
      const latest = automatic ?? manual ?? matching[0];
      return {
        symbol,
        unit: rateUnits[symbol],
        status: automatic ? 'FRESH' : manual ? 'MANUAL' : latest ? 'STALE' : 'UNAVAILABLE',
        snapshot: latest ? serialize(latest) : null,
      };
    });
  }

  async history(symbol: MarketRateSymbol): Promise<MarketRateSnapshotDto[]> {
    const rows = await this.db.marketRateSnapshot.findMany({
      where: { symbol },
      take: historyLimit,
      orderBy: [{ observedAt: 'desc' }, { recordedAt: 'desc' }, { id: 'desc' }],
    });
    return rows.map(serialize);
  }

  async recordManual(dto: RecordMarketRateDto, actorId: string) {
    const reason = requiredReason(dto.reason);
    const amountToman = BigInt(dto.amountToman);
    const row = await this.db.$transaction(async (tx) => {
      await tx.marketRateSnapshot.createMany({
        data: {
          id: dto.id,
          symbol: dto.symbol,
          source: 'MANUAL',
          amountToman,
          observedAt: new Date(),
          actorId,
          reason,
        },
        skipDuplicates: true,
      });
      const record = await tx.marketRateSnapshot.findUnique({ where: { id: dto.id } });
      if (
        !record ||
        record.actorId !== actorId ||
        record.symbol !== dto.symbol ||
        record.amountToman !== amountToman ||
        record.reason !== reason ||
        record.source !== 'MANUAL'
      ) {
        throw new ConflictException('The market rate id already belongs to another record.');
      }
      return serialize(record);
    });
    attachHumanAuditEvent(row, {
      title: 'نرخ دستی بازار ثبت شد.',
      operationType: 'CREATE',
      entityName: dto.symbol,
      changes: [
        { field: 'amountToman', label: 'نرخ دستی (تومان)', before: null, after: dto.amountToman },
      ],
    });
    return row;
  }
}

function serialize(row: MarketRateSnapshot): MarketRateSnapshotDto {
  return {
    id: row.id,
    source: row.source,
    amountToman: String(row.amountToman),
    observedAt: row.observedAt.toISOString(),
    recordedAt: row.recordedAt.toISOString(),
    reason: row.reason,
  };
}
