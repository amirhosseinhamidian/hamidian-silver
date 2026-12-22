import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsIn, IsInt, IsOptional, Max, Min } from 'class-validator';
import { OrderChannel } from '../../../generated/prisma/enums';
import {
  AccountingPeriodLineDto,
  AccountingPeriodReportQueryDto,
  AccountingPeriodTotalsDto,
} from './period-accounting.dto';

export class FinanceReportsRangeDto extends AccountingPeriodReportQueryDto {
  @ApiPropertyOptional({ enum: OrderChannel })
  @IsOptional()
  @IsEnum(OrderChannel)
  channel?: OrderChannel;
}

export class FinanceReportsPageQueryDto extends FinanceReportsRangeDto {
  @ApiPropertyOptional({ default: 1 })
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100_000)
  page = 1;
}

export class FinanceDocumentPackageQueryDto extends FinanceReportsRangeDto {
  @ApiPropertyOptional({ enum: ['present', 'missing'] })
  @IsIn(['present', 'missing'])
  @IsOptional()
  documentStatus?: 'present' | 'missing';
}

export class FinanceReportDocumentsQueryDto extends FinanceReportsPageQueryDto {
  @ApiPropertyOptional({ enum: ['present', 'missing'] })
  @IsIn(['present', 'missing'])
  @IsOptional()
  documentStatus?: 'present' | 'missing';
}

export class FinanceReportExportQueryDto extends FinanceReportsRangeDto {
  @ApiProperty({ enum: ['profit', 'cash'] })
  @IsIn(['profit', 'cash'])
  report!: 'profit' | 'cash';

  @ApiProperty({ enum: ['xlsx', 'pdf'] })
  @IsIn(['xlsx', 'pdf'])
  format!: 'xlsx' | 'pdf';
}

export class FinanceReportChannelDto extends AccountingPeriodTotalsDto {
  @ApiProperty()
  recognizedOrders!: number;
}

export class FinanceReportPerformanceDto {
  @ApiProperty({ type: AccountingPeriodTotalsDto })
  total!: AccountingPeriodTotalsDto;

  @ApiProperty({ type: [FinanceReportChannelDto] })
  channels!: FinanceReportChannelDto[];

  @ApiProperty({ type: [AccountingPeriodLineDto] })
  allocations!: AccountingPeriodLineDto[];

  @ApiProperty({ type: 'object', additionalProperties: { type: 'string' } })
  sourceLabels!: Record<string, string>;

  @ApiProperty({ enum: ['KNOWN', 'ESTIMATED', 'INCOMPLETE'] })
  quality!: 'KNOWN' | 'ESTIMATED' | 'INCOMPLETE';
}

export class FinanceReportCashRowDto {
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

  @ApiProperty()
  incomingToman!: string;

  @ApiProperty()
  outgoingToman!: string;

  @ApiProperty()
  direction!: string;

  @ApiProperty({ type: String, nullable: true })
  orderNumber!: string | null;

  @ApiProperty({ type: String, nullable: true })
  reference!: string | null;

  @ApiProperty({ type: String, nullable: true })
  journalId!: string | null;
}

class FinanceReportPageDto {
  @ApiProperty()
  total!: number;

  @ApiProperty()
  limit!: number;
}

export class FinanceReportCashDto extends FinanceReportPageDto {
  @ApiProperty()
  incomingToman!: string;

  @ApiProperty()
  outgoingToman!: string;

  @ApiProperty({ type: [FinanceReportCashRowDto] })
  rows!: FinanceReportCashRowDto[];
}

export class FinanceReportDocumentFileDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  ownerId!: string;

  @ApiProperty()
  owner!: string;

  @ApiProperty()
  mimeType!: string;

  @ApiProperty({ type: String, nullable: true })
  category!: string | null;
}

export class FinanceReportDocumentRowDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  source!: string;

  @ApiProperty()
  title!: string;

  @ApiProperty({ format: 'date' })
  day!: string;

  @ApiProperty({ type: [FinanceReportDocumentFileDto] })
  files!: FinanceReportDocumentFileDto[];
}

export class FinanceReportDocumentsDto extends FinanceReportPageDto {
  @ApiProperty()
  eligible!: number;

  @ApiProperty()
  present!: number;

  @ApiProperty({ type: [FinanceReportDocumentRowDto] })
  rows!: FinanceReportDocumentRowDto[];
}

export class FinanceReportPostingDto {
  @ApiProperty()
  accountRef!: string;

  @ApiProperty()
  side!: string;

  @ApiProperty()
  amountToman!: string;
}

export class FinanceReportLedgerRowDto {
  @ApiProperty()
  id!: string;

  @ApiProperty()
  kind!: string;

  @ApiProperty()
  sourceNamespace!: string;

  @ApiProperty()
  sourceId!: string;

  @ApiProperty({ format: 'date-time' })
  effectiveAt!: string;

  @ApiProperty()
  totalToman!: string;

  @ApiProperty({ type: String, nullable: true })
  evidenceRef!: string | null;
}

export class FinanceReportLedgerPageDto extends FinanceReportPageDto {
  @ApiProperty({ type: [FinanceReportLedgerRowDto] })
  rows!: FinanceReportLedgerRowDto[];
}

export class FinanceReportLedgerDto extends FinanceReportLedgerRowDto {
  @ApiProperty({ type: [FinanceReportPostingDto] })
  postings!: FinanceReportPostingDto[];
}
