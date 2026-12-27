import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { UpdateHomepageGiftFinderDto, UpdateHomepageGuideArticlesDto } from './update-homepage.dto';

export class AdminHomepageHeroMediaDto {
  id!: string;

  @ApiProperty({ nullable: true, format: 'uri' })
  url!: string | null;

  mimeType!: string;

  @ApiProperty({ nullable: true })
  altText!: string | null;
}

export class AdminHomepageGiftFinderDto extends UpdateHomepageGiftFinderDto {
  @ApiProperty({ type: () => AdminHomepageHeroMediaDto, nullable: true })
  desktopMedia!: AdminHomepageHeroMediaDto | null;

  @ApiProperty({ type: () => AdminHomepageHeroMediaDto, nullable: true })
  mobileMedia!: AdminHomepageHeroMediaDto | null;
}

export class AdminHomepageHeroSlideDto {
  id!: string;
  mediaId!: string;

  @ApiProperty({ type: () => AdminHomepageHeroMediaDto })
  media!: AdminHomepageHeroMediaDto;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  mobileMediaId!: string | null;

  @ApiProperty({ type: () => AdminHomepageHeroMediaDto, nullable: true })
  mobileMedia!: AdminHomepageHeroMediaDto | null;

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

  sortOrder!: number;
  isActive!: boolean;
}

export class AdminHomepageSelectionDto {
  id!: string;
  priority!: number;
}

export class AdminHomepageGuideArticleDto {
  id!: string;
  title!: string;
}

export class AdminHomepageGuideArticlesDto extends UpdateHomepageGuideArticlesDto {
  @ApiProperty({ type: () => [AdminHomepageGuideArticleDto] })
  selectedArticles!: AdminHomepageGuideArticleDto[];
}

export class AdminHomepageDto {
  @ApiPropertyOptional({ type: () => AdminHomepageGuideArticlesDto })
  guideArticles?: AdminHomepageGuideArticlesDto;

  @ApiPropertyOptional({ type: () => AdminHomepageGiftFinderDto })
  giftFinderIntro?: AdminHomepageGiftFinderDto;

  @ApiProperty({ type: () => AdminHomepageHeroSlideDto, isArray: true })
  primaryHeroSlides!: AdminHomepageHeroSlideDto[];

  @ApiProperty({ type: () => AdminHomepageHeroSlideDto, nullable: true })
  secondaryHero!: AdminHomepageHeroSlideDto | null;

  @ApiProperty({ type: () => AdminHomepageSelectionDto, isArray: true })
  featuredCategories!: AdminHomepageSelectionDto[];

  @ApiProperty({ type: () => AdminHomepageSelectionDto, isArray: true })
  popularProducts!: AdminHomepageSelectionDto[];

  @ApiProperty({ type: () => AdminHomepageSelectionDto, isArray: true })
  featuredBrands!: AdminHomepageSelectionDto[];

  manufacturerCountriesEnabled!: boolean;

  @ApiProperty({ type: () => AdminHomepageSelectionDto, isArray: true })
  manufacturerCountries!: AdminHomepageSelectionDto[];

  @ApiProperty({ type: String, nullable: true, format: 'date-time' })
  updatedAt!: string | null;
}
