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
import { TOMAN_INT_MAX } from '../../../common/toman';
import { OrderChannel, PaymentRefundStatus } from '../../../generated/prisma/enums';

const civilDay = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class RefundQueueQueryDto {
  @ApiPropertyOptional({ enum: OrderChannel })
  @IsOptional()
  @IsEnum(OrderChannel)
  channel?: OrderChannel;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  orderId?: string;

  @ApiPropertyOptional({ type: Number, default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class RefundReportQueryDto extends RefundQueueQueryDto {
  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  from!: string;

  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  to!: string;
}

export class RefundHistoryQueryDto extends RefundReportQueryDto {
  @ApiPropertyOptional({ enum: PaymentRefundStatus })
  @IsOptional()
  @IsEnum(PaymentRefundStatus)
  status?: PaymentRefundStatus;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  search?: string;
}

export class ManualRefundRequestDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  orderId!: string;

  @ApiProperty()
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  amountToman!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class RecordRefundDisbursementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;
  @ApiProperty()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  amountToman!: number;
  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  paidDay!: string;
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  accountId?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(1000)
  note?: string;
}

export class RefundDisbursementDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  amountToman!: number;
  @ApiProperty({ format: 'date' })
  paidDay!: string;
  @ApiProperty({ type: String, nullable: true })
  accountLabel!: string | null;
  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
  @ApiProperty({ format: 'uuid' })
  actorId!: string;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty()
  posted!: boolean;
}

export class RefundQueueItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty({ format: 'uuid' })
  orderId!: string;
  @ApiProperty()
  orderNumber!: string;
  @ApiProperty({ enum: OrderChannel })
  channel!: OrderChannel;
  @ApiProperty()
  customer!: string;
  @ApiProperty({ enum: PaymentRefundStatus })
  status!: PaymentRefundStatus;
  @ApiProperty()
  amountToman!: number;
  @ApiProperty()
  paidToman!: number;
  @ApiProperty()
  remainingToman!: number;
  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  confirmedAt!: string | null;
  @ApiProperty({ type: RefundDisbursementDto, isArray: true })
  disbursements!: RefundDisbursementDto[];
}

export class RefundQueuePageDto {
  @ApiProperty({ type: RefundQueueItemDto, isArray: true })
  rows!: RefundQueueItemDto[];
  @ApiProperty()
  total!: number;
  @ApiProperty()
  limit!: number;
}

export class RefundReportRowDto {
  @ApiProperty({ format: 'date' })
  day!: string;
  @ApiProperty({ enum: OrderChannel })
  channel!: OrderChannel;
  @ApiProperty()
  amountToman!: string;
}

export class RefundReportDto {
  @ApiProperty({ type: RefundReportRowDto, isArray: true })
  rows!: RefundReportRowDto[];
  @ApiProperty()
  pendingToman!: string;
  @ApiProperty()
  pendingCount!: number;
  @ApiProperty()
  requestCount!: number;
  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  oldestPendingAt!: string | null;
}

export class RefundOrderSearchDto {
  @ApiProperty()
  @IsString()
  @MaxLength(80)
  search!: string;
}

export class RefundOrderOptionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  @ApiProperty()
  orderNumber!: string;
  @ApiProperty({ enum: OrderChannel })
  channel!: OrderChannel;
}
