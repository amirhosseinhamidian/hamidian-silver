import { ProductSourcingDto } from '../../pricing/dto/product-sourcing.dto';
import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsISO8601,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  IsEnum,
  Length,
  Matches,
  MaxLength,
  Max,
  Min,
  ValidateNested,
  ValidateIf,
} from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';
import { PlatingType, ProductKind, ProductPurchaseMode } from '../../../generated/prisma/enums';
import { PRODUCT_SEO_CANONICAL_PATH_PATTERN } from '../../seo/seo-validation';
import { CATALOG_ATTRIBUTE_CODE, ProductTypedAttributeInputDto } from './catalog-attribute.dto';
import { ProductAttributeInputDto } from './create-product.dto';

export class CatalogSingleVariantPriceReviewDto {
  @IsUUID('4')
  id!: string;

  @IsISO8601({ strict: true, strictSeparator: true })
  expectedUpdatedAt!: string;
}

export class CatalogProductPriceReviewDto {
  @ApiProperty({ type: 'integer', minimum: 0, maximum: TOMAN_INT_MAX, nullable: true })
  @ValidateIf((_, value: unknown) => value !== null)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  expectedSalePriceToman!: number | null;

  @ApiProperty({ type: 'integer', minimum: 0, maximum: TOMAN_INT_MAX, nullable: true })
  @ValidateIf((_, value: unknown) => value !== null)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  expectedCompareAtPriceToman!: number | null;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CatalogSingleVariantPriceReviewDto)
  singleVariant?: CatalogSingleVariantPriceReviewDto;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsBoolean()
  synchronizeSale?: boolean;
}

export class UpdateProductDto extends ProductSourcingDto {
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  complementProductIds?: string[];

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsEnum(ProductKind)
  kind?: ProductKind;

  @IsOptional()
  @IsEnum(ProductPurchaseMode)
  purchaseMode?: ProductPurchaseMode;

  @IsOptional()
  @IsEnum(PlatingType)
  defaultPlatingType?: PlatingType | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsEnum(PlatingType, { each: true })
  platingTypes?: PlatingType[];
  @IsOptional()
  @IsString()
  @Length(1, 200)
  name?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 220)
  slug?: string;

  @IsOptional()
  @IsString()
  shortDescription?: string | null;

  @IsOptional()
  @IsString()
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  seoTitle?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  seoDescription?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Matches(PRODUCT_SEO_CANONICAL_PATH_PATTERN)
  seoCanonicalPath?: string | null;

  @IsOptional()
  @IsBoolean()
  seoNoIndex?: boolean;

  @IsOptional()
  @IsUUID('4')
  seoOgMediaId?: string | null;

  @IsOptional()
  @IsUUID('4')
  brandId?: string | null;

  @IsOptional()
  @IsUUID('4')
  countryId?: string | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePriceToman?: number | null;

  @IsOptional()
  @IsNumber()
  @Min(0)
  compareAtPriceToman?: number | null;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => CatalogProductPriceReviewDto)
  priceReview?: CatalogProductPriceReviewDto;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsUUID('4')
  primaryCategoryId?: string | null;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => ProductAttributeInputDto)
  attributes?: ProductAttributeInputDto[];

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique((attribute: ProductTypedAttributeInputDto) => attribute?.code)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => ProductTypedAttributeInputDto)
  typedAttributes?: ProductTypedAttributeInputDto[];

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  @Matches(CATALOG_ATTRIBUTE_CODE, { each: true })
  acknowledgedOutOfScopeAttributeCodes?: string[];
}
