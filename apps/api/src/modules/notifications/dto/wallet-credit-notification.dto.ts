import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsInt, Max, Min, ValidateIf } from 'class-validator';

class WalletNotificationPreferences {
  @Type(() => Object)
  @IsBoolean()
  activationSmsEnabled!: boolean;

  @Type(() => Object)
  @IsBoolean()
  expiryInAppEnabled!: boolean;
}

export class WalletNotificationPreferencesDto extends WalletNotificationPreferences {
  @ApiPropertyOptional({ type: Boolean })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  expirySmsEnabled?: boolean;
}

export class UpdateWalletNotificationSettingsDto extends WalletNotificationPreferencesDto {
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(2_147_483_646)
  expectedVersion!: number;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(1440)
  activationIntervalMinutes!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(90)
  expiryNoticeDays!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(90)
  expiryUrgentDays!: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 90 })
  @ValidateIf((_object, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(90)
  expirySmsNoticeDays?: number;
}

export class WalletNotificationSettingsDto extends WalletNotificationPreferences {
  expirySmsEnabled!: boolean;
  version!: number;
  activationIntervalMinutes!: number;
  expiryNoticeDays!: number;
  expiryUrgentDays!: number;
  activationSmsPreview!: string;
  activationTemplateAvailable!: boolean;
  expiryTemplateAvailable!: boolean;
  expirySmsNoticeDays!: number;
  expirySmsPreview!: string;
}

export const walletNoticeKinds = [
  'GRANT',
  'ACTIVATE',
  'CAPTURE',
  'EXPIRE',
  'REVOKE_GRANT',
  'REVERSE_CAPTURE',
] as const;

export class WalletActivityNoticeDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: [...walletNoticeKinds] }) kind!: (typeof walletNoticeKinds)[number];
  @ApiProperty({ format: 'date-time' }) recordedAt!: string;
  amountToman!: number;
  expiredToman!: number;
}

class WalletExpiryReminderDto {
  urgent!: boolean;
  amountToman!: number;
  remainingMilliseconds!: number;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}

export class WalletCustomerNotificationsDto extends WalletNotificationPreferences {
  expirySmsEnabled!: boolean;
  smsAvailable!: boolean;
  expiryReminderAvailable!: boolean;
  expiryNoticeDays!: number;
  expirySmsAvailable!: boolean;
  expirySmsNoticeDays!: number;

  @ApiProperty({ type: () => WalletActivityNoticeDto, isArray: true })
  activity!: WalletActivityNoticeDto[];

  @ApiProperty({ type: WalletExpiryReminderDto, nullable: true })
  expiryReminder!: WalletExpiryReminderDto | null;
}
