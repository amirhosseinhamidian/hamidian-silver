import { ApiProperty, ApiPropertyOptional, OmitType, PickType } from '@nestjs/swagger';
import { GuideArticleSummaryDto } from '../../guide/dto/guide-response.dto';
import { PublicGiftPresetDto } from './gift-finder-settings.dto';
import { UpdateHomepageGiftFinderDto } from './update-homepage.dto';

import {
  PublicCatalogBrandDto,
  PublicCatalogCategoryDto,
  PublicCatalogCountryDto,
  PublicCatalogMediaDto,
  PublicCatalogProductSummaryDto,
} from '../../catalog/dto/public-catalog-response.dto';

export class PublicHomepageHeroSlideDto {
  @ApiProperty({ type: String, nullable: true })
  title!: string | null;

  @ApiProperty({ type: String, nullable: true })
  subtitle!: string | null;

  @ApiProperty({ type: String, nullable: true })
  actionLabel!: string | null;

  @ApiProperty({ type: String, nullable: true })
  actionHref!: string | null;

  @ApiProperty({ example: '#FFFFFF', pattern: '^#[0-9A-Fa-f]{6}$' })
  contentColor!: string;

  @ApiProperty({ type: () => PublicCatalogMediaDto })
  media!: PublicCatalogMediaDto;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  mobileMedia!: PublicCatalogMediaDto | null;
}

export class PublicHomepageFeaturedCategoryDto extends PublicCatalogCategoryDto {
  priority!: number;
}

export class PublicHomepageManufacturerCountryDto extends PublicCatalogCountryDto {
  priority!: number;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  image!: PublicCatalogMediaDto | null;
}

export class PublicHomepageGiftIdeaDto extends PickType(PublicGiftPresetDto, [
  'slug',
  'title',
  'media',
] as const) {}

export class PublicHomepageGiftFinderDto extends OmitType(UpdateHomepageGiftFinderDto, [
  'desktopMediaId',
  'mobileMediaId',
] as const) {
  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  desktopMedia!: PublicCatalogMediaDto | null;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  mobileMedia!: PublicCatalogMediaDto | null;

  @ApiProperty({ type: () => [PublicHomepageGiftIdeaDto] })
  presets!: PublicHomepageGiftIdeaDto[];
}

export class PublicHomepageDto {
  @ApiPropertyOptional({ type: () => [GuideArticleSummaryDto] })
  guideArticles?: GuideArticleSummaryDto[];

  @ApiPropertyOptional({ type: () => PublicHomepageGiftFinderDto, nullable: true })
  giftFinderIntro?: PublicHomepageGiftFinderDto | null;

  @ApiProperty({ type: () => PublicHomepageHeroSlideDto, isArray: true })
  primaryHeroSlides!: PublicHomepageHeroSlideDto[];

  @ApiProperty({ type: () => PublicHomepageHeroSlideDto, nullable: true })
  secondaryHero!: PublicHomepageHeroSlideDto | null;

  @ApiProperty({ type: () => PublicCatalogProductSummaryDto, isArray: true })
  newProducts!: PublicCatalogProductSummaryDto[];

  @ApiProperty({ type: () => PublicHomepageFeaturedCategoryDto, isArray: true })
  featuredCategories!: PublicHomepageFeaturedCategoryDto[];

  @ApiProperty({ type: () => PublicCatalogProductSummaryDto, isArray: true })
  popularProducts!: PublicCatalogProductSummaryDto[];

  @ApiProperty({ type: () => PublicCatalogBrandDto, isArray: true })
  featuredBrands!: PublicCatalogBrandDto[];

  manufacturerCountriesEnabled!: boolean;

  @ApiProperty({ type: () => PublicHomepageManufacturerCountryDto, isArray: true })
  manufacturerCountries!: PublicHomepageManufacturerCountryDto[];
}
