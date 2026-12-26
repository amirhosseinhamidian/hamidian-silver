import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { INT32_MAX } from '../../../common/int32';
import { OrderChannel } from '../../../generated/prisma/enums';
import { FinanceReportsRangeDto } from '../../finance/dto/finance-reports-v2.dto';
import { AccountingPeriodReportQueryDto } from '../../finance/dto/period-accounting.dto';
import { MarketRateDto } from '../../finance/market-rates/market-rates.dto';
import { DedicatedMovementDto, dedicatedStockOperations } from './dedicated-inventory.dto';

export class DedicatedStockGoalDto {
  @ApiProperty({ type: String, nullable: true })
  grams!: string | null;

  @ApiProperty()
  version!: number;
}

export class SetDedicatedStockGoalDto {
  @ApiProperty({ type: String, nullable: true, example: '5000' })
  @Type(() => Object)
  @ValidateIf((_, value) => value !== null)
  @IsString()
  @Matches(/^(?!0(?:\.0{1,3})?$)(?:0|[1-9]\d{0,11})(?:\.\d{1,3})?$/)
  grams!: string | null;

  @ApiProperty({ minimum: 0 })
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(INT32_MAX - 1)
  expectedVersion!: number;
}

export class DedicatedStockSummaryDto {
  @ApiProperty()
  quantity!: string;

  @ApiProperty()
  reservedQuantity!: string;

  @ApiProperty()
  heldQuantity!: string;

  @ApiProperty()
  sellableQuantity!: string;

  @ApiProperty()
  weightGrams!: string;

  @ApiProperty({ type: String, nullable: true })
  sellableWeightGrams!: string | null;

  @ApiProperty({ type: String, nullable: true })
  purchaseCostToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  marketValueToman!: string | null;

  @ApiProperty({ type: [MarketRateDto] })
  marketRates!: MarketRateDto[];

  @ApiProperty()
  goalWeightGrams!: string;

  @ApiProperty({ type: DedicatedStockGoalDto })
  goal!: DedicatedStockGoalDto;
}

export class DedicatedStockActivityQueryDto extends AccountingPeriodReportQueryDto {
  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  warehouseId?: string;

  @ApiPropertyOptional({ enum: dedicatedStockOperations, enumName: 'DedicatedStockOperation' })
  @IsOptional()
  @IsIn(dedicatedStockOperations)
  operation?: (typeof dedicatedStockOperations)[number];

  @ApiPropertyOptional({ default: 1, minimum: 1, maximum: 100000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100000)
  page = 1;
}

export class DedicatedStockActivityDto extends DedicatedMovementDto {
  @ApiProperty()
  productName!: string;

  @ApiProperty()
  sku!: string;

  @ApiProperty()
  warehouseName!: string;
}

export class DedicatedStockActivityPageDto {
  @ApiProperty({ type: [DedicatedStockActivityDto] })
  rows!: DedicatedStockActivityDto[];

  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}

export class DedicatedStockPerformanceQueryDto extends FinanceReportsRangeDto {}

export class DedicatedStockPerformanceRowDto {
  @ApiProperty({ enum: OrderChannel, enumName: 'OrderChannel' })
  channel!: OrderChannel;

  @ApiProperty()
  soldQuantity!: string;

  @ApiProperty({ type: String, nullable: true })
  soldWeightGrams!: string | null;

  @ApiProperty()
  returnedQuantity!: string;

  @ApiProperty({ type: String, nullable: true })
  netSalesToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  costOfSalesToman!: string | null;

  @ApiProperty({ type: String, nullable: true })
  grossProfitToman!: string | null;
}

export class DedicatedStockPerformanceDto {
  @ApiProperty({ type: [DedicatedStockPerformanceRowDto] })
  rows!: DedicatedStockPerformanceRowDto[];
}
