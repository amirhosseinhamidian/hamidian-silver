import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsInt,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Min,
  ValidateNested,
} from 'class-validator';
import { Type } from 'class-transformer';
import { PRODUCT_MEDIA_LIMIT } from '../../../config/media-storage';
import { AdminCatalogMediaDto } from './admin-catalog-media.dto';

export class SupplierProductImageUploadDto {
  @IsUUID('4')
  draftId!: string;

  @IsInt()
  @Min(0)
  index!: number;

  @IsOptional()
  @IsString()
  @Length(1, 2000)
  sourceImageUrl?: string;
}

export class ProductImageUploadResultDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: Date;
}

export class ProductGalleryImageResultDto extends AdminCatalogMediaDto {
  @ApiProperty() isPrimary!: boolean;
  @ApiProperty() sortOrder!: number;
  @ApiProperty() sizeBytes!: number;
  @ApiProperty({ type: String, nullable: true }) originalName!: string | null;
  @ApiProperty({ type: Number, nullable: true }) width!: number | null;
  @ApiProperty({ type: Number, nullable: true }) height!: number | null;
}

export class CancelProductImageUploadResultDto {
  @ApiProperty() cancelled!: boolean;
}

class ProductGalleryImageUploadDto {
  @IsUUID('4')
  id!: string;

  @IsOptional()
  @IsUUID('4')
  replaceMediaId?: string;

  @IsOptional()
  @IsString()
  @Length(1, 255)
  altText?: string;
}

export class AttachProductImageUploadsDto {
  @IsUUID('4')
  sessionId!: string;

  @IsUUID('4')
  idempotencyKey!: string;

  @IsArray()
  @ArrayUnique()
  @IsUUID('4', { each: true })
  expectedMediaIds!: string[];

  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(PRODUCT_MEDIA_LIMIT)
  @ValidateNested({ each: true })
  @Type(() => ProductGalleryImageUploadDto)
  images!: ProductGalleryImageUploadDto[];
}
