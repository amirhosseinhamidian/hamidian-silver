import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { FundAllocationMode, FundAsset } from '../../../generated/prisma/enums';
import { MarketRateSnapshotDto, marketRateStatus } from '../market-rates/market-rates.dto';

export const fundDecimal = /^(?:0|[1-9]\d{0,14})(?:\.\d{1,6})?$/;

export class CreateFinanceFundDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  description?: string;

  @ApiPropertyOptional({ enum: FundAsset, enumName: 'FundAsset' })
  @IsOptional()
  @IsEnum(FundAsset)
  goalAsset?: FundAsset;

  @ApiPropertyOptional({ type: String, example: '100.250001' })
  @IsOptional()
  @IsString()
  @Matches(fundDecimal)
  goalQuantity?: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  goalDate?: string;

  @ApiProperty({ enum: FundAllocationMode, enumName: 'FundAllocationMode' })
  @IsEnum(FundAllocationMode)
  allocationMode!: FundAllocationMode;

  @ApiPropertyOptional({ type: String, example: '15.5' })
  @IsOptional()
  @IsString()
  @Matches(fundDecimal)
  allocationValue?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 150)
  location?: string;
}

export class ArchiveFinanceFundDto {
  @ApiProperty()
  @IsString()
  @Length(1, 500)
  reason!: string;
}

export class FinanceFundsQueryDto {
  @ApiPropertyOptional({ enum: ['active', 'archived'], default: 'active' })
  @IsOptional()
  @IsIn(['active', 'archived'])
  status: 'active' | 'archived' = 'active';

  @ApiPropertyOptional({ minimum: 1, maximum: 100_000, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

class FinanceFundGoalDto {
  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset' })
  asset!: FundAsset;

  @ApiProperty()
  quantity!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  date!: string | null;
}

export class FinanceFundPositionDto {
  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset' })
  asset!: FundAsset;

  @ApiProperty()
  quantity!: string;

  @ApiProperty({ type: String, nullable: true })
  costBasisToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  marketValueToman!: string | null;

  @ApiProperty({ enum: marketRateStatus, enumName: 'MarketRateStatus', nullable: true })
  rateStatus!: (typeof marketRateStatus)[number] | null;

  @ApiProperty({ type: MarketRateSnapshotDto, nullable: true })
  rate!: MarketRateSnapshotDto | null;
}

export class FinanceFundDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  name!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: FinanceFundGoalDto, nullable: true })
  goal!: FinanceFundGoalDto | null;

  @ApiProperty({ type: String, nullable: true })
  progressPercent!: string | null;

  @ApiProperty({ enum: FundAllocationMode, enumName: 'FundAllocationMode' })
  allocationMode!: FundAllocationMode;

  @ApiProperty({ type: String, nullable: true })
  allocationValue!: string | null;

  @ApiProperty()
  allocationActive!: boolean;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  accountId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;

  @ApiProperty({ type: String, nullable: true })
  location!: string | null;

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

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  archivedAt!: string | null;

  @ApiProperty({ type: String, nullable: true })
  archiveReason!: string | null;
}

export class FinanceFundsPageDto {
  @ApiProperty({ type: [FinanceFundDto] })
  rows!: FinanceFundDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}
