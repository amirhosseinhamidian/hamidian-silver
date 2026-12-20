import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsEnum,
  IsISO8601,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateNested,
} from 'class-validator';

export enum OpeningPositionKind {
  OWN_INVENTORY = 'OWN_INVENTORY',
  FUND_ASSET = 'FUND_ASSET',
  CUSTOMER_ADVANCE = 'CUSTOMER_ADVANCE',
  CUSTOMER_REFUND_DUE = 'CUSTOMER_REFUND_DUE',
  SUPPLIER_PAYABLE = 'SUPPLIER_PAYABLE',
  OTHER_LIABILITY = 'OTHER_LIABILITY',
}

const dayPattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const amountPattern = /^-?(0|[1-9]\d{0,18})$/;

class OpeningAmountDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(amountPattern)
  amountToman?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  evidenceRef?: string;
}

export class OpeningAccountInputDto extends OpeningAmountDto {
  @IsUUID()
  accountId!: string;
}

export class OpeningPositionInputDto extends OpeningAmountDto {
  @ApiProperty({ enum: OpeningPositionKind })
  @IsEnum(OpeningPositionKind)
  kind!: OpeningPositionKind;

  @IsString()
  @MaxLength(150)
  label!: string;

  @IsString()
  @MaxLength(120)
  sourceRef!: string;
}

export class PreviewFinanceOpeningDto {
  @Matches(dayPattern)
  @IsISO8601({ strict: true })
  startDay!: string;

  @ApiProperty({ type: [OpeningAccountInputDto] })
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => OpeningAccountInputDto)
  accounts!: OpeningAccountInputDto[];

  @ApiProperty({ type: [OpeningPositionInputDto] })
  @IsArray()
  @ArrayMaxSize(250)
  @ValidateNested({ each: true })
  @Type(() => OpeningPositionInputDto)
  positions!: OpeningPositionInputDto[];
}

export class ConfirmFinanceOpeningDto {
  @IsUUID()
  token!: string;

  @ApiProperty({ enum: [true] })
  @Equals(true)
  confirmed!: true;
}

export class AdjustFinanceOpeningDto {
  @IsUUID()
  requestId!: string;

  @IsString()
  @Matches(/^(account|position):[a-z0-9_-]{1,48}$/i)
  rowId!: string;

  @Matches(amountPattern)
  amountToman!: string;

  @IsString()
  @MaxLength(160)
  evidenceRef!: string;

  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class FinanceOpeningQueryDto {
  @IsOptional()
  @Matches(dayPattern)
  @IsISO8601({ strict: true })
  day?: string;
}

export enum OpeningPeriod {
  UNCONFIGURED = 'UNCONFIGURED',
  HISTORICAL = 'HISTORICAL',
  ACCOUNTING = 'ACCOUNTING',
}

export enum OpeningRowKind {
  BANK = 'BANK',
  CASH = 'CASH',
  GATEWAY = 'GATEWAY',
  OWN_INVENTORY = 'OWN_INVENTORY',
  FUND_ASSET = 'FUND_ASSET',
  CUSTOMER_ADVANCE = 'CUSTOMER_ADVANCE',
  CUSTOMER_REFUND_DUE = 'CUSTOMER_REFUND_DUE',
  SUPPLIER_PAYABLE = 'SUPPLIER_PAYABLE',
  OTHER_LIABILITY = 'OTHER_LIABILITY',
}

export class FinanceOpeningRowDto {
  id!: string;

  @ApiProperty({ enum: OpeningRowKind })
  kind!: OpeningRowKind;

  label!: string;
  sourceRef!: string;

  @ApiProperty({ type: String, nullable: true })
  amountToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  evidenceRef!: string | null;
}

export class FinanceOpeningAdjustmentDto {
  id!: string;
  rowId!: string;

  @ApiProperty({ type: String, nullable: true })
  previousAmountToman!: string | null;

  amountToman!: string;
  evidenceRef!: string;
  reason!: string;
  actorId!: string;
  effectiveAt!: Date;
  recordedAt!: Date;
}

export class FinanceOpeningSnapshotDto {
  startDay!: string;
  startAt!: Date;

  @ApiProperty({ type: [FinanceOpeningRowDto] })
  rows!: FinanceOpeningRowDto[];
}

export class FinanceOpeningPreviewDto extends FinanceOpeningSnapshotDto {
  token!: string;
}

export class FinanceOpeningRecordDto extends FinanceOpeningSnapshotDto {
  actorId!: string;
  confirmedAt!: Date;

  @ApiProperty({ type: [FinanceOpeningAdjustmentDto] })
  adjustments!: FinanceOpeningAdjustmentDto[];
}

export class FinanceOpeningStatusDto {
  @ApiProperty({ type: FinanceOpeningRecordDto, nullable: true })
  opening!: FinanceOpeningRecordDto | null;

  @ApiProperty({ enum: OpeningPeriod, nullable: true })
  period!: OpeningPeriod | null;
}
