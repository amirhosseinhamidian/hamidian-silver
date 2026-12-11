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
import {
  PlatingType,
  ProductKind,
  ProductPurchaseMode,
  ProductStatus,
  SizeMode,
  VariantInventoryMode,
} from '../../../generated/prisma/enums';
import { PRODUCT_SEO_CANONICAL_PATH_PATTERN } from '../../seo/seo-validation';
import { ProductTypedAttributeInputDto } from './catalog-attribute.dto';

export class ProductVariantComponentInputDto {
  @IsString()
  @Length(1, 100)
  componentSku!: string;

  @IsInt()
  @Min(1)
  quantity!: number;
}

export class CreateProductVariantDto {
  @IsString()
  @Length(1, 100)
  sku!: string;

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
  @ArrayUnique((item: ProductVariantComponentInputDto) => item.componentSku.trim().toLowerCase())
  @ValidateNested({ each: true })
  @Type(() => ProductVariantComponentInputDto)
  components?: ProductVariantComponentInputDto[];
}

export class CreateProductMediaDto {
  @IsUUID('4')
  mediaId!: string;

  @IsOptional()
  @Min(0)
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

export class CreateProductDto {
  @IsEnum(ProductKind, { message: 'نوع کالا را مشخص کنید.' })
  kind!: ProductKind;

  @IsOptional()
  @IsUUID('4')
  supplierImportDraftId?: string;

  @IsString()
  @Length(1, 200)
  name!: string;

  @IsString()
  @Length(1, 220)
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
  @Type(() => CreateProductVariantDto)
  variants!: CreateProductVariantDto[];

  @IsOptional()
  @IsArray()
  @ArrayUnique((item: CreateProductMediaDto) => item.mediaId)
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
