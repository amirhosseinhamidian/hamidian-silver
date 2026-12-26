import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsInt, IsOptional, IsString, IsUUID, Length, Max, Min, ValidateIf } from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';

export class SetCampaignBasePriceDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: TOMAN_INT_MAX })
  @ValidateIf((_, value: unknown) => value !== null)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  baseToman!: number | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: TOMAN_INT_MAX })
  @ValidateIf((_, value: unknown) => value !== null)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  expectedBaseToman!: number | null;

  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @Type(() => Object)
  @IsString()
  @Length(1, 500)
  reason!: string;
}

export class CampaignBasePriceRowDto {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  variantId!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  ordinaryToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  baseToman!: number | null;

  valid!: boolean;
}

export class ProductCampaignBasePricesDto {
  @ApiProperty({ type: () => CampaignBasePriceRowDto })
  product!: CampaignBasePriceRowDto;

  @ApiProperty({ type: () => CampaignBasePriceRowDto, isArray: true })
  variants!: CampaignBasePriceRowDto[];
}
