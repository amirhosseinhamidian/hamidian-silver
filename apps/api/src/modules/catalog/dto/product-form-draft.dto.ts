import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { PRODUCT_MEDIA_LIMIT } from '../../../config/media-storage';
import { AdminCatalogMediaDto } from './admin-catalog-media.dto';

export class ProductFormDraftImageDto {
  @IsString()
  @Length(1, 120)
  id!: string;

  @ApiProperty({ enum: ['local', 'supplier'] })
  @IsIn(['local', 'supplier'])
  kind!: 'local' | 'supplier';

  @IsString()
  @MaxLength(255)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  altText?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  uploadId?: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(PRODUCT_MEDIA_LIMIT - 1)
  sourceIndex?: number;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  sourceImageUrl?: string;
}

export class SaveProductFormDraftDto {
  @ApiProperty({ enum: [1] })
  @IsIn([1])
  schemaVersion!: 1;

  @IsInt()
  @Min(0)
  @Max(2_000_000_000)
  expectedVersion!: number;

  @ApiProperty({ type: Object, additionalProperties: true })
  @IsObject()
  payload!: Record<string, unknown>;

  @IsArray()
  @ArrayMaxSize(PRODUCT_MEDIA_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => ProductFormDraftImageDto)
  images!: ProductFormDraftImageDto[];

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  supplierDraftId?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  duplicateFromId?: string;
}

export class ProductFormDraftSummaryDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;
  title!: string;
  version!: number;
  updatedAt!: Date;
  expiresAt!: Date;
}

export class ProductFormDraftDto extends ProductFormDraftSummaryDto {
  schemaVersion!: number;

  @ApiProperty({ type: Object, additionalProperties: true })
  payload!: Record<string, unknown>;

  @ApiProperty({ type: [ProductFormDraftImageDto] })
  images!: ProductFormDraftImageDto[];

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  supplierDraftId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  duplicateFromId!: string | null;

  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  productId!: string | null;

  @ApiPropertyOptional({ type: AdminCatalogMediaDto, nullable: true })
  seoImage?: AdminCatalogMediaDto | null;
}

export class ProductFormDraftListQueryDto {
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100_000)
  page?: number;
}

export class ProductFormDraftPageDto {
  @ApiProperty({ type: [ProductFormDraftSummaryDto] })
  items!: ProductFormDraftSummaryDto[];
  total!: number;
  page!: number;
  limit!: number;
}

export class ProductFormDraftVersionQueryDto {
  @IsInt()
  @Min(1)
  version!: number;
}
