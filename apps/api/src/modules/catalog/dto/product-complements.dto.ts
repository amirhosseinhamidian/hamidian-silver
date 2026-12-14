import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
} from 'class-validator';
import { ProductStatus } from '../../../generated/prisma/enums';
import { CATALOG_ATTRIBUTE_CODE } from './catalog-attribute.dto';
import { PublicCatalogProductSummaryDto } from './public-catalog-response.dto';

export class ProductComplementRuleInputDto {
  @IsUUID('4')
  sourceCategoryId!: string;

  @IsUUID('4')
  targetCategoryId!: string;

  @IsInt()
  @Min(0)
  @Max(10_000)
  priority!: number;

  @ApiProperty({ type: Boolean })
  @Type(() => Object)
  @IsBoolean()
  isActive!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(CATALOG_ATTRIBUTE_CODE)
  sourceAbsentAttributeCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(CATALOG_ATTRIBUTE_CODE)
  sourceOpeningAttributeCode?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Matches(CATALOG_ATTRIBUTE_CODE)
  targetWidthAttributeCode?: string | null;

  @ApiProperty({ type: Boolean })
  @Type(() => Object)
  @IsBoolean()
  requireKnownFit!: boolean;
}

export class ProductComplementRuleDto extends ProductComplementRuleInputDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
}

export class ProductComplementTargetDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  name!: string;

  slug!: string;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;
}

export class PublicComplementsQueryDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  @Matches(/^[^\0]+$/u, { each: true })
  sources!: string[];

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  @Matches(/^[^\0]+$/u, { each: true })
  excluded?: string[];
}

export class PublicComplementDto {
  @ApiProperty({ type: () => PublicCatalogProductSummaryDto })
  product!: PublicCatalogProductSummaryDto;

  sourceSlug!: string;
}
