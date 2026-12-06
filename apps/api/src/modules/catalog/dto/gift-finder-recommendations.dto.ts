import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsString,
  Length,
  Matches,
  Max,
  Min,
  ValidateIf,
} from 'class-validator';
import { CATALOG_ATTRIBUTE_CODE } from './catalog-attribute.dto';
import { PublicCatalogProductSummaryDto } from './public-catalog-response.dto';

export const GIFT_FINDER_PAGE_SIZE = 12;
export const GIFT_FINDER_MAX_PAGE = 1000;
export const GIFT_FINDER_MAX_PRICE = 2_147_483_647;
const MAX_OPTIONS = 16;

export enum GiftFinderSort {
  RELEVANCE = 'relevance',
  PRICE_ASC = 'price-asc',
  PRICE_DESC = 'price-desc',
}

export class GiftFinderRecommendationsQueryDto {
  @ApiPropertyOptional({ type: String, maxLength: 74 })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Object)
  @IsString()
  @Length(1, 74)
  @Matches(/^(recipient:)?[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/)
  recipient?: string;

  @ApiPropertyOptional({ type: String, maxLength: 64 })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Object)
  @IsString()
  @Length(1, 64)
  @Matches(CATALOG_ATTRIBUTE_CODE)
  occasion?: string;

  @ApiPropertyOptional({ type: String, isArray: true, maxItems: MAX_OPTIONS })
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 180, { each: true })
  @Matches(/^[^\s\p{Cc}](?:[^\p{Cc}]*[^\s\p{Cc}])?$/u, { each: true })
  categories?: string[];

  @ApiPropertyOptional({ type: String, isArray: true, maxItems: MAX_OPTIONS })
  @ValidateIf((_, value) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(MAX_OPTIONS)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 64, { each: true })
  @Matches(CATALOG_ATTRIBUTE_CODE, { each: true })
  styles?: string[];

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: GIFT_FINDER_MAX_PRICE })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(GIFT_FINDER_MAX_PRICE)
  minBudget?: number;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: GIFT_FINDER_MAX_PRICE })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(GIFT_FINDER_MAX_PRICE)
  budget?: number;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: GIFT_FINDER_MAX_PAGE, default: 1 })
  @ValidateIf((_, value) => value !== undefined)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(GIFT_FINDER_MAX_PAGE)
  page?: number;

  @ApiPropertyOptional({ enum: GiftFinderSort, description: 'Defaults to relevance.' })
  @ValidateIf((_, value) => value !== undefined)
  @IsEnum(GiftFinderSort)
  sort?: GiftFinderSort;
}

export class GiftFinderReasonDto {
  @ApiProperty({ enum: ['recipient', 'occasion', 'style'] })
  group!: 'recipient' | 'occasion' | 'style';

  @ApiProperty({ enum: ['direct', 'mapped'] })
  match!: 'direct' | 'mapped';

  label!: string;
}

export class GiftFinderRecommendationDto extends PublicCatalogProductSummaryDto {
  matchedVariantId!: string;
  matchedPriceToman!: number;

  @ApiProperty({ enum: ['best', 'economical', 'other'] })
  section!: 'best' | 'economical' | 'other';

  @ApiProperty({ enum: ['matched', 'nearby', 'neutral'] })
  match!: 'matched' | 'nearby' | 'neutral';

  @ApiProperty({ type: GiftFinderReasonDto, isArray: true })
  reasons!: GiftFinderReasonDto[];
}

export class GiftFinderRecommendationsDto {
  @ApiProperty({ type: GiftFinderRecommendationDto, isArray: true })
  items!: GiftFinderRecommendationDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;

  @ApiProperty({ type: Number, nullable: true })
  suggestedBudget!: number | null;
}
