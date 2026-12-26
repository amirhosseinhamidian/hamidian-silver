import { ApiProperty, ApiPropertyOptional, IntersectionType } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { FundAsset, FundMovementKind } from '../../../generated/prisma/enums';
import { AccountingPeriodReportQueryDto } from '../dto/period-accounting.dto';
import { MarketRateSnapshotDto } from '../market-rates/market-rates.dto';
import { FinanceFundPositionDto } from './finance-funds.dto';
import { FundMovementDto, FundMovementQueryDto } from './fund-movements.dto';

const fundHistoryKinds = { ...FundMovementKind, ALLOCATION: 'ALLOCATION' } as const;
type FundHistoryKind = keyof typeof fundHistoryKinds;

export class FundOverviewQueryDto extends AccountingPeriodReportQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fundId?: string;
}

export class FundHistoryQueryDto extends IntersectionType(
  FundOverviewQueryDto,
  FundMovementQueryDto,
) {
  @ApiPropertyOptional({ enum: fundHistoryKinds, enumName: 'FundHistoryKind' })
  @IsOptional()
  @IsEnum(fundHistoryKinds)
  kind?: FundHistoryKind;
}

export class FundValueDto {
  @ApiProperty({ type: String, nullable: true })
  valueToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  valueUsd!: string | null;

  @ApiProperty({ type: String, nullable: true })
  costBasisToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  changeToman!: string | null;

  @ApiProperty({ type: MarketRateSnapshotDto, nullable: true })
  usdRate!: MarketRateSnapshotDto | null;

  @ApiProperty({ type: [FinanceFundPositionDto] })
  positions!: FinanceFundPositionDto[];

  @ApiProperty()
  allocatedToman!: string;
}

export class FundTrendPointDto extends FundValueDto {
  @ApiProperty({ format: 'date' })
  day!: string;
}

class FundFilterOptionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;
}

export class FundOverviewDto {
  @ApiProperty({ type: [FundFilterOptionDto] })
  funds!: FundFilterOptionDto[];

  @ApiProperty({ type: FundValueDto })
  current!: FundValueDto;

  @ApiProperty({ type: [FundTrendPointDto] })
  trend!: FundTrendPointDto[];
}

export class FundHistoryEntryDto {
  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  fundId!: string;

  @ApiProperty()
  fundName!: string;

  @ApiProperty({ enum: fundHistoryKinds, enumName: 'FundHistoryKind' })
  kind!: FundHistoryKind;

  @ApiProperty({ type: String, nullable: true })
  amountToman!: string | null;

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset', nullable: true })
  asset!: FundAsset | null;

  @ApiProperty({ type: String, nullable: true })
  quantity!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'date' })
  month!: string | null;

  @ApiProperty({ type: FundMovementDto, nullable: true })
  movement!: FundMovementDto | null;
}

export class FundHistoryPageDto {
  @ApiProperty({ type: [FundHistoryEntryDto] })
  rows!: FundHistoryEntryDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}
