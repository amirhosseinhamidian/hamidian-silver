import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PlatingType,
  ProductPurchaseMode,
  SizeMode,
  VariantInventoryMode,
} from '../../../generated/prisma/enums';
import { PublicCampaignQuotaDto } from '../../campaigns/dto/campaign-quota.dto';
import { CatalogCampaignOfferDto } from '../../promotions/dto/promotion.dto';
import { PublicTypedCatalogAttributeDto } from './catalog-attribute.dto';
import { PublicCatalogSort } from './public-catalog-query.dto';

export class PublicCatalogMediaDto {
  @ApiProperty({ type: String, nullable: true, format: 'uri' })
  url!: string | null;

  mimeType!: string;

  @ApiProperty({ type: String, nullable: true })
  altText!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  width!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  height!: number | null;
}

export class PublicCatalogCategoryDto {
  id!: string;
  name!: string;
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiProperty({ type: String, nullable: true })
  parentId!: string | null;

  sortOrder!: number;

  @ApiPropertyOptional({ type: Boolean })
  hasProducts?: boolean;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  image!: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  featuredImage?: PublicCatalogMediaDto | null;
}

export class PublicCatalogCategoryPageDto extends PublicCatalogCategoryDto {
  @ApiPropertyOptional()
  activeProductCount?: number;

  @ApiPropertyOptional()
  activeSubtreeProductCount?: number;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  heroMobileImage?: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoTitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoDescription?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoCanonicalPath?: string | null;

  @ApiPropertyOptional()
  seoNoIndex?: boolean;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  seoOgMedia?: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  updatedAt?: string;
}

export class PublicCatalogCountryDto {
  id!: string;
  name!: string;
  slug!: string;
  isoCode!: string;
}

export class PublicCatalogBrandDto {
  id!: string;
  name!: string;
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: Boolean })
  hasProducts?: boolean;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  image!: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  heroImage?: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  heroMobileImage?: PublicCatalogMediaDto | null;

  @ApiProperty({ type: () => PublicCatalogCountryDto, nullable: true })
  originCountry!: PublicCatalogCountryDto | null;
}

export class PublicCatalogBrandPageDto extends PublicCatalogBrandDto {
  @ApiPropertyOptional({ type: String, nullable: true })
  seoTitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoDescription?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoCanonicalPath?: string | null;

  @ApiPropertyOptional()
  seoNoIndex?: boolean;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  seoOgMedia?: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  updatedAt?: string;
}

export class PublicCatalogSizeGroupDto {
  id!: string;
  code!: string;
  name!: string;
  selectionLabel!: string;
  cartLabel!: string;
}

export class PublicCatalogSizeDto {
  id!: string;
  code!: string;
  label!: string;

  @ApiProperty({ type: () => PublicCatalogSizeGroupDto })
  group!: PublicCatalogSizeGroupDto;
}

export class PublicCatalogPlatingOptionDto {
  @ApiProperty({ enum: PlatingType })
  type!: PlatingType;

  unitPriceToman!: number;
  leadTimeDays!: number;
}

export class PublicCatalogVariantDto {
  id!: string;
  sku!: string;

  @ApiProperty({ type: String, nullable: true })
  name!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  weightGrams!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  lengthMm?: number | null;

  @ApiProperty({ type: Number, nullable: true })
  salePriceToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  compareAtPriceToman!: number | null;

  @ApiPropertyOptional({ type: () => CatalogCampaignOfferDto, nullable: true })
  campaignOffer?: CatalogCampaignOfferDto | null;

  @ApiPropertyOptional({ type: () => PublicCampaignQuotaDto, nullable: true })
  campaignQuota?: PublicCampaignQuotaDto | null;

  @ApiProperty({ type: () => PublicCatalogSizeDto, nullable: true })
  size!: PublicCatalogSizeDto | null;

  availableQuantity!: number;
  @ApiPropertyOptional({ type: Number, minimum: 0 })
  checkoutAvailableQuantity?: number;
  isAvailable!: boolean;

  @ApiProperty({ enum: VariantInventoryMode })
  inventoryMode!: VariantInventoryMode;

  @ApiProperty({ type: () => PublicCatalogPlatingOptionDto, isArray: true })
  platingOptions!: PublicCatalogPlatingOptionDto[];
}

export class PublicCatalogMatchingVariantDto {
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  sizeId!: string | null;
  @ApiProperty({ type: Number, nullable: true })
  lengthMm!: number | null;
  availableQuantity!: number;
}

export class PublicCatalogProductSummaryDto {
  @ApiPropertyOptional({ type: () => PublicCatalogMatchingVariantDto, isArray: true })
  matchingVariants?: PublicCatalogMatchingVariantDto[];
  id!: string;
  name!: string;
  slug!: string;

  @ApiProperty({ type: String, nullable: true })
  shortDescription!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoCanonicalPath?: string | null;

  @ApiPropertyOptional()
  seoNoIndex?: boolean;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  updatedAt?: string;

