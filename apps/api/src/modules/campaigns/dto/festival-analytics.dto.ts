import { ApiProperty, ApiPropertyOptional, PartialType, PickType } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import {
  GrowthRevenuePeriodDto,
  GrowthRevenueQueryDto,
} from '../../growth-attribution/dto/growth-revenue.dto';
import { CampaignBudgetDto } from './campaign-operations.dto';
import {
  CampaignQuotaOperationDto,
  CampaignQuotaTotalsDto,
  campaignOrderStates,
  type CampaignOrderState,
} from './campaign-operations-center.dto';

export const festivalReportSections = [
  'products',
  'variants',
  'categories',
  'brands',
  'offers',
  'sources',
  'orders',
  'quotas',
  'adjustments',
] as const;
export const festivalReportSorts = ['desc', 'asc'] as const;

export const festivalReportSortFields = ['count', 'amount', 'discount', 'remaining'] as const;
export type FestivalReportSortField = (typeof festivalReportSortFields)[number];

export class FestivalAnalyticsQueryDto extends PartialType(
  PickType(GrowthRevenueQueryDto, ['from', 'to'] as const),
) {
  @ApiPropertyOptional({ enum: festivalReportSortFields })
  @IsOptional()
  @IsIn(festivalReportSortFields)
  sortBy?: FestivalReportSortField;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  compare?: string;

  @ApiPropertyOptional({ maxLength: 220 })
  @IsOptional()
  @IsString()
  @Length(1, 220)
  product?: string;

  @ApiPropertyOptional({ maxLength: 220 })
  @IsOptional()
  @IsString()
  @Length(1, 220)
  category?: string;

  @ApiPropertyOptional({ enum: campaignOrderStates })
  @IsOptional()
  @IsIn(campaignOrderStates)
  orderState?: CampaignOrderState;

  @ApiPropertyOptional({ enum: festivalReportSections })
  @IsOptional()
  @IsIn(festivalReportSections)
  section?: (typeof festivalReportSections)[number];

  @ApiPropertyOptional({ enum: festivalReportSorts })
  @IsOptional()
  @IsIn(festivalReportSorts)
  sort?: (typeof festivalReportSorts)[number];

  @ApiPropertyOptional({ minimum: 1, maximum: 500 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(500)
  limit?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 1000 })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;
}

export type FestivalReportQuery = FestivalAnalyticsQueryDto &
  Pick<GrowthRevenueQueryDto, 'from' | 'to'>;

export class FestivalSalesTotalsDto {
  orders!: number;
  confirmedOrders!: number;
  units!: number;
  collectedToman!: number;
  discountToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  averageOrderToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  orderConfirmationPercent!: number | null;
}

export class FestivalDailySalesDto {
  @ApiProperty({ format: 'date' })
  day!: string;

  confirmedOrders!: number;
  collectedToman!: number;
  refundedToman!: number;
}

export class FestivalSalesGroupDto {
  key!: string;
  label!: string;

  @ApiProperty({ type: String, nullable: true })
  slug!: string | null;

  orders!: number;

  @ApiProperty({ type: Number, nullable: true })
  units!: number | null;

  amountToman!: number;

  @ApiPropertyOptional({ type: String })
  sku?: string;

  @ApiPropertyOptional({ type: Number, nullable: true })
  extraDiscountToman?: number | null;
}

export class FestivalOrderStatusCountDto {
  @ApiProperty({ enum: campaignOrderStates })
  state!: CampaignOrderState;

  orders!: number;
}

export class FestivalReportOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  number!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ enum: campaignOrderStates })
  state!: CampaignOrderState;

  @ApiProperty({ type: Number, nullable: true })
  collectedToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  wholeMerchandiseToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  relatedMerchandiseToman!: number | null;
}

export class FestivalSalesBreakdownDto {
  @ApiProperty({ enum: ['FIXED', 'DYNAMIC', 'UNAVAILABLE'] })
  membershipBasis!: 'FIXED' | 'DYNAMIC' | 'UNAVAILABLE';

  @ApiProperty({ type: Number, nullable: true })
  memberOrders!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  memberUnits!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  memberMerchandiseToman!: number | null;

  offerOrders!: number;
  offerUnits!: number;
  offerMerchandiseToman!: number;
  attributedOrders!: number;
  attributedMerchandiseToman!: number;
  relatedMerchandiseToman!: number;
  wholeOrderMerchandiseToman!: number;
}

export class FestivalFinanceBreakdownDto {
  @ApiProperty({ type: Number, nullable: true })
  ordinaryDiscountToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  extraMerchandiseDiscountToman!: number | null;

