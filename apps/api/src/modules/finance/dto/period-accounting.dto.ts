import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  FinancePeriodAllocationMethod,
  FinancePeriodEntryKind,
} from '../../../generated/prisma/enums';

const civilDay = /^[1-9]\d{3}-\d{2}-\d{2}$/;

export class AccountingPeriodMonthDto {
  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  month!: string;
}

export class AccountingPeriodReportQueryDto {
  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  from!: string;

  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  to!: string;
}

export class AccountingPeriodChangeDto extends AccountingPeriodMonthDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ minimum: 0 })
  @IsInt()
  @Min(0)
  version!: number;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class AccountingPeriodReviewDto extends AccountingPeriodChangeDto {
  @ApiProperty()
  @IsBoolean()
  costReviewed!: boolean;

  @ApiProperty()
  @IsBoolean()
  taxReviewed!: boolean;
}

export class AccountingPeriodCloseDto extends AccountingPeriodChangeDto {
  @ApiProperty()
  @IsBoolean()
  acknowledgeIncomplete!: boolean;
}

export class AccountingPeriodAllocationDto extends AccountingPeriodChangeDto {
  @ApiProperty()
  @Matches(
    /^(?:(?:SUPPLIER|CATEGORY):[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|PLATING_SUPPLY|PLATING_OPERATING|DEPRECIATION|TAX)$/,
  )
  source!: string;

  @ApiProperty({ enum: FinancePeriodAllocationMethod })
  @IsEnum(FinancePeriodAllocationMethod)
  method!: FinancePeriodAllocationMethod;

  @ApiProperty({ type: 'object', additionalProperties: { type: 'integer' } })
  @IsObject()
  weights!: Record<string, unknown>;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  evidence!: string;
}

export class AccountingPeriodEntryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  id!: string;

  @ApiProperty({ format: 'date' })
  @Matches(civilDay)
  effectiveDay!: string;

  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @Matches(civilDay)
  originalPeriodDay?: string;

  @ApiProperty({ enum: FinancePeriodEntryKind })
  @IsEnum(FinancePeriodEntryKind)
  kind!: FinancePeriodEntryKind;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  supplierId?: string;

  @ApiProperty()
  @Matches(/^-?[1-9]\d{0,14}$/)
  amountToman!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(160)
  evidence!: string;

  @ApiProperty()
  @IsString()
  @MaxLength(500)
  reason!: string;
}

export class AccountingAmountDto {
  @ApiProperty({ type: String, nullable: true })
  amountToman!: string | null;

  @ApiProperty({ enum: ['KNOWN', 'ESTIMATED', 'INCOMPLETE'] })
  quality!: 'KNOWN' | 'ESTIMATED' | 'INCOMPLETE';
}

export class AccountingPeriodLineDto {
  @ApiProperty()
  source!: string;

  @ApiProperty()
  component!: string;

  @ApiProperty()
  basis!: string;

  @ApiProperty()
  channel!: string;

  @ApiProperty()
  amountToman!: string;
}

export class AccountingPeriodTotalsDto {
  @ApiProperty()
  channel!: string;

  @ApiProperty()
  netRevenueToman!: string;

  @ApiProperty()
  knownCostToman!: string;

  @ApiProperty()
  estimatedCostToman!: string;

  @ApiProperty()
  operatingExpenseToman!: string;

  @ApiProperty()
  confirmedIncomeTaxToman!: string;

  @ApiProperty({ type: AccountingAmountDto })
  grossProfit!: AccountingAmountDto;

  @ApiProperty({ type: AccountingAmountDto })
  beforeTax!: AccountingAmountDto;

  @ApiProperty({ type: AccountingAmountDto })
  afterTax!: AccountingAmountDto;
}

export class AccountingPeriodReviewCheckDto {
  @ApiProperty()
  code!: string;

  @ApiProperty()
  count!: number;
}

export class AccountingPeriodReportDto {
  @ApiProperty()
  from!: string;

  @ApiProperty()
  to!: string;

  @ApiProperty()
  salesToman!: string;

  @ApiProperty()
  shippingToman!: string;

