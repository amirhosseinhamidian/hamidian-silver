import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { FinanceManualKind } from '../../../generated/prisma/enums';

const dayPattern = /^[1-9]\d{3}-\d{2}-\d{2}$/;
const amountPattern = /^[1-9]\d{0,14}$/;
export enum FlowMethod {
  GATEWAY = 'GATEWAY',
  CARD = 'CARD',
  BANK = 'BANK',
  CASH = 'CASH',
  UNKNOWN = 'UNKNOWN',
}
export enum FlowStatus {
  CONFIRMED = 'CONFIRMED',
  REVIEW = 'REVIEW',
  VOID = 'VOID',
}
export enum FlowDirection {
  IN = 'IN',
  OUT = 'OUT',
  INTERNAL = 'INTERNAL',
}

export class FinanceCashRangeDto {
  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  from!: string;
  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  to!: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Matches(/^(unassigned|[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i)
  account?: string;
}

export class FinanceCashListQueryDto extends FinanceCashRangeDto {
  @ApiPropertyOptional({ enum: FlowMethod })
  @IsOptional()
  @IsEnum(FlowMethod)
  method?: FlowMethod;
  @ApiPropertyOptional({ enum: FlowStatus })
  @IsOptional()
  @IsEnum(FlowStatus)
  status?: FlowStatus;
  @ApiPropertyOptional({ enum: FlowDirection })
  @IsOptional()
  @IsEnum(FlowDirection)
  direction?: FlowDirection;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
  @ApiPropertyOptional({ type: Number, default: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class FinanceFlowRowDto {
  @ApiProperty()
  id!: string;
  @ApiProperty()
  source!: string;
  @ApiProperty()
  title!: string;
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  recordedAt!: string | null;
  @ApiProperty({ enum: FlowMethod })
  method!: FlowMethod;
  @ApiProperty({ enum: FlowStatus })
  status!: FlowStatus;
  @ApiProperty({ enum: FlowDirection })
  direction!: FlowDirection;
  @ApiProperty({ type: String, nullable: true })
  fromAccount!: string | null;
  @ApiProperty({ type: String, nullable: true })
  toAccount!: string | null;
  @ApiProperty({ type: String, nullable: true })
  orderId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  orderNumber!: string | null;
  @ApiProperty({ type: String, nullable: true })
  journalId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty()
  amountToman!: string;
  @ApiProperty()
  incomingToman!: string;
  @ApiProperty()
  outgoingToman!: string;
  @ApiProperty()
  feeToman!: string;
}

export class FinanceFlowListDto {
  @ApiProperty({ type: FinanceFlowRowDto, isArray: true })
  rows!: FinanceFlowRowDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}

export class FinanceFlowReportRowDto {
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ enum: FlowMethod })
  method!: FlowMethod;
  @ApiProperty()
  incomingToman!: string;
  @ApiProperty()
  outgoingToman!: string;
  @ApiProperty()
  reviewCount!: number;
}

export class ManualChangeDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class ManualAmountDto extends ManualChangeDto {
  @ApiProperty({ format: 'date' })
  @Matches(dayPattern)
  paidDay!: string;
  @ApiProperty({ type: String })
  @Matches(amountPattern)
  amountToman!: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  similarityReason?: string;
}

export class CreateManualMovementDto extends ManualAmountDto {
  @ApiProperty({ enum: FinanceManualKind })
  @IsEnum(FinanceManualKind)
  kind!: FinanceManualKind;
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  fromAccountId?: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  toAccountId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
}

export class CorrectManualMovementDto extends ManualAmountDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  version!: number;
}

export class VoidManualMovementDto extends ManualChangeDto {
  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  version!: number;
}

export class ManualMovementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ enum: FinanceManualKind })
  kind!: FinanceManualKind;
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty()
  amountToman!: string;
  @ApiProperty()
  reason!: string;
  @ApiProperty()
  version!: number;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty({ type: String, nullable: true })
  fromAccountId!: string | null;
  @ApiProperty({ type: String, nullable: true })
  toAccountId!: string | null;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  voidedAt!: string | null;
}

export class ManualRevisionDto {
  @ApiProperty()
  version!: number;
  @ApiProperty()
  action!: string;
  @ApiProperty({ format: 'uuid' })
  actorId!: string;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty()
  reason!: string;
  @ApiProperty()
  amountToman!: string;
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty({ type: String, nullable: true })
  similarityReason!: string | null;
}

export class ManualDetailDto extends ManualMovementDto {
  @ApiProperty({ type: ManualRevisionDto, isArray: true })
  revisions!: ManualRevisionDto[];
}