  shippingDiscountToman!: number;
  walletAppliedToman!: number;
  referralDiscountToman!: number;
  purchaseRewardIssuedToman!: number;
  referralRewardIssuedToman!: number;
  refundedToman!: number;
  returnedUnits!: number;
  netCollectedToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  advertisingCostToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  grossMarginBeforeServiceCostsToman!: number | null;
}

export class FestivalReportAdjustmentDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  number!: string;

  @ApiProperty({ format: 'date-time' })
  occurredAt!: string;

  @ApiProperty({ enum: ['RETURN', 'REFUND'] })
  kind!: 'RETURN' | 'REFUND';

  @ApiProperty({ type: Number, nullable: true })
  amountToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  units!: number | null;
}

export class FestivalMeasuredFunnelDto {
  visits!: number;
  listVisits!: number;
  itemVisits!: number;
  cartVisits!: number;
  checkoutVisits!: number;
}

export class FestivalReportAudienceDto {
  newCustomers!: number;
  returningCustomers!: number;
  @ApiProperty({ type: Number, nullable: true })
  cacToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  roas!: number | null;
}

export class FestivalComparisonOptionDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  name!: string;

  @ApiProperty({ enum: ['FESTIVAL', 'SALES', 'MARKETING'] })
  activityType!: 'FESTIVAL' | 'SALES' | 'MARKETING';
}

export class FestivalComparisonDto extends FestivalComparisonOptionDto {
  @ApiProperty({ type: () => GrowthRevenuePeriodDto })
  period!: GrowthRevenuePeriodDto;

  @ApiProperty({ type: () => FestivalDailySalesDto, isArray: true })
  daily!: FestivalDailySalesDto[];

  confirmedOrders!: number;
  collectedToman!: number;
  refundedToman!: number;
  discountToman!: number;
}

export class FestivalAnalyticsDto {
  @ApiProperty({ format: 'uuid' })
  campaignId!: string;

  name!: string;

  defaultPeriodCapped!: boolean;

  @ApiProperty({ type: () => FestivalReportAudienceDto })
  audience!: FestivalReportAudienceDto;

  @ApiProperty({ type: () => FestivalComparisonOptionDto, isArray: true })
  comparisonOptions!: FestivalComparisonOptionDto[];

  @ApiProperty({ type: () => FestivalComparisonDto, nullable: true })
  comparison!: FestivalComparisonDto | null;

  @ApiProperty({ format: 'date-time' })
  checkedAt!: string;

  @ApiProperty({ type: () => GrowthRevenuePeriodDto })
  period!: GrowthRevenuePeriodDto;

  @ApiProperty({ type: () => FestivalSalesTotalsDto })
  totals!: FestivalSalesTotalsDto;

  @ApiProperty({ type: () => FestivalSalesBreakdownDto })
  breakdown!: FestivalSalesBreakdownDto;

  @ApiProperty({ type: () => FestivalFinanceBreakdownDto })
  finance!: FestivalFinanceBreakdownDto;

  @ApiProperty({ type: () => FestivalDailySalesDto, isArray: true })
  daily!: FestivalDailySalesDto[];

  @ApiProperty({ type: () => FestivalSalesGroupDto, isArray: true })
  topProducts!: FestivalSalesGroupDto[];

  @ApiProperty({ type: () => FestivalSalesGroupDto, isArray: true })
  topCategories!: FestivalSalesGroupDto[];

  @ApiProperty({ type: () => FestivalSalesGroupDto, isArray: true })
  topSources!: FestivalSalesGroupDto[];

  @ApiProperty({ type: () => FestivalMeasuredFunnelDto, nullable: true })
  funnel!: FestivalMeasuredFunnelDto | null;

  @ApiProperty({ type: () => FestivalOrderStatusCountDto, isArray: true })
  states!: FestivalOrderStatusCountDto[];

  @ApiProperty({ type: () => CampaignBudgetDto })
  budget!: CampaignBudgetDto;

  @ApiProperty({ type: () => CampaignQuotaTotalsDto })
  quota!: CampaignQuotaTotalsDto;

  @ApiProperty({ type: () => FestivalSalesGroupDto, isArray: true })
  groups!: FestivalSalesGroupDto[];

  @ApiProperty({ type: () => FestivalReportOrderDto, isArray: true })
  orders!: FestivalReportOrderDto[];

  @ApiProperty({ type: () => FestivalReportAdjustmentDto, isArray: true })
  adjustments!: FestivalReportAdjustmentDto[];

  @ApiProperty({ type: () => CampaignQuotaOperationDto, isArray: true })
  quotaItems!: CampaignQuotaOperationDto[];

  page!: number;
  hasMore!: boolean;
}
