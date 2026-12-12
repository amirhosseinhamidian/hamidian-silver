import { ApiProperty, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsUUID, ValidateNested } from 'class-validator';
import { CreateProductDto, CreateProductFormVariantDto } from './create-product.dto';

class DuplicateProductVariantDto extends OmitType(CreateProductFormVariantDto, [
  'initialInventory',
] as const) {}

export class DuplicateProductDto extends OmitType(CreateProductDto, [
  'idempotencyKey',
  'variants',
  'status',
  'media',
  'mediaSessionId',
  'supplierImportDraftId',
  'seoCanonicalPath',
  'seoOgMediaId',
  'seoNoIndex',
] as const) {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  idempotencyKey!: string;

  @IsArray()
  @ArrayMinSize(1)
  @ValidateNested({ each: true })
  @Type(() => DuplicateProductVariantDto)
  variants!: DuplicateProductVariantDto[];
}
