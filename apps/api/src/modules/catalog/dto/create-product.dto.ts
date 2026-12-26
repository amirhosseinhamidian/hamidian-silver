import { ProductSourcingDto } from '../../pricing/dto/product-sourcing.dto';
import { ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  Max,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { INT32_MAX } from '../../../common/int32';
import { PRODUCT_MEDIA_LIMIT } from '../../../config/media-storage';
import {
  PlatingType,
  ProductKind,
  ProductPurchaseMode,
  ProductStatus,
  SizeMode,
  VariantInventoryMode,
} from '../../../generated/prisma/enums';
import { SKU_SUGGESTION_PATTERN } from '../catalog-variant-sku';
import { PRODUCT_SEO_CANONICAL_PATH_PATTERN } from '../../seo/seo-validation';
import { PRODUCT_SLUG_PATTERN, PRODUCT_SLUG_PATTERN_MESSAGE } from '../product-identity';
import { ProductTypedAttributeInputDto } from './catalog-attribute.dto';

export class ProductVariantComponentInputDto {
  @IsString()
  @Length(1, 100)
  componentSku!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class ProductInitialInventoryDto {
  @IsOptional()
  @IsUUID('4')
  warehouseId?: string;

  @ApiPropertyOptional({ type: 'integer', nullable: true, minimum: 0, maximum: INT32_MAX })
  @Type(() => Object)
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INT32_MAX)
  quantity?: number | null;
}

export class CreateProductVariantDto {
  @ApiPropertyOptional({ type: () => ProductInitialInventoryDto, nullable: true })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => ProductInitialInventoryDto)
  initialInventory?: ProductInitialInventoryDto | null;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Length(1, 100)
  sku?: string;

  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsString()
  @Matches(SKU_SUGGESTION_PATTERN)
  skuSuggestion?: string;

  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;

  @IsOptional()
  @IsString()
  @Length(1, 150)
  name?: string;

  @IsOptional()
  @IsUUID('4')
  sizeId?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  weightGrams?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100000)
  lengthMm?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePriceToman?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  compareAtPriceToman?: number;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @IsOptional()
  @IsEnum(VariantInventoryMode)
  inventoryMode?: VariantInventoryMode;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @ArrayUnique((item: ProductVariantComponentInputDto) =>
    typeof item?.componentSku === 'string' ? item.componentSku.trim().toLowerCase() : undefined,
  )
  @ValidateNested({ each: true })
  @Type(() => ProductVariantComponentInputDto)
  components?: ProductVariantComponentInputDto[];
}

export class CreateProductFormComponentDto {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  componentSku?: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  componentDraftRowId?: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateProductFormVariantDto extends OmitType(CreateProductVariantDto, [
  'components',
  'idempotencyKey',
] as const) {
  @IsOptional()
  @IsString()
  @Length(1, 100)
  draftRowId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateProductFormComponentDto)
  components?: CreateProductFormComponentDto[];
}

export class CatalogSkuSuggestionsDto {
  @IsInt()
  @Min(1)
  @Max(100)
  count!: number;
}

export class CatalogSkuSuggestionsResultDto {
  skus!: string[];
}

export class CreateProductMediaDto {
  @IsUUID('4')
  mediaId!: string;

  @IsOptional()
  @IsBoolean()
  staged?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(INT32_MAX)
  sortOrder?: number;

  @IsOptional()
  @IsBoolean()
  isPrimary?: boolean;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  altText?: string;
}

export class ProductAttributeInputDto {
  @IsString()
  @Length(1, 100)
  key!: string;

  @IsString()
  @Length(1, 500)
  value!: string;

  @IsInt()
  @Min(1)
  sortOrder!: number;
}

export class CreateProductDto extends ProductSourcingDto {
  @ApiPropertyOptional({ format: 'uuid', description: 'برای ثبت موجودی اولیه الزامی است.' })
  @IsOptional()
  @IsUUID('4')
  idempotencyKey?: string;

  @IsOptional()
  @IsUUID('4')
  mediaSessionId?: string;

  @IsOptional()
  @IsUUID('4')
  formDraftId?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  formDraftVersion?: number;

  @IsEnum(ProductKind, { message: 'نوع کالا را مشخص کنید.' })
  kind!: ProductKind;

  @IsOptional()
  @IsUUID('4')
  supplierImportDraftId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  relatedProductIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  complementProductIds?: string[];

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsString()
  @Length(1, 220)
  @Matches(PRODUCT_SLUG_PATTERN, { message: PRODUCT_SLUG_PATTERN_MESSAGE })
  slug!: string;

  @IsOptional()
  @IsString()
  shortDescription?: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(200)
  seoTitle?: string;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  seoDescription?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  @Matches(PRODUCT_SEO_CANONICAL_PATH_PATTERN)
  seoCanonicalPath?: string;

  @IsOptional()
  @IsBoolean()
  seoNoIndex?: boolean;

  @IsOptional()
  @IsUUID('4')
  seoOgMediaId?: string;

  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  @IsOptional()
  @IsEnum(ProductPurchaseMode)
  purchaseMode?: ProductPurchaseMode;

  @IsEnum(SizeMode)
  sizeMode!: SizeMode;

  @IsOptional()
  @IsEnum(PlatingType)
  defaultPlatingType?: PlatingType;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsEnum(PlatingType, { each: true })
  platingTypes?: PlatingType[];

  @IsOptional()
  @IsUUID('4')
  brandId?: string;

  @IsOptional()
  @IsUUID('4')
  countryId?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  salePriceToman?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  compareAtPriceToman?: number;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsUUID('4')
  primaryCategoryId?: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => CreateProductFormVariantDto)
  variants!: CreateProductFormVariantDto[];

  @IsOptional()
  @ApiPropertyOptional({ type: () => [CreateProductMediaDto], maxItems: PRODUCT_MEDIA_LIMIT })
  @IsArray()
  @ArrayMaxSize(PRODUCT_MEDIA_LIMIT)
  @ArrayUnique((item: CreateProductMediaDto) => item?.mediaId)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => CreateProductMediaDto)
  media?: CreateProductMediaDto[];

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
}
