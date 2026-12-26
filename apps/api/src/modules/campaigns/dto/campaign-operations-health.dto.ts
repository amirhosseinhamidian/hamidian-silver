import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, Max, Min } from 'class-validator';

export class CampaignHealthQueryDto {
  @ApiPropertyOptional({ minimum: 5, maximum: 50, default: 20 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(5)
  @Max(50)
  quotaPercent = 20;

  @ApiPropertyOptional({ minimum: 50, maximum: 95, default: 80 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(50)
  @Max(95)
  budgetPercent = 80;
}

const codes = [
  'RECONCILIATION',
  'OVERDUE_RESERVATION',
  'RECEIPT_REVIEW',
  'RECEIPT_REJECTED',
  'PAYMENT_FAILED',
  'PUBLICATION',
  'MISSING_MEDIA',
  'INVALID_PRICE',
  'INVALID_SPECIAL_PRICE',
  'STOCK_SHORTFALL',
  'QUOTA_EXHAUSTED',
  'QUOTA_LOW',
  'BUDGET_EXHAUSTED',
  'BUDGET_LOW',
  'ENDING_SOON',
] as const;
const severities = ['CRITICAL', 'BUSINESS', 'INFO'] as const;

export class CampaignHealthAlertDto {
  @ApiProperty({ enum: codes })
  code!: (typeof codes)[number];

  @ApiProperty({ enum: severities })
  severity!: (typeof severities)[number];

  count!: number;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  eventAt?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  offerId?: string;
}

export class CampaignOperationsHealthDto {
  @ApiProperty({ format: 'date-time' })
  checkedAt!: string;

  canReadBudget!: boolean;

  @ApiProperty({ type: () => CampaignHealthAlertDto, isArray: true })
  alerts!: CampaignHealthAlertDto[];
}
