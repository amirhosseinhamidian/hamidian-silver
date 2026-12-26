import { ApiPropertyOptional } from '@nestjs/swagger';
import { SupplierPurchasePriceMode } from '../../../generated/prisma/enums';
import { IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, Max, Min } from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';

export class SetProductSupplierDto {
  @ApiPropertyOptional({ type: Number, nullable: true })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  supplierPriceToman?: number | null;

  @IsOptional()
  @IsEnum(SupplierPurchasePriceMode)
  priceMode?: SupplierPurchasePriceMode;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  @Max(10000)
  markupPercent?: number | null;

  @IsOptional()
  @IsBoolean()
  isPreferred?: boolean;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
