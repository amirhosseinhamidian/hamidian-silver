import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsOptional, IsString, IsUUID, Length } from 'class-validator';
import { ProductStatus } from '../../../generated/prisma/enums';

export class ProductIdentityCheckDto {
  @IsString()
  @Length(1, 200)
  name!: string;

  @IsString()
  @Length(1, 220)
  slug!: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  productId?: string;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  supplierImportDraftId?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  skus?: string[];
}

export class SimilarProductDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  name!: string;
  slug!: string;

  @ApiProperty({ enum: ProductStatus })
  status!: ProductStatus;

  @ApiProperty({ minimum: 0, maximum: 100 })
  score!: number;

  exact!: boolean;
}

export class ProductIdentityCheckResultDto {
  @ApiProperty({ type: [SimilarProductDto] })
  similarProducts!: SimilarProductDto[];

  slugConflict!: boolean;
  supplierConflict!: boolean;

  @ApiProperty({ type: [String] })
  conflictingSkus!: string[];
}
