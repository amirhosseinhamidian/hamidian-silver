import { ApiProperty } from '@nestjs/swagger';
import {
  IsBoolean,
  IsEnum,
  IsISO8601,
  IsInt,
  IsOptional,
  IsString,
  MaxLength,
  Min,
} from 'class-validator';
import { StoreMaintenanceMode } from '../../../generated/prisma/enums';
import { Transform } from 'class-transformer';

export class UpdateStoreMaintenanceDto {
  @ApiProperty({ enum: StoreMaintenanceMode })
  @IsEnum(StoreMaintenanceMode)
  mode!: StoreMaintenanceMode;

  @ApiProperty()
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsBoolean()
  websiteOrdersPaused!: boolean;

  @ApiProperty()
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsBoolean()
  newPaymentsPaused!: boolean;

  @ApiProperty()
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsBoolean()
  socialOrdersPaused!: boolean;

  @ApiProperty({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  message!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  @IsOptional()
  @IsISO8601({ strict: true })
  until!: string | null;

  @ApiProperty()
  @Transform(({ obj, key }) => (obj as Record<string, unknown>)[key])
  @IsInt()
  @Min(0)
  revision!: number;
}

export class PublicStoreMaintenanceDto {
  @ApiProperty({ enum: StoreMaintenanceMode })
  mode!: StoreMaintenanceMode;

  @ApiProperty()
  websiteOrdersPaused!: boolean;

  @ApiProperty()
  newPaymentsPaused!: boolean;

  @ApiProperty({ type: String, nullable: true })
  message!: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  until!: string | null;

  @ApiProperty({ type: String, nullable: true })
  contactPhone!: string | null;
}

export class AdminStoreMaintenanceDto extends UpdateStoreMaintenanceDto {
  @ApiProperty()
  openPaymentAttempts!: number;

  @ApiProperty()
  activeReservations!: number;

  @ApiProperty()
  canStopDatabase!: boolean;
}
