import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsIn,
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
import {
  PublicCatalogProductListDto,
  PublicCatalogProductSummaryDto,
} from '../../catalog/dto/public-catalog-response.dto';
import { PublicCatalogFacetOptionDto } from '../../catalog/dto/public-catalog-facets.dto';
import { CampaignBannerDto, CampaignMediaDto } from './campaign.dto';

export const festivalSections = [
  'HERO',
  'COUNTDOWN',
  'INTRO',
  'HIGHLIGHTS',
  'CATEGORIES',
  'DISCOUNTS',
  'PICKS',
  'LOW_QUOTA',
  'BUDGET',
  'OFFERS',
  'PRODUCTS',
  'FAQ',
] as const;
export type FestivalSectionKind = (typeof festivalSections)[number];
export const repeatableFestivalSections = ['HIGHLIGHTS', 'PICKS', 'FAQ'] as const;
export const festivalSectionLimit = 24;
export const festivalRepeatableSectionLimit = 3;

export class FestivalCardThemeDto {
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) surface?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) border?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) discount?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) tag?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) price?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) quota?: string;
  @IsOptional() @IsString() @Matches(/^#[0-9a-f]{6}$/i) action?: string;

  @ApiPropertyOptional({ enum: ['STANDARD', 'COMPACT'] })
  @IsOptional()
  @IsIn(['STANDARD', 'COMPACT'])
  density?: 'STANDARD' | 'COMPACT';

  @ApiPropertyOptional({ enum: ['NONE', 'SOFT'] })
  @IsOptional()
  @IsIn(['NONE', 'SOFT'])
  shadow?: 'NONE' | 'SOFT';

  @IsOptional() @IsBoolean() hoverEmphasis?: boolean;
  @IsOptional() @IsBoolean() showDescription?: boolean;
}

