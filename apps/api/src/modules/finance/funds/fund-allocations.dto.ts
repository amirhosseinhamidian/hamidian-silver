import { ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, Matches } from 'class-validator';
import { FundAllocationMode } from '../../../generated/prisma/enums';
import { AccountingAmountDto } from '../dto/period-accounting.dto';
import { CreateFinanceFundDto } from './finance-funds.dto';

const civilDay = /^\d{4}-\d{2}-\d{2}$/;
const wholeToman = /^(?:0|[1-9]\d{0,17})$/;

export class FundAllocationQueryDto {
  @ApiPropertyOptional({ format: 'date' })
  @IsOptional()
  @IsString()
  @Matches(civilDay)
  month?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @Matches(wholeToman)
  liquidityToman?: string;
}

export class ApproveFundAllocationDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  id!: string;

  @ApiProperty({ format: 'date' })
  @IsString()
  @Matches(civilDay)
  month!: string;

  @ApiProperty()
  @IsString()
  @Matches(/^[a-f0-9]{64}$/)
  revision!: string;

  @ApiProperty({ type: String })
  @IsString()
  @Matches(wholeToman)
  liquidityToman!: string;

  @ApiProperty()
  @IsString()
  @Length(1, 160)
  evidence!: string;
}

export class SetFundAllocationRuleDto extends PickType(CreateFinanceFundDto, [
  'allocationMode',
  'allocationValue',
] as const) {
  @ApiProperty()
  @IsString()
  @Length(1, 500)
  reason!: string;
}

export const allocationBlockers = [
  'MONTH_OPEN',
  'INCOMPLETE',
  'NO_PROFIT',
  'NO_PROPOSAL',
  'PERCENT_LIMIT',
  'PROFIT_LIMIT',
  'LIQUIDITY_UNKNOWN',
  'LIQUIDITY_LIMIT',
  'LEDGER_UNAVAILABLE',
] as const;

export class FundAllocationLineDto {
  @ApiProperty({ format: 'uuid' })
  fundId!: string;

  @ApiProperty()
  fundName!: string;

  @ApiProperty({ enum: FundAllocationMode, enumName: 'FundAllocationMode' })
  allocationMode!: FundAllocationMode;

  @ApiProperty()
  allocationValue!: string;

  @ApiProperty({ type: String, nullable: true })
  amountToman!: string | null;
}

export class FundAllocationApprovalDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ format: 'date' })
  month!: string;

  @ApiProperty()
  profitToman!: string;

  @ApiProperty()
  estimated!: boolean;

  @ApiProperty()
  liquidityToman!: string;

  @ApiProperty()
  evidence!: string;

  @ApiProperty({ format: 'uuid' })
  actorId!: string;

  @ApiProperty({ format: 'uuid' })
  journalId!: string;

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;

  @ApiProperty({ type: [FundAllocationLineDto] })
  lines!: FundAllocationLineDto[];
}

export class FundAllocationPreviewDto {
  @ApiProperty({ format: 'date' })
  month!: string;

  @ApiProperty({ format: 'date' })
  endDay!: string;

  @ApiProperty({ format: 'date', nullable: true, type: String })
  previousMonth!: string | null;

  @ApiProperty({ type: AccountingAmountDto })
  profit!: AccountingAmountDto;

  @ApiProperty()
  totalPercent!: string;

  @ApiProperty()
  totalToman!: string;

  @ApiProperty()
  revision!: string;

  @ApiProperty({ type: [FundAllocationLineDto] })
  lines!: FundAllocationLineDto[];

  @ApiProperty({ enum: allocationBlockers, isArray: true, enumName: 'FundAllocationBlocker' })
  blockers!: (typeof allocationBlockers)[number][];

  @ApiProperty({ type: FundAllocationApprovalDto, nullable: true })
  approval!: FundAllocationApprovalDto | null;
}
