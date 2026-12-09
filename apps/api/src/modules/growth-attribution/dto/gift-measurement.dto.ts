import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';

export const giftEntrySources = [
  'direct',
  'homepage',
  'desktop-menu',
  'mobile-menu',
  'catalog',
  'empty-search',
  'footer',
  'article',
  'quick-route',
] as const;
export const giftMeasurementStages = [
  'gift_entry_view',
  'gift_entry_click',
  'gift_entry',
  'gift_start',
  'gift_step_view',
  'gift_step_done',
  'gift_results',
  'gift_edit',
] as const;
const budgetBands = ['open', 'under-3m', '3m-to-5m', '5m-to-10m', 'over-10m'] as const;
const optionCode = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/;

export class GiftMeasurementDto {
  @ApiProperty({ enum: [1] })
  @IsIn([1])
  version!: 1;

  @ApiPropertyOptional({ enum: ['gift_finder'] })
  @IsOptional()
  @IsIn(['gift_finder'])
  list?: 'gift_finder';

  @ApiProperty({ enum: [...giftEntrySources] })
  @IsIn(giftEntrySources)
  entrySource!: (typeof giftEntrySources)[number];

  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/)
  @MaxLength(48)
  preset?: string;

  @ApiPropertyOptional({ enum: [1, 2, 3] })
  @IsOptional()
  @IsIn([1, 2, 3])
  step?: 1 | 2 | 3;

  @IsOptional()
  @IsBoolean()
  empty?: boolean;

  @IsOptional()
  @IsString()
  @Matches(/^(?:recipient:)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  @MaxLength(74)
  recipient?: string;

  @IsOptional()
  @IsString()
  @Matches(optionCode)
  @MaxLength(64)
  occasion?: string;

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @IsUUID(undefined, { each: true })
  categoryIds?: string[];

  @IsOptional()
  @IsArray()
  @ArrayMaxSize(16)
  @IsString({ each: true })
  @Matches(optionCode, { each: true })
  @MaxLength(64, { each: true })
  styles?: string[];

  @ApiPropertyOptional({ enum: [...budgetBands] })
  @IsOptional()
  @IsIn(budgetBands)
  budgetBand?: (typeof budgetBands)[number];

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  selectedProductId?: string;
}
