import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { GiftMeasurementDto, giftMeasurementStages } from './gift-measurement.dto';
import { GrowthRevenuePeriodDto, GrowthRevenueQueryDto } from './growth-revenue.dto';

export const growthDevices = ['desktop', 'mobile', 'tablet'] as const;
const reportDevices = [...growthDevices, 'unknown'] as const;
const slug = /^[\p{L}\p{N}_-]+$/u;
const token = /^[a-z0-9][a-z0-9._-]*$/;
const dashboardSorts = ['purchases', 'net', 'spend'] as const;
export const funnelStages = [
  'view_item_list',
  'select_item',
  'view_item',
  'add_to_cart',
  'begin_checkout',
] as const;
const measurementStages = [...funnelStages, ...giftMeasurementStages] as const;

export class GrowthDashboardQueryDto extends GrowthRevenueQueryDto {
  @ApiPropertyOptional({ maxLength: 180 })
  @IsOptional()
  @IsString()
  @Length(1, 180)
  @Matches(slug)
  category?: string;

  @ApiPropertyOptional({ maxLength: 180 })
  @IsOptional()
  @IsString()
  @Length(1, 180)
  @Matches(slug)
  product?: string;

  @ApiPropertyOptional({ maxLength: 180 })
  @IsOptional()
  @IsString()
  @Length(1, 180)
  @Matches(slug)
  brand?: string;

  @ApiPropertyOptional({ enum: dashboardSorts })
  @IsOptional()
  @IsIn(dashboardSorts)
  sort?: (typeof dashboardSorts)[number];

  @ApiPropertyOptional({ enum: [...reportDevices] })
  @IsOptional()
  @IsIn(reportDevices)
  device?: (typeof reportDevices)[number];

  @ApiPropertyOptional({ minimum: 1, maximum: 10000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10000)
  page?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 100 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class GrowthMeasurementDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  visitId!: string;

  @ApiPropertyOptional({ format: 'date-time' })
  @IsOptional()
  @IsDateString({ strict: true })
  @Length(24, 24)
  occurredAt?: string;

  @ApiProperty({ enum: [...measurementStages] })
  @IsIn(measurementStages)
  stage!: (typeof measurementStages)[number];

  @ApiProperty({ enum: [...growthDevices] })
  @IsIn(growthDevices)
  device!: (typeof growthDevices)[number];

  @ApiProperty({ type: String, isArray: true, maxItems: 24 })
  @IsArray()
  @ArrayMaxSize(24)
  @IsString({ each: true })
  @Length(1, 180, { each: true })
  @Matches(slug, { each: true })
  productSlugs!: string[];

  @ApiPropertyOptional({ type: () => GiftMeasurementDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => GiftMeasurementDto)
  gift?: GiftMeasurementDto;

  @IsOptional()
  @IsString()
  @Length(1, 96)
  @Matches(token)
  source?: string;

  @IsOptional()
  @IsString()
  @Length(1, 96)
  @Matches(token)
  medium?: string;

  @IsOptional()
  @IsString()
  @Length(1, 96)
  @Matches(token)
  campaign?: string;

  @IsOptional()
  @IsString()
  @Length(1, 64)
  @Matches(token)
  campaignId?: string;
}

export class RecordGrowthCostDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @IsString()
  @Length(1, 64)
  @Matches(token)
  campaignId!: string;

  @IsString()
  @Length(1, 96)
  @Matches(token)
  source!: string;

  @IsString()
  @Length(1, 96)
  @Matches(token)
  medium!: string;

  @ApiProperty({ format: 'date' })
  @IsDateString({ strict: true })
  @Matches(/^[1-9]\d{3}-\d{2}-\d{2}$/)
  day!: string;

  @ApiProperty({
    minimum: -2147483647,
    maximum: 2147483647,
    description: 'Zero records an explicit no-cost entry for a dedicated marketing campaign.',
  })
  @Type(() => Object)
  @IsInt()
  @Min(-2147483647)
  @Max(2147483647)
  amountToman!: number;

  @ApiPropertyOptional({ maxLength: 160 })
  @IsOptional()
  @IsString()
  @MaxLength(160)
  note?: string;
}

export class GrowthDashboardMetricsDto {
  confirmedCustomers!: number;
  newCustomers!: number;
  returningCustomers!: number;
  submittedOrders!: number;
  confirmedOrders!: number;
  campaignAttributedOrders!: number;
  confirmedSubmissions!: number;
  collectedToman!: number;
  refundedToman!: number;
  netCollectedToman!: number;
  orderDiscountToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  walletAppliedToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  conversionPercent!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  averageOrderToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  recordedSpendToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  recordedSpendPerConfirmedOrderToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  measuredVisits!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  itemListViews!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  itemSelections!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  itemViews!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  cartAdds!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  checkouts!: number | null;
}

export class GrowthDashboardGroupDto extends GrowthDashboardMetricsDto {
  @ApiProperty({ type: String, nullable: true })
  source!: string | null;
  @ApiProperty({ type: String, nullable: true })
  medium!: string | null;
  @ApiProperty({ type: String, nullable: true })
  campaign!: string | null;
  @ApiProperty({ type: String, nullable: true })
  campaignId!: string | null;
}

export class GrowthDashboardDayDto {
  @ApiProperty({ format: 'date' })
  day!: string;

