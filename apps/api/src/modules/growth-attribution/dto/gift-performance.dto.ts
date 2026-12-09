import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { giftEntrySources } from './gift-measurement.dto';
import { growthDevices } from './growth-dashboard.dto';
import { GrowthRevenuePeriodDto, GrowthRevenueQueryDto } from './growth-revenue.dto';

const dimensions = [
  'entrySource',
  'preset',
  'recipient',
  'occasion',
  'budgetBand',
  'category',
  'style',
] as const;

export class GiftPerformanceQueryDto extends PickType(GrowthRevenueQueryDto, ['from', 'to']) {
  @ApiPropertyOptional({ enum: [...giftEntrySources] })
  @IsOptional()
  @IsIn(giftEntrySources)
  entrySource?: (typeof giftEntrySources)[number];

  @ApiPropertyOptional({ enum: [...growthDevices] })
  @IsOptional()
  @IsIn(growthDevices)
  device?: (typeof growthDevices)[number];

  @ApiPropertyOptional({ enum: [...dimensions] })
  @IsOptional()
  @IsIn(dimensions)
  dimension?: (typeof dimensions)[number];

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

export class GiftPerformanceCountsDto {
  views!: number;
  entryClicks!: number;
  entries!: number;
  visits!: number;
  startedVisits!: number;
  resultVisits!: number;
  emptyVisits!: number;
  editedVisits!: number;
  productClicks!: number;
  productVisits!: number;
  productViewVisits!: number;
  cartVisits!: number;
  checkoutVisits!: number;
  confirmedOrders!: number;
  cancelledOrders!: number;
  receivedReturns!: number;
  collectedToman!: number;
  refundedToman!: number;
  netToman!: number;
}

export class GiftPerformanceStepDto {
  step!: number;
  viewed!: number;
  completed!: number;
}

export class GiftPerformanceBreakdownDto {
  value!: string;
  visits!: number;
}

export class GiftPerformanceDto {
  @ApiProperty({ type: () => GrowthRevenuePeriodDto })
  period!: GrowthRevenuePeriodDto;

  @ApiProperty({ type: () => GiftPerformanceCountsDto })
  counts!: GiftPerformanceCountsDto;

  @ApiProperty({ type: () => [GiftPerformanceStepDto] })
  steps!: GiftPerformanceStepDto[];

  @ApiProperty({ type: () => [GiftPerformanceBreakdownDto] })
  items!: GiftPerformanceBreakdownDto[];

  page!: number;
  limit!: number;
  total!: number;
}
