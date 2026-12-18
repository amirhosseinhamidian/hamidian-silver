import { ApiHideProperty, ApiProperty, ApiPropertyOptional, PickType } from '@nestjs/swagger';
import { walletQuoteReasons, type WalletPreviewDto } from '../../wallet/dto/customer-wallet.dto';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';
import { PromotionKind } from '../../../generated/prisma/enums';

export class PromotionPercentageOverrideDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  productId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID()
  variantId?: string | null;

  @ApiProperty({ minimum: 100, maximum: 5_000 })
  @Type(() => Object)
  @IsInt()
  @Min(100)
  @Max(5_000)
  rateBps!: number;
}

export const promotionScopeModes = ['FIXED', 'DYNAMIC'] as const;
export type PromotionScopeMode = (typeof promotionScopeModes)[number];

export class PromotionSpecialPriceDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  productId!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('4')
  variantId?: string | null;

  @ApiProperty({ type: Number, nullable: true, minimum: 1, maximum: TOMAN_INT_MAX })
  @ValidateIf((_, value: unknown) => value !== null)
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  priceToman!: number | null;
}

export class V2PromotionPolicyDto {
  @ApiProperty({ enum: [...promotionScopeModes] })
  @IsIn(promotionScopeModes)
  scopeMode!: PromotionScopeMode;

  @ApiPropertyOptional({ type: Boolean })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  refreshFixedScope?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Allows a free-shipping offer to combine with merchandise offers.',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  combineWithMerchandise?: boolean;

  @ApiPropertyOptional({ type: Boolean, description: 'Wallet credit is allowed by default.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  allowWalletCredit?: boolean;

  @ApiPropertyOptional({ type: Boolean, description: 'Purchase rewards are allowed by default.' })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  allowPurchaseReward?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Applies the campaign budget limit when omitted.',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  limitBudget?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Applies the per-order amount limit when omitted.',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  limitOrderAmount?: boolean;

  @ApiPropertyOptional({
    type: Boolean,
    description:
      'Applies the configured percent limit when omitted. The safety cap always applies.',
  })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @Type(() => Object)
  @IsBoolean()
  limitOrderPercent?: boolean;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 1_000_000 })
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUsesPerCustomer?: number | null;

  @ApiPropertyOptional({ type: () => PromotionSpecialPriceDto, isArray: true, maxItems: 500 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PromotionSpecialPriceDto)
  specialPrices?: PromotionSpecialPriceDto[];
}

export class SavePromotionDto {
  @ApiPropertyOptional({ type: () => V2PromotionPolicyDto })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => V2PromotionPolicyDto)
  v2Policy?: V2PromotionPolicyDto;

  @ApiProperty({ enum: PromotionKind })
  @IsEnum(PromotionKind)
  kind!: PromotionKind;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  value!: number;

  @ApiPropertyOptional({ type: () => PromotionPercentageOverrideDto, isArray: true, maxItems: 500 })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsArray()
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => PromotionPercentageOverrideDto)
  percentageOverrides?: PromotionPercentageOverrideDto[];

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  minSubtotalToman!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  maxDiscountToman!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(5_000)
  maxDiscountBps!: number;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(100)
  priority!: number;

  @ApiProperty({ type: String, isArray: true, maxItems: 10 })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @MaxLength(220, { each: true })
  bundleProductSlugs!: string[];

  @ApiPropertyOptional({ type: String, nullable: true, maxLength: 32 })
  @IsOptional()
  @Type(() => Object)
  @IsString()
  @MaxLength(32)
  couponCode?: string | null;

  @ApiPropertyOptional({ type: Number, nullable: true, minimum: 1, maximum: 1_000_000 })
  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(1_000_000)
  maxUses?: number | null;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  expectedVersion!: number;
}

export class PromotionRateTargetDto {
  @ApiProperty({ format: 'uuid' })
  productId!: string;
  productName!: string;

  @ApiProperty({ type: String, nullable: true, format: 'uuid' })
  variantId!: string | null;

  @ApiProperty({ type: String, nullable: true })
  variantLabel!: string | null;
}

export class AdminPromotionDto {
  @ApiProperty({ type: () => SavePromotionDto, nullable: true })
  rule!: SavePromotionDto | null;

  @ApiPropertyOptional({ type: () => PromotionRateTargetDto, isArray: true })
  rateTargets?: PromotionRateTargetDto[];
}

export class PublicPromotionDto {
  name!: string;

  @ApiProperty({ enum: PromotionKind })
  kind!: PromotionKind;

  allProducts!: boolean;

  @ApiProperty({ type: String, isArray: true })
  productIds!: string[];

  @ApiProperty({ type: String, isArray: true })
  categoryIds!: string[];

  @ApiProperty({ format: 'date-time' })
  endsAt!: string;
}

export class PublicPromotionsDto {
  available!: boolean;

