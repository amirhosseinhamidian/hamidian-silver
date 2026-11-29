import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsIn, IsOptional, IsString, Length } from 'class-validator';
import {
  PurchaseRewardJobStatus,
  ReferralGrantRecipient,
  ReferralGrantStatus,
  WalletSource,
} from '../../../generated/prisma/enums';
import { WalletLedgerQueryDto } from './wallet.dto';

const issuanceQueueFilters = ['all', 'purchase', 'referral', 'errors'] as const;
const issuanceQueueStages = ['WAITING', 'DUE', 'ATTENTION', 'IN_PROGRESS', 'FINISHED'] as const;
const issuanceJobStatuses = [
  ...new Set([...Object.values(PurchaseRewardJobStatus), ...Object.values(ReferralGrantStatus)]),
];

export const issuanceQueueReasons = [
  'REVIEW_HOLD',
  'LEASE_EXPIRED',
  'LEASE_EXHAUSTED',
  'PROCESSING_FAILED',
  'PROCESSING_ERROR',
  'RISK_PENDING',
  'RECOVERY_DUE',
  'DELIVERY_PENDING',
  'RETURN_PENDING',
  'ORDER_INELIGIBLE',
  'POLICY_DISABLED',
  'POLICY_INELIGIBLE',
  'WALLET_POLICY_INELIGIBLE',
  'REFERRAL_COMBINATION_EXCLUDED',
  'EXISTING_PURCHASE_CREDIT',
  'NO_REWARD',
  'NO_PENDING_CREDIT',
  'CREDIT_EXPIRED',
  'ATTRIBUTION_EXPIRED',
  'BUYER_DISCOUNT_ALREADY_APPLIED',
  'RISK_REJECTED',
  'REFERRER_INELIGIBLE',
  'PROGRAM_DISABLED',
  'UNCONFIRMED',
  'NO_MATCH',
  'USE_LIMIT',
  'BUDGET_LIMIT',
  'VALUE_LIMIT',
  'ACTIVATED',
  'ISSUED',
  'CORRECTED',
  'OTHER',
] as const;

export class IssuanceQueueQueryDto extends WalletLedgerQueryDto {
  @ApiPropertyOptional({ enum: issuanceQueueFilters, default: 'all' })
  @IsOptional()
  @IsIn(issuanceQueueFilters)
  filter?: (typeof issuanceQueueFilters)[number];

  @ApiPropertyOptional({
    minLength: 1,
    maxLength: 36,
    description: 'Exact order number, order UUID, or referral attribution UUID.',
  })
  @IsOptional()
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @Type(() => Object)
  @IsString()
  @Length(1, 36)
  q?: string;
}

export class IssuanceQueueItemDto {
  @ApiProperty({ enum: WalletSource }) source!: WalletSource;
  @ApiProperty({ format: 'uuid' }) referenceId!: string;
  @ApiProperty({ type: String, nullable: true, format: 'uuid' }) orderId!: string | null;
  @ApiProperty({ type: String, nullable: true }) orderNumber!: string | null;
  @ApiProperty({ enum: ReferralGrantRecipient, nullable: true })
  recipient!: ReferralGrantRecipient | null;
  @ApiProperty({ enum: issuanceJobStatuses }) status!: (typeof issuanceJobStatuses)[number];
  @ApiProperty({ enum: issuanceQueueStages }) stage!: (typeof issuanceQueueStages)[number];
  @ApiProperty({ enum: issuanceQueueReasons, nullable: true })
  reason!: (typeof issuanceQueueReasons)[number] | null;
  attempts!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) lastAttemptAt!: string | null;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' }) nextRetryAt!: string | null;
  canRetry!: boolean;
}

export class IssuanceQueueEventDto {
  @ApiProperty({ enum: WalletSource }) source!: WalletSource;
  @ApiProperty({ format: 'date-time' }) occurredAt!: string;
}

export class IssuanceQueueSummaryDto {
  pending!: number;
  ready!: number;
  attention!: number;
  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  latestProcessingAt!: string | null;
  @ApiProperty({ type: () => IssuanceQueueEventDto, nullable: true })
  latestIssue!: IssuanceQueueEventDto | null;
}

export class IssuanceQueuePageDto {
  @ApiProperty({ format: 'date-time' }) asOf!: string;
  @ApiProperty({ type: () => IssuanceQueueSummaryDto }) summary!: IssuanceQueueSummaryDto;
  @ApiProperty({ type: () => [IssuanceQueueItemDto] }) items!: IssuanceQueueItemDto[];
  page!: number;
  pageSize!: number;
  total!: number;
}
