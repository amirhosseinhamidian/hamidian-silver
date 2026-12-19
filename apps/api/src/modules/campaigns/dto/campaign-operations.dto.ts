import { ApiProperty, ApiPropertyOptional, OmitType, PickType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsInt,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';
import { BasketOfferPlanDto } from '../../promotions/dto/promotion.dto';
import { salesOfferProductSelectionLimit } from '../campaign-selection-limits';

export class CampaignBudgetDto {
  @ApiPropertyOptional({ type: Boolean })
  budgetLimited?: boolean;

  discountBudgetToman!: number;
  committedDiscountToman!: number;
  @ApiPropertyOptional()
  committedReferralRewardToman?: number;
  remainingDiscountToman!: number;
  usedOrders!: number;

  @ApiProperty({ type: Number, nullable: true })
  remainingUses!: number | null;

  @ApiProperty({ type: String, isArray: true })
  blockers!: string[];

  @ApiProperty({ type: String, isArray: true })
  warnings!: string[];
}

export class CampaignProductQueryDto {
  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(2, 96)
  q?: string;

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  page?: number;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @Length(1, 180)
  category?: string;

  @ApiPropertyOptional({ type: String })
  @IsOptional()
  @IsString()
  @Length(1, 180)
  brand?: string;

  @ApiPropertyOptional({ enum: ['in-stock', 'out-of-stock'] })
  @IsOptional()
  @IsIn(['in-stock', 'out-of-stock'])
  stock?: 'in-stock' | 'out-of-stock';

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  campaignId?: string;

  @ApiPropertyOptional({ enum: ['campaign', 'festival-members'] })
  @IsOptional()
  @IsIn(['campaign', 'festival-members'])
  scope?: 'campaign' | 'festival-members';

  @ApiPropertyOptional({ type: Number, minimum: 1, maximum: 1000 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(1000)
  variantPage?: number;

  @ApiPropertyOptional({ type: String, isArray: true, maxItems: 50 })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? [value] : value))
  @IsArray()
  @ArrayMaxSize(50)
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  selected?: string[];

  @ApiPropertyOptional({ enum: ['direct', 'tree'] })
  @IsOptional()
  @IsIn(['direct', 'tree'])
  categoryMode?: 'direct' | 'tree';
}

export class CampaignProductHydrationDto extends OmitType(CampaignProductQueryDto, ['selected']) {
  @ApiPropertyOptional({ type: String, isArray: true, maxItems: salesOfferProductSelectionLimit })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => (typeof value === 'string' ? [value] : value))
  @IsArray()
  @ArrayMaxSize(salesOfferProductSelectionLimit)
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  selected?: string[];
}

export class CampaignNamedOptionDto {
  id!: string;
  slug!: string;
  name!: string;
}

export class CampaignCategoryOptionDto extends CampaignNamedOptionDto {
  @ApiProperty({ type: String, nullable: true })
  parentId!: string | null;
  directProductCount!: number;
  subtreeProductCount!: number;
}

export class CampaignTaxonomyOptionsDto {
  @ApiProperty({ type: () => CampaignCategoryOptionDto, isArray: true })
  categories!: CampaignCategoryOptionDto[];
  @ApiProperty({ type: () => CampaignNamedOptionDto, isArray: true })
  brands!: CampaignNamedOptionDto[];
}

export class CampaignCollectionOptionsDto {
  @ApiProperty({ type: () => CampaignNamedOptionDto, isArray: true })
  items!: CampaignNamedOptionDto[];
  page!: number;
  hasMore!: boolean;
}

export class CampaignCollectionOptionsQueryDto extends PickType(CampaignProductQueryDto, [
  'q',
  'page',
]) {
  @ApiPropertyOptional({ enum: ['live', 'library'] })
  @IsOptional()
  @IsIn(['live', 'library'])
  visibility?: 'live' | 'library';
}

class CampaignProductVariantOptionDto {
  sku!: string;
  @ApiProperty({ type: String, nullable: true })
  name!: string | null;
}

export class CampaignProductOptionDto extends CampaignNamedOptionDto {
  @ApiPropertyOptional({ type: Number })
  variantCount?: number;
  @ApiPropertyOptional({ type: () => [CampaignProductVariantOptionDto] })
  variantPreview?: CampaignProductVariantOptionDto[];
  @ApiProperty({ type: Number, nullable: true })
  defaultPriceToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  festivalPriceToman!: number | null;
  @ApiProperty({ type: Number, nullable: true })
  quotaRemaining!: number | null;
  availableQuantity!: number;
  @ApiProperty({ type: String, isArray: true })
  categories!: string[];
  @ApiProperty({ type: String, nullable: true })
  imageUrl!: string | null;
  @ApiProperty({ type: String, nullable: true })
  imageAlt!: string | null;
}

export class CampaignProductOptionsDto {
  @ApiProperty({ type: () => CampaignProductOptionDto, isArray: true })
  items!: CampaignProductOptionDto[];
  page!: number;
  hasMore!: boolean;
}

export class CampaignBasketLineDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @IsString()
  @Length(1, 220)
  slug!: string;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(100)
  quantity!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  unitSalePriceToman!: number;
}

export class CampaignSimulationInputDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  customerId?: string;

  @ApiPropertyOptional({ type: String, isArray: true, maxItems: 9 })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(9)
  @ArrayUnique()
  @IsUUID('4', { each: true })
  candidateCampaignIds?: string[];

  @ApiPropertyOptional({ type: String, maxLength: 32 })
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @MaxLength(32)
  couponCode?: string;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  expectedRevision!: number;

  @ApiProperty({ type: () => CampaignBasketLineDto, isArray: true, maxItems: 10 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(10)
  @ArrayUnique(
    (line: CampaignBasketLineDto | null) =>
      line && `${line.slug}/${line.variantId?.toLowerCase() ?? ''}`,
  )
  @ValidateNested({ each: true })
  @Type(() => CampaignBasketLineDto)
  items!: CampaignBasketLineDto[];

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  shippingToman!: number;

  @Type(() => Object)
  @IsBoolean()
  hasPaidOrder!: boolean;
}

export class CampaignSimulationDto {
  @ApiPropertyOptional({ type: () => BasketOfferPlanDto })
  offerPlan?: BasketOfferPlanDto;

  @ApiPropertyOptional({ type: 'object', additionalProperties: { type: 'string' } })
  variantLabels?: Record<string, string>;
  @ApiPropertyOptional({ type: Boolean })
  quotaLimited?: boolean;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  selectedCampaignId?: string | null;

  merchandiseToman!: number;
  eligibleSubtotalToman!: number;
  shippingToman!: number;
  merchandiseDiscountToman!: number;
  shippingDiscountToman!: number;
  payableToman!: number;

  @ApiProperty({ type: String, nullable: true })
  reason!: string | null;
}