  @ApiProperty()
  customerReceiptsToman!: string;

  @ApiProperty()
  customerRefundsToman!: string;

  @ApiProperty()
  cashInToman!: string;

  @ApiProperty()
  cashOutToman!: string;

  @ApiProperty()
  openOrderCount!: number;

  @ApiProperty()
  estimatedIncomeTaxToman!: string;

  @ApiProperty({ type: AccountingPeriodTotalsDto })
  total!: AccountingPeriodTotalsDto;

  @ApiProperty({ type: [AccountingPeriodTotalsDto] })
  channels!: AccountingPeriodTotalsDto[];

  @ApiProperty({ type: [AccountingPeriodLineDto] })
  allocations!: AccountingPeriodLineDto[];

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  sourceLabels!: Record<string, string>;

  @ApiProperty({ type: [AccountingPeriodReviewCheckDto] })
  checks!: AccountingPeriodReviewCheckDto[];
}

export class AccountingPeriodStateDto {
  @ApiProperty()
  month!: string;

  @ApiProperty()
  endDay!: string;

  @ApiProperty()
  version!: number;

  @ApiProperty({ type: String, nullable: true })
  closedAt!: string | null;

  @ApiProperty()
  costReviewed!: boolean;

  @ApiProperty()
  taxReviewed!: boolean;

  @ApiProperty({ type: AccountingPeriodReportDto })
  report!: AccountingPeriodReportDto;
}

export class AccountingPeriodEntryResultDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  journalId!: string | null;
}

export class AccountingPeriodMutationResultDto {
  @ApiProperty()
  month!: string;

  @ApiProperty()
  version!: number;
}

export class AccountingPeriodHistoryRowDto {
  @ApiProperty()
  action!: string;

  @ApiProperty()
  reason!: string;

  @ApiProperty({ format: 'uuid' })
  actorId!: string;

  @ApiProperty({ format: 'date-time' })
  createdAt!: string;
}

export class AccountingPeriodEvidenceRowDto extends AccountingPeriodEntryResultDto {
  @ApiProperty({ format: 'date' })
  effectiveDay!: string;

  @ApiProperty({ type: String, nullable: true, format: 'date' })
  originalPeriodDay!: string | null;

  @ApiProperty({ enum: FinancePeriodEntryKind })
  kind!: FinancePeriodEntryKind;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  supplierId!: string | null;

  @ApiProperty()
  amountToman!: string;

  @ApiProperty()
  evidence!: string;

  @ApiProperty()
  reason!: string;
}

export class AccountingPeriodHistoryDto {
  @ApiProperty({ type: [AccountingPeriodHistoryRowDto] })
  revisions!: AccountingPeriodHistoryRowDto[];

  @ApiProperty({ type: [AccountingPeriodEvidenceRowDto] })
  entries!: AccountingPeriodEvidenceRowDto[];

  @ApiProperty()
  totalEntries!: number;
}

export class FinanceDashboardPointDto {
  @ApiProperty({ format: 'date' })
  from!: string;

  @ApiProperty({ format: 'date' })
  to!: string;

  @ApiProperty({ type: String, nullable: true })
  salesToman!: string | null;

  @ApiProperty({ type: AccountingAmountDto })
  beforeTax!: AccountingAmountDto;
}

export class FinanceDashboardActivityDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  source!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiProperty()
  amountToman!: string;
}

export class FinanceDashboardDto {
  @ApiProperty({ type: AccountingPeriodReportDto })
  report!: AccountingPeriodReportDto;

  @ApiProperty({ type: AccountingAmountDto })
  beforeTax!: AccountingAmountDto;

  @ApiProperty({ enum: ['DAY', 'WEEK', 'MONTH'], enumName: 'FinanceDashboardInterval' })
  interval!: 'DAY' | 'WEEK' | 'MONTH';

  @ApiProperty({ type: [FinanceDashboardPointDto] })
  trend!: FinanceDashboardPointDto[];

  @ApiProperty({ type: [FinanceDashboardActivityDto] })
  activity!: FinanceDashboardActivityDto[];

  @ApiProperty()
  hasData!: boolean;
}
