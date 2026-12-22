import { ApiProperty } from '@nestjs/swagger';
import { IsEnum, IsString, IsUUID, Length, Matches } from 'class-validator';
import { MarketRateSource, MarketRateSymbol } from '../../../generated/prisma/enums';

export const rateUnits = {
  USD: 'DOLLAR',
  GOLD_18: 'GRAM',
  GOLD_24: 'GRAM',
  SILVER_999: 'GRAM',
  SILVER_990: 'GRAM',
  SILVER_925: 'GRAM',
  COIN_EMAMI: 'COIN',
  COIN_BAHAR: 'COIN',
  COIN_HALF: 'COIN',
  COIN_QUARTER: 'COIN',
} as const satisfies Record<MarketRateSymbol, string>;

export const marketRateStatus = ['FRESH', 'MANUAL', 'STALE', 'UNAVAILABLE'] as const;

export class MarketRateQueryDto {
  @ApiProperty({ enum: MarketRateSymbol, enumName: 'MarketRateSymbol' })
  @IsEnum(MarketRateSymbol)
  symbol!: MarketRateSymbol;
}

export class RecordMarketRateDto extends MarketRateQueryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty({ example: '123456' })
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  amountToman!: string;

  @ApiProperty({ minLength: 3, maxLength: 500 })
  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class MarketRateSnapshotDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: MarketRateSource, enumName: 'MarketRateSource' })
  source!: MarketRateSource;

  @ApiProperty()
  amountToman!: string;

  @ApiProperty({ format: 'date-time' })
  observedAt!: string;

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}

export class MarketRateDto extends MarketRateQueryDto {
  @ApiProperty({ enum: ['DOLLAR', 'GRAM', 'COIN'], enumName: 'MarketRateUnit' })
  unit!: (typeof rateUnits)[MarketRateSymbol];

  @ApiProperty({ enum: marketRateStatus, enumName: 'MarketRateStatus' })
  status!: (typeof marketRateStatus)[number];

  @ApiProperty({ type: MarketRateSnapshotDto, nullable: true })
  snapshot!: MarketRateSnapshotDto | null;
}
