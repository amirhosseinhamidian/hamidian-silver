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
import { FundAsset, FundMovementKind } from '../../../generated/prisma/enums';
import { fundDecimal } from './finance-funds.dto';

const datePattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const kinds = ['DEPOSIT', 'WITHDRAW', 'CONVERT', 'TRANSFER'] as const;

class FundMovementIdDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty({ format: 'date' })
  @IsString()
  @Matches(datePattern)
  day!: string;
}

export class RecordFundMovementDto extends FundMovementIdDto {
  @ApiProperty({ enum: kinds })
  @IsIn(kinds)
  kind!: (typeof kinds)[number];

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset' })
  @IsEnum(FundAsset)
  asset!: FundAsset;

  @ApiProperty()
  @IsString()
  @Matches(fundDecimal)
  quantity!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  targetFundId?: string;

  @ApiPropertyOptional({ enum: FundAsset, enumName: 'FundAsset' })
  @IsOptional()
  @IsEnum(FundAsset)
  targetAsset?: FundAsset;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(fundDecimal)
  targetQuantity?: string;

  @ApiPropertyOptional({ enum: FundAsset, enumName: 'FundAsset' })
  @IsOptional()
  @IsEnum(FundAsset)
  feeAsset?: FundAsset;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(fundDecimal)
  feeQuantity?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(/^[1-9]\d{0,14}$/)
  purchaseToman?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Matches(fundDecimal)
  usdRateToman?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 150)
  destination?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  note?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;
}

export class ReverseFundMovementDto extends FundMovementIdDto {
  @ApiProperty()
  @IsString()
  @Length(1, 500)
  reason!: string;
}

export class FundMovementQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class FundMovementLegDto {
  @ApiProperty({ format: 'uuid' })
  fundId!: string;

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset' })
  asset!: FundAsset;

  @ApiProperty()
  before!: string;

  @ApiProperty()
  after!: string;

  @ApiProperty({ type: String, nullable: true })
  beforeCostToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  afterCostToman!: string | null;
}

export class FundMovementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  fundId!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  targetFundId!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  accountId!: string | null;

  @ApiProperty({ enum: FundMovementKind, enumName: 'FundMovementKind' })
  kind!: FundMovementKind;

  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset' })
  asset!: FundAsset;

  @ApiProperty()
  quantity!: string;

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset', nullable: true })
  targetAsset!: FundAsset | null;

  @ApiProperty({ type: String, nullable: true })
  targetQuantity!: string | null;

  @ApiProperty({ enum: FundAsset, enumName: 'FundAsset', nullable: true })
  feeAsset!: FundAsset | null;

  @ApiProperty({ type: String, nullable: true })
  feeQuantity!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sourceCostToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  targetCostToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  feeCostToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  transactionRate!: string | null;

  @ApiProperty({ type: String, nullable: true })
  destination!: string | null;

  @ApiProperty({ type: String, nullable: true })
  note!: string | null;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ format: 'uuid' })
  actorId!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  journalId!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  reversalOfId!: string | null;

  @ApiProperty()
  reversed!: boolean;

  @ApiProperty({ type: [FundMovementLegDto] })
  legs!: FundMovementLegDto[];

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;
}

export class FundMovementsPageDto {
  @ApiProperty({ type: [FundMovementDto] })
  rows!: FundMovementDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}