  collectedToman!: number;
  netCollectedToman!: number;
  confirmedOrders!: number;
  campaignAttributedOrders!: number;
  newCustomers!: number;
  orderDiscountToman!: number;

  @ApiPropertyOptional({ type: Number, nullable: true })
  recordedSpendToman?: number | null;

  @ApiProperty({ type: Number, nullable: true })
  walletAppliedToman!: number | null;
}

export class GrowthDashboardVisitStagesDto {
  itemList!: number;
  item!: number;
  cart!: number;
  checkout!: number;
}

export class GrowthDashboardCampaignLeaderDto {
  campaignId!: string;
  campaign!: string;
  confirmedOrders!: number;
}

export class GrowthDashboardChannelLeaderDto {
  medium!: string;
  submittedOrders!: number;
  confirmedSubmissions!: number;
}

export class GrowthDashboardDto {
  @ApiProperty({ type: () => GrowthRevenuePeriodDto })
  period!: GrowthRevenuePeriodDto;
  @ApiProperty({ type: () => GrowthDashboardMetricsDto })
  totals!: GrowthDashboardMetricsDto;
  @ApiProperty({ type: () => GrowthDashboardGroupDto, isArray: true })
  items!: GrowthDashboardGroupDto[];

  @ApiProperty({ type: () => GrowthDashboardDayDto, isArray: true })
  daily!: GrowthDashboardDayDto[];

  @ApiProperty({ type: () => GrowthDashboardVisitStagesDto, nullable: true })
  visitStages!: GrowthDashboardVisitStagesDto | null;

  @ApiProperty({ type: () => GrowthDashboardCampaignLeaderDto, nullable: true })
  leadingCampaign!: GrowthDashboardCampaignLeaderDto | null;

  @ApiProperty({ type: () => GrowthDashboardChannelLeaderDto, nullable: true })
  leadingChannel!: GrowthDashboardChannelLeaderDto | null;

  minimumChannelOrders!: number;

  @ApiProperty({ format: 'date-time' })
  generatedAt!: string;
  page!: number;
  limit!: number;
  total!: number;
}

export class GrowthCostDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  campaignId!: string;
  campaign!: string;
  source!: string;
  medium!: string;
  @ApiProperty({ format: 'date' })
  day!: string;
  amountToman!: number;
  @ApiProperty({ type: String, nullable: true })
  note!: string | null;
  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;
}

export class GrowthCostsDto {
  @ApiProperty({ type: () => GrowthCostDto, isArray: true })
  items!: GrowthCostDto[];
  page!: number;
  limit!: number;
  total!: number;
}
