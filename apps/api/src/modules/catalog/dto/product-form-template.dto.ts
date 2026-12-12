import { Transform, Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { PlatingType } from '../../../generated/prisma/enums';
import { CATALOG_ATTRIBUTE_CODE, CatalogAttributeValueDto } from './catalog-attribute.dto';

export class ProductFormTemplateAttributeDto {
  @IsString()
  @Length(1, 64)
  @Matches(CATALOG_ATTRIBUTE_CODE)
  code!: string;

  @IsInt()
  @Min(1)
  definitionVersion!: number;

  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => CatalogAttributeValueDto)
  defaultValue?: CatalogAttributeValueDto;
}

export class SaveProductFormTemplateDto {
  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 100)
  title!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('4')
  categoryId?: string | null;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('4')
  sizeGroupId?: string | null;

  @ApiPropertyOptional({ enum: PlatingType, nullable: true })
  @IsOptional()
  @IsEnum(PlatingType)
  defaultPlatingType?: PlatingType | null;

  @Type(() => Object)
  @IsBoolean()
  isActive!: boolean;

  @Type(() => Object)
  @IsBoolean()
  isDefault!: boolean;

  @IsArray()
  @ArrayMaxSize(64)
  @ArrayUnique((item: ProductFormTemplateAttributeDto) => item?.code)
  @ValidateNested({ each: true })
  @Type(() => ProductFormTemplateAttributeDto)
  attributes!: ProductFormTemplateAttributeDto[];
}

export class UpdateProductFormTemplateDto extends SaveProductFormTemplateDto {
  @IsInt()
  @Min(1)
  expectedRevision!: number;
}

export class ProductFormTemplateDto extends SaveProductFormTemplateDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  revision!: number;
}

export class ProductFormTemplatesQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  page?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}

export class ProductFormTemplatePageDto {
  @ApiProperty({ type: [ProductFormTemplateDto] })
  items!: ProductFormTemplateDto[];
  page!: number;
  limit!: number;
  total!: number;
}