  @ApiProperty({ type: () => PublicPromotionDto, isArray: true })
  items!: PublicPromotionDto[];
}

export const campaignConditions = [
  'COUPON',
  'CUSTOMER',
  'MINIMUM',
  'ORDER_AMOUNT',
  'BUNDLE',
  'SHIPPING',
] as const;
export type CampaignCondition = (typeof campaignConditions)[number];

export class CampaignUnitPriceDto {
  regularToman!: number;
  discountToman!: number;
  discountPercent!: number;
  finalToman!: number;
}

export class CatalogCampaignOfferDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  campaignId?: string;

  name!: string;

  @ApiProperty({ format: 'date-time' })
  endsAt!: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  countdownEndsAt?: string;

  @ApiProperty({ enum: [...campaignConditions], isArray: true })
  conditions!: CampaignCondition[];

  @ApiProperty({ type: Number, nullable: true })
  minimumToman!: number | null;

  @ApiProperty({ type: () => CampaignUnitPriceDto, nullable: true })
  price!: CampaignUnitPriceDto | null;
}

export class CampaignProductPriceQueryDto {
  @ApiProperty({ maxLength: 220 })
  @IsString()
  @Length(1, 220)
  slug!: string;
}

export class CampaignProductPriceRowDto {
  @ApiPropertyOptional({ enum: ['MISSING', 'EXCLUDED', 'INVALID', 'VALID'] })
  specialPriceStatus?: 'MISSING' | 'EXCLUDED' | 'INVALID' | 'VALID';

  @ApiPropertyOptional({ type: Number, nullable: true })
  specialPriceToman?: number | null;

  @ApiPropertyOptional({ type: Number, nullable: true })
  campaignBasePriceToman?: number | null;

  @ApiPropertyOptional({ type: Boolean })
  campaignBasePriceValid?: boolean;

  @ApiProperty({ type: String, nullable: true })
  variantId!: string | null;

  label!: string;
  active!: boolean;

  @ApiProperty({ type: Number, nullable: true })
  regularToman!: number | null;

  @ApiProperty({ type: () => CatalogCampaignOfferDto, nullable: true })
  offer!: CatalogCampaignOfferDto | null;
}

export class V2PromotionReadinessDto {
  ready!: boolean;
  productsChecked!: number;
  blockedProducts!: number;

  @ApiProperty({ type: String, isArray: true })
  blockers!: string[];
}

export class CampaignProductPricePreviewDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  productId?: string;
  name!: string;

  @ApiProperty({ type: () => CampaignProductPriceRowDto, isArray: true })
  prices!: CampaignProductPriceRowDto[];
}

export class PromotionPriceAdjustmentDto {
  @ApiProperty({ enum: ['PERCENT', 'FIXED'] })
  @IsIn(['PERCENT', 'FIXED'])
  kind!: 'PERCENT' | 'FIXED';

  @ApiProperty({ minimum: 1, maximum: TOMAN_INT_MAX })
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  value!: number;
}

export class CampaignBatchPriceQueryDto {
  @ApiProperty({ type: String, isArray: true, minItems: 1, maxItems: 12 })
  @IsArray()
  @ArrayUnique()
  @ArrayMinSize(1)
  @ArrayMaxSize(12)
  @IsString({ each: true })
  @Length(1, 220, { each: true })
  productSlugs!: string[];

  @ApiPropertyOptional({ type: () => SavePromotionDto })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => SavePromotionDto)
  draft?: SavePromotionDto;

  @ApiPropertyOptional({ type: () => PromotionPriceAdjustmentDto })
  @ValidateIf((_, value: unknown) => value !== undefined)
  @IsObject()
  @ValidateNested()
  @Type(() => PromotionPriceAdjustmentDto)
  adjustment?: PromotionPriceAdjustmentDto;
}

export class CampaignBatchPriceItemDto extends CampaignProductPricePreviewDto {
  slug!: string;
  inScope!: boolean;
}

export class CampaignBatchPriceResultDto {
  @ApiProperty({ type: () => [CampaignBatchPriceItemDto] })
  items!: CampaignBatchPriceItemDto[];

  @ApiPropertyOptional({ type: () => [PromotionSpecialPriceDto] })
  specialPrices?: PromotionSpecialPriceDto[];
}

export class BasketLineConditionDto extends PickType(CatalogCampaignOfferDto, [
  'name',
  'conditions',
  'minimumToman',
] as const) {}

export class BasketLinePricingDto {
  lineId!: string;
  quantity!: number;
  @ApiProperty({ type: Number, nullable: true })
  unitBaseToman!: number | null;
  unitRegularToman!: number;
  unitPlatingToman!: number;
  campaignDiscountToman!: number;
  lineTotalToman!: number;
  quotaLimitedQuantity!: number;

  @ApiPropertyOptional({ type: () => BasketLineConditionDto, isArray: true })
  conditionalOffers?: BasketLineConditionDto[];
}

