import { Type } from 'class-transformer';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsIn,
  IsArray,
  IsBoolean,
  IsInt,
  IsOptional,
  IsObject,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';

export class UpdateHomepageHeroSlideDto {
  @IsUUID('4')
  mediaId!: string;

  @IsUUID('4')
  mobileMediaId!: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  title?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 500)
  subtitle?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  actionLabel?: string | null;

  @IsOptional()
  @IsString()
  @Length(1, 1000)
  actionHref?: string | null;

  @IsString()
  @Matches(/^#[0-9A-Fa-f]{6}$/)
  contentColor!: string;

  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateHomepageGiftFinderDto {
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 80)
  @Matches(/\S/u)
  eyebrow?: string | null;

  @Type(() => Object)
  @IsString()
  @Length(1, 120)
  @Matches(/\S/u)
  title!: string;

  @Type(() => Object)
  @IsString()
  @Length(1, 240)
  @Matches(/\S/u)
  description!: string;

  @Type(() => Object)
  @IsString()
  @Length(1, 60)
  @Matches(/\S/u)
  actionLabel!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @Length(1, 100)
  @Matches(/\S/u)
  note?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @Type(() => Object)
  @IsUUID('4')
  desktopMediaId?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  @IsOptional()
  @Type(() => Object)
  @IsUUID('4')
  mobileMediaId?: string | null;
}

const homepageGuideModes = ['LATEST', 'MANUAL'] as const;

export class UpdateHomepageGuideArticlesDto {
  @Type(() => Object)
  @IsBoolean()
  enabled!: boolean;

  @ApiProperty({ enum: [...homepageGuideModes] })
  @IsIn(homepageGuideModes)
  mode!: (typeof homepageGuideModes)[number];

  @ApiProperty({ type: [String], maxItems: 3 })
  @IsArray()
  @ArrayMaxSize(3)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  articleIds!: string[];
}

export class UpdateHomepageDto {
  @ApiPropertyOptional({ type: () => UpdateHomepageGuideArticlesDto })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateHomepageGuideArticlesDto)
  guideArticles?: UpdateHomepageGuideArticlesDto;

  @ApiPropertyOptional({ type: () => UpdateHomepageGiftFinderDto, nullable: true })
  @IsOptional()
  @IsObject()
  @ValidateNested()
  @Type(() => UpdateHomepageGiftFinderDto)
  giftFinderIntro?: UpdateHomepageGiftFinderDto | null;

  @IsArray()
  @ArrayMaxSize(10)
  @ValidateNested({ each: true })
  @Type(() => UpdateHomepageHeroSlideDto)
  primaryHeroSlides!: UpdateHomepageHeroSlideDto[];

  @IsOptional()
  @ValidateNested()
  @Type(() => UpdateHomepageHeroSlideDto)
  secondaryHero?: UpdateHomepageHeroSlideDto | null;

  @IsArray()
  @ArrayMaxSize(4)
  @IsUUID('4', { each: true })
  categoryIds!: string[];

  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('4', { each: true })
  popularProductIds!: string[];

  @IsArray()
  @ArrayMaxSize(4)
  @IsUUID('4', { each: true })
  featuredBrandIds!: string[];

  @IsBoolean()
  manufacturerCountriesEnabled!: boolean;

  @IsArray()
  @ArrayMaxSize(8)
  @IsUUID('4', { each: true })
  manufacturerCountryIds!: string[];
}

export class HomepagePriorityDto {
  @IsUUID('4')
  id!: string;

  @IsInt()
  @Min(1)
  @Max(8)
  priority!: number;
}
