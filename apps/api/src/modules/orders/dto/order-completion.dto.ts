import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { orderChannelFilters } from '../order-channel';

export const completionViews = ['all', 'supply', 'dispatch'] as const;
export const completionFilters = [
  'active',
  'today',
  'late',
  'urgent',
  'future',
  'unplanned',
  'ready',
  'history',
] as const;
export type CompletionView = (typeof completionViews)[number];
export type CompletionFilter = (typeof completionFilters)[number];

export class OrderCompletionQueryDto {
  @ApiPropertyOptional({ enum: completionViews })
  @IsOptional()
  @IsIn(completionViews)
  view?: CompletionView;

  @ApiPropertyOptional({ enum: completionFilters })
  @IsOptional()
  @IsIn(completionFilters)
  state?: CompletionFilter;

  @ApiPropertyOptional({ enum: orderChannelFilters })
  @IsOptional()
  @IsIn(orderChannelFilters)
  channel?: (typeof orderChannelFilters)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  owner?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  orderId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  q?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;
}

export class OrderSupplyReferenceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  orderId!: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision!: number;
}

export class ConfirmOrderSupplyDto {
  @ApiProperty({ type: [OrderSupplyReferenceDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => OrderSupplyReferenceDto)
  entries!: OrderSupplyReferenceDto[];

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  approveDeposit?: boolean;

  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class ReportOrderSupplyIssueDto extends OrderSupplyReferenceDto {
  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;

  @ApiProperty({ format: 'date' })
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  followUpDay!: string;
}

class CompletionStaffDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  label!: string;
}

class CompletionHistoryDto {
  @ApiProperty()
  action!: string;

  @ApiProperty()
  actorLabel!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  followUpDay!: string | null;
}

class CompletionOrderItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ type: String, nullable: true })
  sizeLabel!: string | null;

  @ApiProperty({ type: String, nullable: true })
  variantName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  imageUrl!: string | null;
}

export class CompletionRowDto extends OrderSupplyReferenceDto {
  @ApiProperty()
  orderNumber!: string;

  @ApiProperty({ enum: orderChannelFilters.filter((channel) => channel !== 'SOCIAL') })
  channel!: string;

  @ApiProperty({ type: String, nullable: true })
  customer!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  recipientName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  customerPhone?: string | null;

  @ApiPropertyOptional()
  customerSmsEnabled?: boolean;

  @ApiProperty()
  itemCount!: number;

  @ApiPropertyOptional({ type: [CompletionOrderItemDto] })
  items?: CompletionOrderItemDto[];

  @ApiProperty()
  status!: string;

  @ApiProperty({ enum: ['settled', 'deposit', 'blocked'] })
  funding!: 'settled' | 'deposit' | 'blocked';

  @ApiProperty()
  urgent!: boolean;

  @ApiProperty()
  late!: boolean;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dueDay!: string | null;

  @ApiProperty({ type: String, nullable: true })
  ownerId!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  suppliedAt!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  suppliedBy!: string | null;

  @ApiProperty({ type: String, nullable: true })
  issueReason!: string | null;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  followUpDay!: string | null;

  @ApiProperty({ enum: ['manual', 'ready', 'existing', 'plating', 'blocked'] })
  dispatch!: 'manual' | 'ready' | 'existing' | 'plating' | 'blocked';

  @ApiProperty({ type: String, nullable: true })
  carrierName!: string | null;

  @ApiPropertyOptional({ enum: ['POST', 'COURIER'] })
  deliveryType?: 'POST' | 'COURIER';

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  shippedAt!: Date | null;
}

class CompletionStatsDto {
  @ApiProperty()
  supplyToday!: number;

  @ApiProperty()
  late!: number;

  @ApiProperty()
  urgent!: number;

  @ApiProperty()
  ready!: number;
}

export class OrderCompletionQueueDto {
  @ApiProperty({ format: 'date' })
  today!: string;

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;

  @ApiProperty({ type: CompletionStatsDto })
  stats!: CompletionStatsDto;

  @ApiProperty({ type: [CompletionRowDto] })
  orders!: CompletionRowDto[];

  @ApiProperty({ type: [CompletionStaffDto] })
  staff!: CompletionStaffDto[];

  @ApiProperty({ type: [CompletionHistoryDto] })
  history!: CompletionHistoryDto[];
}

export class OrderSupplyResultDto {
  @ApiProperty()
  changed!: number;
}