  @ApiProperty({ type: Number, nullable: true })
  salePriceToman!: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  defaultSalePriceToman?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  defaultCompareAtPriceToman?: number | null;

  @ApiPropertyOptional({ type: () => CatalogCampaignOfferDto, nullable: true })
  campaignOffer?: CatalogCampaignOfferDto | null;

  @ApiPropertyOptional({ type: () => CatalogCampaignOfferDto })
  variantCampaignOffer?: CatalogCampaignOfferDto;

  @ApiPropertyOptional({ type: () => PublicCampaignQuotaDto })
  campaignQuota?: PublicCampaignQuotaDto;

  @ApiProperty({ nullable: true })
  compareAtPriceToman!: number | null;

  @ApiProperty({ enum: SizeMode })
  sizeMode!: SizeMode;

  @ApiProperty({ type: () => PublicCatalogBrandDto, nullable: true })
  brand!: PublicCatalogBrandDto | null;

  @ApiProperty({ type: () => PublicCatalogCategoryDto, isArray: true })
  categories!: PublicCatalogCategoryDto[];

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  primaryMedia!: PublicCatalogMediaDto | null;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto })
  secondaryMedia?: PublicCatalogMediaDto;

  availableQuantity!: number;
  isAvailable!: boolean;
}

export class PublicCatalogProductAttributeDto {
  key!: string;
  value!: string;
  sortOrder!: number;
}

export class PublicCatalogProductDetailDto extends PublicCatalogProductSummaryDto {
  @ApiPropertyOptional({ type: String })
  primaryCategoryId?: string;

  @ApiProperty({ enum: ProductPurchaseMode })
  purchaseMode!: ProductPurchaseMode;

  @ApiPropertyOptional({ enum: PlatingType, nullable: true })
  defaultPlatingType?: PlatingType | null;

  @ApiProperty({ type: String, nullable: true })
  description!: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoTitle?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  seoDescription?: string | null;

  @ApiPropertyOptional({ type: () => PublicCatalogMediaDto, nullable: true })
  seoOgMedia?: PublicCatalogMediaDto | null;

  @ApiProperty({ type: () => PublicCatalogCountryDto, nullable: true })
  country!: PublicCatalogCountryDto | null;

  @ApiProperty({ type: () => PublicCatalogVariantDto, isArray: true })
  variants!: PublicCatalogVariantDto[];

  @ApiProperty({ type: () => PublicCatalogMediaDto, isArray: true })
  media!: PublicCatalogMediaDto[];

  @ApiProperty({ type: () => PublicCatalogProductAttributeDto, isArray: true })
  attributes!: PublicCatalogProductAttributeDto[];

  @ApiPropertyOptional({ type: () => PublicTypedCatalogAttributeDto, isArray: true })
  typedAttributes?: PublicTypedCatalogAttributeDto[];
}

export class PublicCatalogRankingDto {
  @ApiProperty({ type: Number, example: 1 })
  version!: number;

  @ApiProperty({ enum: PublicCatalogSort })
  requestedSort!: PublicCatalogSort;

  @ApiProperty({ enum: PublicCatalogSort })
  appliedSort!: PublicCatalogSort;
}

export class PublicCatalogProductListDto {
  @ApiProperty({ type: () => PublicCatalogProductSummaryDto, isArray: true })
  items!: PublicCatalogProductSummaryDto[];

  page!: number;
  pageSize!: number;
  total!: number;
  totalPages!: number;

  @ApiPropertyOptional({ type: () => PublicCatalogRankingDto })
  ranking?: PublicCatalogRankingDto;
}

export class PublicCatalogProductSuggestionDto {
  id!: string;
  name!: string;
  slug!: string;

  @ApiPropertyOptional({ type: () => CatalogCampaignOfferDto, nullable: true })
  campaignOffer?: CatalogCampaignOfferDto | null;

  @ApiPropertyOptional({ type: () => PublicCampaignQuotaDto })
  campaignQuota?: PublicCampaignQuotaDto;

  @ApiProperty({ type: Number, nullable: true })
  salePriceToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  compareAtPriceToman!: number | null;

  @ApiProperty({ type: () => PublicCatalogMediaDto, nullable: true })
  primaryMedia!: PublicCatalogMediaDto | null;
}

export class PublicCatalogNamedSuggestionDto {
  id!: string;
  name!: string;
  slug!: string;
}

export class PublicCatalogSearchDiscoveryDto {
  @ApiProperty({ type: [String] })
  popular!: string[];

  @ApiProperty({ type: [String] })
  suggested!: string[];
}

export class PublicCatalogProductSuggestionsDto {
  @ApiProperty({ type: () => PublicCatalogProductSuggestionDto, isArray: true })
  items!: PublicCatalogProductSuggestionDto[];

  @ApiProperty({ type: () => PublicCatalogNamedSuggestionDto, isArray: true })
  categories!: PublicCatalogNamedSuggestionDto[];

  @ApiProperty({ type: () => PublicCatalogNamedSuggestionDto, isArray: true })
  brands!: PublicCatalogNamedSuggestionDto[];
}
