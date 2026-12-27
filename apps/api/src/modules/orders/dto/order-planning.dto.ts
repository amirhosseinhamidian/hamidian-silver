import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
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

const civilDayPattern = /^\d{4}-\d{2}-\d{2}$/;
const planningStates = [
  'active',
  'unplanned',
  'planned',
  'today',
  'late',
  'urgent',
  'history',
] as const;

export class OrderPlanningQueryDto {
  @ApiPropertyOptional({ enum: planningStates })
  @IsOptional()
  @IsIn(planningStates)
  state?: (typeof planningStates)[number];

  @ApiPropertyOptional({ enum: orderChannelFilters })
  @IsOptional()
  @IsIn(orderChannelFilters)
  channel?: (typeof orderChannelFilters)[number];

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID('4')
  owner?: string;

  @ApiPropertyOptional()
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

export class OrderPlanningCalendarDto {
  @ApiProperty({ type: [Number] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(7)
  @ArrayUnique()
  @IsInt({ each: true })
  @Min(1, { each: true })
  @Max(7, { each: true })
  workingDays!: number[];

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayMaxSize(120)
  @ArrayUnique()
  @Matches(civilDayPattern, { each: true })
  holidays!: string[];

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  defaultSupplyDays?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  dispatchDays?: number | null;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision!: number;
}

export class OrderPlanEntryDto {
  @ApiProperty()
  @IsUUID('4')
  orderId!: string;

  @ApiProperty()
  @IsInt()
  @Min(0)
  revision!: number;

  @ApiProperty({ format: 'date' })
  @Matches(civilDayPattern)
  supplyDay!: string;

  @ApiPropertyOptional({ type: String, format: 'date', nullable: true })
  @IsOptional()
  @Matches(civilDayPattern)
  dispatchDay?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsUUID('4')
  supplyOwnerId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsUUID('4')
  dispatchOwnerId?: string | null;
}

export class SaveOrderPlansDto {
  @ApiProperty({ enum: ['SUGGESTED', 'MANUAL'] })
  @IsIn(['SUGGESTED', 'MANUAL'])
  mode!: 'SUGGESTED' | 'MANUAL';

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;

  @ApiProperty({ type: [OrderPlanEntryDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(25)
  @ValidateNested({ each: true })
  @Type(() => OrderPlanEntryDto)
  entries!: OrderPlanEntryDto[];
}

export class PlanningDatesDto {
  @ApiProperty({ format: 'date' })
  supplyDay!: string;

  @ApiProperty({ type: String, format: 'date', nullable: true })
  dispatchDay!: string | null;
}

export class SavedOrderPlanDto extends PlanningDatesDto {
  @ApiProperty()
  revision!: number;

  @ApiProperty({ type: String, nullable: true })
  supplyOwnerId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  dispatchOwnerId!: string | null;
}

class PlanningOrderItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  productName!: string;

  @ApiProperty()
  quantity!: number;

  @ApiProperty({ type: String, nullable: true })
  variantName!: string | null;

  @ApiProperty({ type: String, nullable: true })
  sizeLabel!: string | null;

  @ApiProperty({ type: String, nullable: true })
  imageUrl!: string | null;
}

class PlanningOrderRowDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  orderNumber!: string;

  @ApiProperty({ enum: orderChannelFilters.filter((channel) => channel !== 'SOCIAL') })
  channel!: string;

  @ApiProperty()
  status!: string;

  @ApiProperty({ enum: ['NORMAL', 'URGENT'] })
  priority!: string;

  @ApiProperty({ type: String, nullable: true })
  customer!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  recipientName?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  customerPhone?: string | null;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  createdAt?: Date;

  @ApiPropertyOptional({ type: [PlanningOrderItemDto] })
  items?: PlanningOrderItemDto[];

  @ApiProperty({ type: SavedOrderPlanDto, nullable: true })
  plan!: SavedOrderPlanDto | null;

  @ApiProperty({ type: PlanningDatesDto, nullable: true })
  proposal!: PlanningDatesDto | null;

  @ApiProperty()
  late!: boolean;
}

class PlanningStaffDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty()
  label!: string;
}

class PlanHistoryDto {
  @ApiProperty()
  revision!: number;

  @ApiProperty({ format: 'uuid' })
  actorId!: string;

  @ApiProperty({ type: String, nullable: true })
  actorLabel!: string | null;

  @ApiProperty({ enum: ['MANUAL', 'SUGGESTED'] })
  mode!: string;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;

  @ApiProperty({ type: SavedOrderPlanDto, nullable: true })
  before!: SavedOrderPlanDto | null;

  @ApiProperty({ type: SavedOrderPlanDto })
  after!: SavedOrderPlanDto;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;
}

export class OrderPlanningQueueDto {
  @ApiProperty({ format: 'date' })
  today!: string;

  @ApiProperty({ type: [PlanningOrderRowDto] })
  orders!: PlanningOrderRowDto[];

  @ApiProperty({ type: OrderPlanningCalendarDto })
  calendar!: OrderPlanningCalendarDto;

  @ApiProperty({ type: [PlanningStaffDto] })
  staff!: PlanningStaffDto[];

  @ApiProperty({ type: [PlanHistoryDto] })
  planHistory!: PlanHistoryDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  page!: number;

  @ApiProperty()
  pageSize!: number;
}

export class SaveOrderPlansResultDto {
  @ApiProperty()
  changed!: number;
}
