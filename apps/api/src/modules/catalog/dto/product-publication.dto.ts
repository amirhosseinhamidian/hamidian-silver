import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  ProductKind,
  ProductPurchaseMode,
  SizeMode,
  VariantInventoryMode,
} from '../../../generated/prisma/enums';
import { ProductTypedAttributeInputDto } from './catalog-attribute.dto';

export class PublicationIssueDto {
  code!: string;
  target!: string;
  message!: string;

  @ApiPropertyOptional()
  variantId?: string;

  @ApiPropertyOptional()
  attributeCode?: string;
}

export class ProductPublicationQualityDto {
  completed!: number;
  total!: number;
  percent!: number;

  @ApiProperty({ type: [PublicationIssueDto] })
  blockers!: PublicationIssueDto[];

  @ApiProperty({ type: [PublicationIssueDto] })
  warnings!: PublicationIssueDto[];
}

class PublicationComponentDto {
  @IsString()
  @Length(1, 120)
  variantId!: string;

  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  quantity!: number;
}

class PublicationVariantDto {
  @IsString()
  @Length(1, 120)
  id!: string;

  @IsString()
  @MaxLength(100)
  sku!: string;

  @IsBoolean()
  active!: boolean;

  @IsEnum(VariantInventoryMode)
  inventoryMode!: VariantInventoryMode;

  @IsOptional()
  @IsUUID('4')
  sizeId?: string;

  @IsOptional()
  @IsNumber()
  weightGrams?: number;

  @IsOptional()
  @IsInt()
  lengthMm?: number;

  @IsOptional()
  @IsInt()
  salePriceToman?: number;

  @IsOptional()
  @IsInt()
  compareAtPriceToman?: number;

  @IsOptional()
  @IsUUID('4')
  stockWarehouseId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(2_147_483_647)
  stockQuantity?: number;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PublicationComponentDto)
  components!: PublicationComponentDto[];
}

export class PreviewProductPublicationDto {
  @IsString()
  @MaxLength(220)
  name!: string;

  @IsString()
  @MaxLength(220)
  slug!: string;

  @IsOptional()
  @IsEnum(ProductKind)
  kind?: ProductKind;

  @IsEnum(SizeMode)
  sizeMode!: SizeMode;

  @IsEnum(ProductPurchaseMode)
  purchaseMode!: ProductPurchaseMode;

  @IsArray()
  @ArrayMaxSize(100)
  @IsUUID('4', { each: true })
  categoryIds!: string[];

  @IsOptional()
  @IsUUID('4')
  primaryCategoryId?: string;

  @IsOptional()
  @IsUUID('4')
  supplierImportDraftId?: string;

  @IsOptional()
  @IsInt()
  salePriceToman?: number;

  @IsOptional()
  @IsInt()
  compareAtPriceToman?: number;

  @IsInt()
  @Min(0)
  @Max(12)
  primaryImageCount!: number;

  @IsArray()
  @ArrayMaxSize(100)
  @ValidateNested({ each: true })
  @Type(() => PublicationVariantDto)
  variants!: PublicationVariantDto[];

  @IsArray()
  @ArrayMaxSize(128)
  @ValidateNested({ each: true })
  @Type(() => ProductTypedAttributeInputDto)
  typedAttributes!: ProductTypedAttributeInputDto[];
}