export class FestivalThemeDto {
  @IsString() @Matches(/^#[0-9a-f]{6}$/i) background!: string;
  @IsString() @Matches(/^#[0-9a-f]{6}$/i) surface!: string;
  @IsString() @Matches(/^#[0-9a-f]{6}$/i) foreground!: string;
  @IsString() @Matches(/^#[0-9a-f]{6}$/i) accent!: string;

  @IsOptional()
  @IsString()
  @Matches(/^#[0-9a-f]{6}$/i)
  gradient?: string;

  @ApiProperty({ enum: ['NONE', 'DOTS', 'LINES'] })
  @IsIn(['NONE', 'DOTS', 'LINES'])
  decoration!: 'NONE' | 'DOTS' | 'LINES';

  @ApiProperty({ enum: ['STILL', 'SOFT'] })
  @IsIn(['STILL', 'SOFT'])
  motion!: 'STILL' | 'SOFT';

  @ApiPropertyOptional({ type: () => FestivalCardThemeDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FestivalCardThemeDto)
  card?: FestivalCardThemeDto;
}

export class FestivalThemeSourceDto {
  @IsString() @Length(1, 80) name!: string;
  @IsInt() @Min(1) @Max(2_147_483_647) version!: number;
}

export class FestivalEntryDto {
  @IsString() @Length(1, 80) title!: string;
  @IsOptional() @IsString() @Length(1, 500) body?: string;
  @IsOptional() @IsInt() @Min(1) @Max(2_147_483_647) maxPriceToman?: number;
  @IsOptional() @IsString() @Length(1, 220) actionPath?: string;
}

const festivalArtworkFit = ['COVER', 'CONTAIN'] as const;
const festivalHeroOverlays = ['NONE', 'SOFT', 'STRONG'] as const;
const countdownModes = ['FESTIVAL_END', 'ACTIVITY_END', 'CUSTOM'] as const;
const productSources = ['MANUAL', 'MEMBERS', 'BEST_SELLING'] as const;

class FestivalArtworkPresentationDto {
  @IsOptional() @IsString() @Length(0, 255) desktopAlt?: string;
  @IsOptional() @IsString() @Length(0, 255) mobileAlt?: string;
  @IsOptional() @IsString() @Length(0, 255) stillAlt?: string;

  @ApiPropertyOptional({ enum: festivalArtworkFit })
  @IsOptional()
  @IsIn(festivalArtworkFit)
  fit?: (typeof festivalArtworkFit)[number];
}

export class FestivalArtworkDto extends FestivalArtworkPresentationDto {
  @IsOptional() @IsUUID() mediaId?: string;
  @IsOptional() @IsUUID() mobileMediaId?: string;
  @IsOptional() @IsUUID() stillMediaId?: string;
}

export class FestivalHeroSlideDto extends FestivalArtworkPresentationDto {
  @IsUUID() mediaId!: string;
  @IsOptional() @IsUUID() mobileMediaId?: string;
  @IsOptional() @IsUUID() stillMediaId?: string;
  @IsString() @Length(1, 100) title!: string;
  @IsOptional() @IsString() @Length(1, 240) subtitle?: string;
  @IsOptional() @IsString() @Length(1, 80) actionLabel?: string;
  @IsOptional() @IsString() @Length(1, 220) actionPath?: string;
  @IsOptional() @IsBoolean() showText?: boolean;
  @IsOptional() @IsBoolean() showAction?: boolean;

  @ApiPropertyOptional({ enum: festivalHeroOverlays })
  @IsOptional()
  @IsIn(festivalHeroOverlays)
  overlay?: (typeof festivalHeroOverlays)[number];
}

export class FestivalSectionCountdownDto {
  @ApiProperty({ enum: countdownModes })
  @IsIn(countdownModes)
  mode!: (typeof countdownModes)[number];
  @IsOptional() @IsUUID() activityId?: string;
  @IsOptional() @IsString() @Length(16, 16) endsTehran?: string;
}

export class FestivalSectionDto {
  @ApiPropertyOptional({ type: String, maxLength: 64, pattern: '^[a-z0-9][a-z0-9-]{0,63}$' })
  @IsOptional()
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9-]{0,63}$/)
  id?: string;

  @ApiProperty({ enum: festivalSections })
  @IsIn(festivalSections)
  kind!: FestivalSectionKind;

  @IsBoolean() enabled!: boolean;
  @IsString() @Length(1, 100) title!: string;
  @IsOptional() @IsString() @Length(1, 500) description?: string;
  @IsOptional() @IsInt() @Min(1) @Max(24) itemLimit?: number;
  @IsOptional() @IsBoolean() highlighted?: boolean;

  @ApiPropertyOptional({ type: () => FestivalArtworkDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FestivalArtworkDto)
  artwork?: FestivalArtworkDto;

  @IsOptional() @IsString() @Length(16, 16) startsTehran?: string;
  @IsOptional() @IsString() @Length(16, 16) endsTehran?: string;

  @ApiPropertyOptional({ enum: productSources })
  @IsOptional()
  @IsIn(productSources)
  productSource?: (typeof productSources)[number];

  @ApiPropertyOptional({ type: () => FestivalSectionCountdownDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FestivalSectionCountdownDto)
  countdown?: FestivalSectionCountdownDto;

  @ApiProperty({ enum: ['GRID', 'STRIP'] })
  @IsIn(['GRID', 'STRIP'])
  layout!: 'GRID' | 'STRIP';

  @IsOptional() @IsInt() @Min(1) @Max(100) threshold?: number;

  @ApiPropertyOptional({ type: String, isArray: true, maxItems: 24 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(24)
  @ArrayUnique()
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  slugs?: string[];

  @ApiPropertyOptional({ type: () => FestivalEntryDto, isArray: true, maxItems: 12 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(12)
  @ValidateNested({ each: true })
  @Type(() => FestivalEntryDto)
  entries?: FestivalEntryDto[];

  @ApiPropertyOptional({ type: () => FestivalHeroSlideDto, isArray: true, maxItems: 5 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(5)
  @ValidateNested({ each: true })
  @Type(() => FestivalHeroSlideDto)
  slides?: FestivalHeroSlideDto[];
}

export class FestivalDesignDto {
  @IsIn([1]) schemaVersion!: number;

  @ApiProperty({ type: () => FestivalThemeDto })
  @IsObject()
  @ValidateNested()
  @Type(() => FestivalThemeDto)
  theme!: FestivalThemeDto;

  @ApiPropertyOptional({ type: () => FestivalThemeSourceDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => FestivalThemeSourceDto)
  themeSource?: FestivalThemeSourceDto;

  @ApiPropertyOptional({ enum: ['/products'] })
  @IsOptional()
  @IsIn(['/products'])
  productFallbackPath?: '/products';

  @ApiProperty({ type: () => FestivalSectionDto, isArray: true, maxItems: festivalSectionLimit })
  @IsArray()
  @ArrayMaxSize(festivalSectionLimit)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => FestivalSectionDto)
  sections!: FestivalSectionDto[];
}

export class SaveFestivalDesignDto extends FestivalDesignDto {
  @IsInt() @Min(1) expectedRevision!: number;

  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 80)
  saveThemeAs?: string;
}

export class RestoreFestivalDesignDto {
  @IsInt() @Min(1) expectedRevision!: number;
  @IsInt() @Min(1) revision!: number;
}

export class FestivalThemePresetDto {
  name!: string;

  @ApiProperty({ type: () => FestivalThemeDto })
  theme!: FestivalThemeDto;
}

export class FestivalDesignRevisionDto {
  revision!: number;
  recordedAt!: string;
}

export class FestivalCountdownActivityDto {
  id!: string;
  name!: string;
  endsTehran!: string;
}

export class FestivalDesignEditorDto {
  revision!: number;

  @ApiProperty({ type: () => FestivalDesignDto, nullable: true })
  design!: FestivalDesignDto | null;

  @ApiProperty({ type: () => FestivalThemePresetDto, isArray: true })
  presets!: FestivalThemePresetDto[];

  @ApiProperty({ type: () => FestivalDesignRevisionDto, isArray: true })
  history!: FestivalDesignRevisionDto[];

  @ApiProperty({ type: () => CampaignMediaDto, isArray: true })
  media!: CampaignMediaDto[];

  @ApiPropertyOptional({ type: () => [FestivalCountdownActivityDto] })
  countdownActivities?: FestivalCountdownActivityDto[];
}

export class PublicFestivalArtworkDto {
  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  media!: CampaignMediaDto | null;

  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  mobileMedia!: CampaignMediaDto | null;

  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  stillMedia!: CampaignMediaDto | null;

  @ApiPropertyOptional({ enum: festivalArtworkFit })
  fit?: (typeof festivalArtworkFit)[number];
}

export class PublicFestivalHeroSlideDto extends PublicFestivalArtworkDto {
  title!: string;
  subtitle?: string;
  actionLabel?: string;
  actionPath?: string;
  showText?: boolean;
  showAction?: boolean;

  @ApiPropertyOptional({ enum: festivalHeroOverlays })
  overlay?: (typeof festivalHeroOverlays)[number];
}

export class PublicFestivalCategoryDto {
  slug!: string;
  name!: string;
  @ApiProperty({ type: () => CampaignMediaDto, nullable: true })
  media!: CampaignMediaDto | null;
}

export class PublicFestivalSectionDto {
  @ApiPropertyOptional({ type: String })
  id?: string;

  @ApiProperty({ enum: festivalSections })
  kind!: FestivalSectionKind;
  title!: string;
  description?: string;
  highlighted?: boolean;

  empty?: boolean;
  @ApiPropertyOptional({ type: String, format: 'date-time' })
  countdownEndsAt?: string;

  @ApiPropertyOptional({ type: () => PublicFestivalArtworkDto })
  artwork?: PublicFestivalArtworkDto;

  @ApiProperty({ enum: ['GRID', 'STRIP'] })
  layout!: 'GRID' | 'STRIP';

  @ApiPropertyOptional({ type: () => PublicCatalogProductSummaryDto, isArray: true })
  products?: PublicCatalogProductSummaryDto[];

  @ApiPropertyOptional({ type: () => FestivalEntryDto, isArray: true })
  entries?: FestivalEntryDto[];

  @ApiPropertyOptional({ type: () => PublicFestivalHeroSlideDto, isArray: true })
  slides?: PublicFestivalHeroSlideDto[];

  @ApiPropertyOptional({ type: () => PublicFestivalCategoryDto, isArray: true })
  categories?: PublicFestivalCategoryDto[];
}

export class PublicFestivalDesignDto {
  @ApiPropertyOptional({ enum: ['/products'] })
  productFallbackPath?: '/products';

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  refreshAt?: string;

  @ApiProperty({ type: () => PublicCatalogFacetOptionDto, isArray: true })
  filterCategories!: PublicCatalogFacetOptionDto[];

  @ApiProperty({ type: () => PublicCatalogFacetOptionDto, isArray: true })
  filterBrands!: PublicCatalogFacetOptionDto[];
  @ApiProperty({ type: () => FestivalThemeDto })
  theme!: FestivalThemeDto;

  @ApiProperty({ type: () => PublicFestivalSectionDto, isArray: true })
  sections!: PublicFestivalSectionDto[];
}

export class FestivalPreviewDto {
  title!: string;
  story!: string;
  slug!: string;
  campaignId!: string;
  endsAt!: string;

  @ApiPropertyOptional({ enum: ['BEFORE', 'ACTIVE', 'AFTER'] })
  timing?: 'BEFORE' | 'ACTIVE' | 'AFTER';

  @ApiPropertyOptional({ format: 'date-time' })
  previewTime?: string;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  navigation?: CampaignBannerDto;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  announcement?: CampaignBannerDto;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  homepageSlide?: CampaignBannerDto;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  catalogBanner?: CampaignBannerDto;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  categoryBanner?: CampaignBannerDto;

  @ApiPropertyOptional({ type: () => CampaignBannerDto })
  productBanner?: CampaignBannerDto;

  @ApiProperty({ type: () => PublicFestivalDesignDto })
  design!: PublicFestivalDesignDto;

  @ApiProperty({ type: () => PublicCatalogProductListDto })
  products!: PublicCatalogProductListDto;
}
