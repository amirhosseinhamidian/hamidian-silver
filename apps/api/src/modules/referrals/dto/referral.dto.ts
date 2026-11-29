import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, Matches, Max, Min } from 'class-validator';

const statuses = ['PENDING', 'FIRST_PURCHASE_CONFIRMED', 'EXPIRED'] as const;
const acceptedCodePattern = /^([A-Z0-9]{8}|[A-Za-z0-9_-]{24})$/;
export const shortReferralCodePattern = /^[A-Z0-9]{8}$/;

const rewardStatuses = [
  'AWAITING_PURCHASE',
  'PENDING',
  'IN_REVIEW',
  'ISSUED',
  'INELIGIBLE',
  'EXPIRED',
] as const;

export class ReferralClaimDto {
  @ApiProperty({ minLength: 8, maxLength: 24, pattern: acceptedCodePattern.source })
  @IsString()
  @Type(() => Object)
  @Matches(acceptedCodePattern)
  code!: string;
}

export class ReferralPageQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 10_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  page?: number;
}

export class IssuedReferralCodeDto {
  @ApiProperty({ minLength: 8, maxLength: 8, pattern: shortReferralCodePattern.source })
  code!: string;
}

export class ReferralLinkValidityDto {
  @ApiProperty()
  valid!: boolean;
}

export class ReferralHistoryItemDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: [...statuses] })
  status!: (typeof statuses)[number];

  @ApiProperty({ format: 'date-time' })
  claimedAt!: string;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  firstPaidAt!: string | null;

  @ApiPropertyOptional({
    enum: [...rewardStatuses],
    description: 'Referrer reward status for an outgoing referral.',
  })
  rewardStatus?: (typeof rewardStatuses)[number];
}

export class ReceivedReferralDto extends ReferralHistoryItemDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  firstOrderId!: string | null;
}

class OutgoingReferralPageDto {
  @ApiProperty({ type: () => [ReferralHistoryItemDto] })
  items!: ReferralHistoryItemDto[];
  page!: number;
  hasMore!: boolean;
}

export class ReferralOverviewDto {
  enabled!: boolean;
  referrerEligible!: boolean;
  hasPriorPurchase!: boolean;
  attributionDays!: number;

  @ApiProperty({ type: String, nullable: true, pattern: shortReferralCodePattern.source })
  code!: string | null;

  @ApiProperty({ type: () => ReceivedReferralDto, nullable: true })
  incoming!: ReceivedReferralDto | null;

  @ApiProperty({ type: () => OutgoingReferralPageDto })
  outgoing!: OutgoingReferralPageDto;
}

export class ReferralCheckoutAvailabilityDto {
  available!: boolean;
}
