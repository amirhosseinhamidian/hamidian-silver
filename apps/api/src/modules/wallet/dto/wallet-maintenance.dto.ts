import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsIn, IsOptional } from 'class-validator';
import {
  WalletReconciliationCode,
  WalletReconciliationSubject,
  WalletOperationKind,
} from '../../../generated/prisma/enums';
import { WalletLedgerQueryDto } from './wallet.dto';

export class WalletMaintenanceQueryDto extends WalletLedgerQueryDto {
  @ApiPropertyOptional({ enum: ['open', 'resolved'] })
  @IsOptional()
  @IsIn(['open', 'resolved'])
  status?: 'open' | 'resolved';
}

class WalletCommitmentTotalsDto {
  availableToman!: number;
  pendingToman!: number;
  reservedToman!: number;
  expiredToman!: number;
  capturedToman!: number;
  revokedToman!: number;
  awaitingExpiryToman!: number;
}

class WalletReconciliationIssueDto {
  @ApiProperty({ enum: WalletReconciliationSubject })
  subject!: WalletReconciliationSubject;

  @ApiProperty({ format: 'uuid' })
  subjectId!: string;

  @ApiProperty({ format: 'uuid' })
  userId!: string;

  @ApiProperty({ format: 'uuid' })
  orderId!: string;

  @ApiProperty({ type: String, nullable: true })
  orderNumber!: string | null;

  @ApiProperty({ enum: WalletReconciliationCode })
  code!: WalletReconciliationCode;

  @ApiProperty({ format: 'date-time' })
  detectedAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  resolvedAt!: string | null;
}

export class WalletMaintenanceReportDto {
  @ApiProperty({ format: 'date-time' })
  asOf!: string;

  enabled!: boolean;
  walletCustomers!: number;
  spendableToman!: number;
  expiringCustomers!: number;
  expiringToman!: number;

  @ApiProperty({ type: () => WalletCommitmentTotalsDto })
  totals!: WalletCommitmentTotalsDto;

  @ApiProperty({ type: () => [WalletReconciliationIssueDto] })
  issues!: WalletReconciliationIssueDto[];

  page!: number;
  hasMore!: boolean;
}

class WalletDashboardMonthDto {
  @ApiProperty({ example: '1405-09', description: 'Persian calendar month in Tehran' })
  month!: string;

  issuedToman!: number;
  capturedToman!: number;
}

class WalletDashboardActivityDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: WalletOperationKind })
  kind!: WalletOperationKind;

  @ApiProperty({ format: 'date-time' })
  recordedAt!: string;

  amountToman!: number;
}

export class WalletDashboardDto {
  @ApiProperty({ format: 'date-time' })
  asOf!: string;

  activeCustomers!: number;
  expiringInSevenDaysToman!: number;
  purchaseIssuedToman!: number;
  referralIssuedToman!: number;

  @ApiProperty({ type: () => [WalletDashboardMonthDto] })
  months!: WalletDashboardMonthDto[];

  @ApiProperty({ type: () => [WalletDashboardActivityDto] })
  activity!: WalletDashboardActivityDto[];
}

export class WalletOperationsQueryDto extends WalletLedgerQueryDto {
  @ApiPropertyOptional({ enum: [7, 30] })
  @IsOptional()
  @Type(() => Number)
  @IsIn([7, 30])
  days?: 7 | 30;
}

class WalletOperationTotalDto {
  @ApiProperty({ enum: WalletOperationKind })
  kind!: WalletOperationKind;

  count!: number;
  amountToman!: number;
}

class WalletOperationsDayDto {
  @ApiProperty({ format: 'date' })
  day!: string;

  issued!: number;
  activated!: number;
  returned!: number;
}

class WalletOperationHistoryItemDto extends WalletDashboardActivityDto {
  recordedByAdmin!: boolean;
}

export class WalletOperationsReportDto {
  @ApiProperty({ format: 'date-time' })
  asOf!: string;

  expiringCustomers!: number;
  expiringToman!: number;

  @ApiProperty({ type: () => [WalletOperationTotalDto] })
  totals!: WalletOperationTotalDto[];

  @ApiProperty({ type: () => [WalletOperationsDayDto] })
  daily!: WalletOperationsDayDto[];

  @ApiProperty({ type: () => [WalletOperationHistoryItemDto] })
  items!: WalletOperationHistoryItemDto[];

  page!: number;
  hasMore!: boolean;
}