export class PromotionEstimateDto {
  merchandiseTotalToman!: number;
  platingTotalToman!: number;
  discountTotalToman!: number;
  shippingTotalToman!: number;
  shippingDiscountToman!: number;
  walletAppliedToman!: number;
  payableToman!: number;

  @ApiProperty({ type: String, nullable: true })
  campaignName!: string | null;

  @ApiPropertyOptional({ type: () => BasketLinePricingDto, isArray: true })
  pricingLines?: BasketLinePricingDto[];
}

export const offerCouponStatuses = ['NONE', 'APPLIED', 'BETTER_OFFER', 'UNAVAILABLE'] as const;
export type OfferCouponStatus = (typeof offerCouponStatuses)[number];

export class BasketOfferItemDto {
  lineId!: string;
  variantId!: string;
  quantity!: number;
  unitRegularToman!: number;
  @ApiProperty({ type: Number, nullable: true })
  unitBaseToman!: number | null;
  discountToman!: number;
  @ApiProperty({ type: String, nullable: true })
  quotaId!: string | null;
}

export class BasketShippingQualifierDto extends PickType(BasketOfferItemDto, [
  'lineId',
  'variantId',
  'quantity',
  'unitRegularToman',
  'unitBaseToman',
  'quotaId',
] as const) {}

export class BasketOfferAllocationDto {
  campaignId!: string;
  name!: string;
  ruleVersion!: number;
  priority!: number;
  @ApiProperty({ type: Number, nullable: true })
  budgetRemainingToman!: number | null;
  couponApplied!: boolean;
  @ApiHideProperty()
  allowWalletCredit?: false;
  @ApiHideProperty()
  allowPurchaseReward?: false;
  eligibleSubtotalToman!: number;
  merchandiseDiscountToman!: number;
  shippingDiscountToman!: number;
  @ApiProperty({ type: () => BasketOfferItemDto, isArray: true })
  items!: BasketOfferItemDto[];
  @ApiPropertyOptional({ type: () => BasketShippingQualifierDto, isArray: true })
  shippingQualifiers?: BasketShippingQualifierDto[];
}

export class OrdinaryBasketItemDto {
  lineId!: string;
  variantId!: string;
  quantity!: number;
  unitRegularToman!: number;
  quotaLimited!: boolean;
}

export class BasketOfferPlanDto {
  @ApiProperty({ type: () => BasketOfferAllocationDto, isArray: true })
  offers!: BasketOfferAllocationDto[];
  @ApiProperty({ type: () => OrdinaryBasketItemDto, isArray: true })
  ordinaryItems!: OrdinaryBasketItemDto[];
  quotaLimited!: boolean;
  @ApiProperty({ enum: [...offerCouponStatuses] })
  couponStatus!: OfferCouponStatus;
  merchandiseDiscountToman!: number;
  shippingDiscountToman!: number;
}

export class CheckoutOfferItemDto extends PickType(BasketOfferItemDto, [
  'lineId',
  'variantId',
  'quantity',
  'unitRegularToman',
  'discountToman',
] as const) {}

export class CheckoutOfferAllocationDto extends PickType(BasketOfferAllocationDto, [
  'campaignId',
  'name',
  'merchandiseDiscountToman',
  'shippingDiscountToman',
] as const) {
  @ApiProperty({ type: () => CheckoutOfferItemDto, isArray: true })
  items!: CheckoutOfferItemDto[];
}

export class CheckoutOfferPlanDto extends PickType(BasketOfferPlanDto, [
  'ordinaryItems',
  'quotaLimited',
  'couponStatus',
  'merchandiseDiscountToman',
  'shippingDiscountToman',
] as const) {
  @ApiProperty({ type: () => CheckoutOfferAllocationDto, isArray: true })
  offers!: CheckoutOfferAllocationDto[];
}

export class CheckoutPriceQuoteDto extends PromotionEstimateDto {
  @ApiPropertyOptional({ type: Number, enum: [2] })
  quoteVersion?: 2;

  @ApiPropertyOptional({ type: () => CheckoutOfferPlanDto })
  offerPlan?: CheckoutOfferPlanDto;

  @ApiPropertyOptional({ enum: [...offerCouponStatuses] })
  couponStatus?: OfferCouponStatus;
  quoteToken!: string;

  @ApiPropertyOptional({
    description: 'Introductory referral credit included in discountTotalToman.',
  })
  referralDiscountToman?: number;

  @ApiPropertyOptional({ enum: [...walletQuoteReasons], nullable: true })
  walletUnavailableReason?: WalletPreviewDto['walletUnavailableReason'];

  @ApiPropertyOptional()
  walletMaximumToman?: number;

  @ApiPropertyOptional()
  walletRedemptionBaseToman?: number;

  @ApiProperty({ format: 'date-time' })
  expiresAt!: string;
}
