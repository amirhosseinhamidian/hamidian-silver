import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsInt,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  Min,
  NotEquals,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { INT32_MAX, INT32_MIN } from '../../../common/int32';

export class ExpectedInventoryDto {
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(INT32_MAX)
  onHand!: number;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(INT32_MAX)
  reserved!: number;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  @ValidateIf((_, value: unknown) => value !== null)
  @IsISO8601({ strict: true })
  updatedAt!: string | null;
}

export class AdjustStockDto {
  @IsUUID('4')
  warehouseId!: string;

  @IsUUID('4')
  variantId!: string;

  @IsInt()
  @Min(INT32_MIN)
  @Max(INT32_MAX)
  @NotEquals(0)
  onHandDelta!: number;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  reason?: string;

  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ExpectedInventoryDto)
  expected?: ExpectedInventoryDto;
}
