import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsDateString,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { WalletSource } from '../../../generated/prisma/enums';

const zonedTime = /T\d{2}:\d{2}.*(?:Z|[+-]\d{2}:\d{2})$/;

export class ExtendWalletExpiryDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  requestId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  lotId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString({ strict: true })
  @Matches(zonedTime)
  expectedExpiresAt!: string;

  @ApiProperty({ format: 'date-time' })
  @IsDateString({ strict: true })
  @Matches(zonedTime)
  expiresAt!: string;

  @ApiProperty({ minLength: 3, maxLength: 250 })
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(3, 250)
  reason!: string;
}

export class WalletExpiryQueryDto {
  @ApiPropertyOptional({ minimum: 1, maximum: 10_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  lotPage?: number;

  @ApiPropertyOptional({ minimum: 1, maximum: 10_000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(10_000)
  historyPage?: number;
}

class ExtendableWalletLotDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ enum: WalletSource }) source!: WalletSource;
  availableToman!: number;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
}

export class WalletExpiryExtensionDto {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) lotId!: string;
  @ApiProperty({ format: 'uuid' }) actorUserId!: string;
  @ApiProperty({ format: 'date-time' }) previousExpiresAt!: string;
  @ApiProperty({ format: 'date-time' }) expiresAt!: string;
  @ApiProperty({ format: 'date-time' }) recordedAt!: string;
  reason!: string;
}

export class WalletExpiryManagementDto {
  @ApiProperty({ type: () => ExtendableWalletLotDto, isArray: true })
  lots!: ExtendableWalletLotDto[];

  @ApiProperty({ type: () => WalletExpiryExtensionDto, isArray: true })
  history!: WalletExpiryExtensionDto[];

  hasMoreLots!: boolean;
  hasMoreHistory!: boolean;
}
