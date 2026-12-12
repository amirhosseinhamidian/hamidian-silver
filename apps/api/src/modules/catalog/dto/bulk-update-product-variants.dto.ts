import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsUUID,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

export class BulkProductVariantRowDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  variantId!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true, strictSeparator: true })
  expectedUpdatedAt!: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(9_999_999.999)
  weightGrams?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 1, maximum: 100_000 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100_000)
  lengthMm?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 0, maximum: 2_147_483_647 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  salePriceToman?: number;

  @ApiPropertyOptional({ type: 'integer', minimum: 0, maximum: 2_147_483_647 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  compareAtPriceToman?: number;
}

export class BulkUpdateProductVariantsDto {
  @ApiProperty({ type: () => [BulkProductVariantRowDto], minItems: 1, maxItems: 100 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique((row: BulkProductVariantRowDto) =>
    typeof row?.variantId === 'string' ? row.variantId.toLowerCase() : undefined,
  )
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BulkProductVariantRowDto)
  rows!: BulkProductVariantRowDto[];
}

export class BulkUpdateProductVariantsResultDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  updatedVariantIds!: string[];
}
