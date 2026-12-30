import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayNotEmpty,
  IsArray,
  IsBoolean,
  IsDefined,
  IsEnum,
  IsIn,
  IsInt,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { TOMAN_INT_MAX } from '../../../common/toman';
import {
  OrderChannel,
  OrderItemSource,
  OrderShippingPriority,
  OrderStatus,
  PlatingType,
} from '../../../generated/prisma/enums';
import { socialOrderChannels } from '../order-channel';
import { CreateOrderAddressDto } from './create-order.dto';

export class SocialOrderCustomerDto {
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @IsString()
  @Length(1, 100)
  lastName!: string;

  @IsString()
  @Length(10, 40)
  phone!: string;
}

export class SocialOrderItemDto {
  @IsEnum(OrderItemSource)
  source!: OrderItemSource;

  @IsOptional()
  @IsUUID('4')
  variantId?: string;

  @IsOptional()
  @IsString()
  @Length(1, 200)
  name?: string;

  @IsOptional()
  @Matches(/^(?:0|[1-9]\d{0,6})(?:\.\d{1,3})?$/)
  unitWeightGrams?: string;

  @IsOptional()
  @IsString()
  @MaxLength(100)
  sizeLabel?: string;

  @IsOptional()
  @IsUUID('4')
  imageMediaId?: string;

  @IsOptional()
  @IsUUID('4')
  supplierId?: string;

  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  unitSupplierPriceToman?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  supplierPreparationDays?: number;

  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  unitSalePriceToman?: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(99)
  quantity!: number;

  @IsOptional()
  @IsEnum(PlatingType)
  platingType?: PlatingType;
}

export class SocialOrderAddressDto extends OmitType(CreateOrderAddressDto, ['postalCode']) {
  @ApiPropertyOptional({ pattern: '^\\d{10}$' })
  @IsOptional()
  @IsString()
  @Matches(/^\d{10}$/)
  postalCode?: string;
}

export class CreateSocialOrderDto {
  @IsUUID('4')
  requestId!: string;

  @ApiProperty({ enum: socialOrderChannels })
  @IsIn(socialOrderChannels)
  channel!: (typeof socialOrderChannels)[number];

  @ApiPropertyOptional({
    format: 'date',
    description: 'Social order date in the Tehran calendar day.',
  })
  @IsOptional()
  @IsString()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  socialOrderDate?: string;

  @IsOptional()
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  discountToman?: number;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SocialOrderCustomerDto)
  customer!: SocialOrderCustomerDto;

  @IsDefined()
  @IsObject()
  @ValidateNested()
  @Type(() => SocialOrderAddressDto)
  shippingAddress!: SocialOrderAddressDto;

  @IsUUID('4')
  shippingCarrierId!: string;

  @IsOptional()
  @IsEnum(OrderShippingPriority)
  shippingPriority?: OrderShippingPriority;

  @IsOptional()
  @Type(() => Object)
  @IsBoolean()
  customerSmsEnabled?: boolean;

  @IsOptional()
  @IsString()
  @MaxLength(160)
  socialContact?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  customerNote?: string;

  @ApiProperty({ type: [SocialOrderItemDto] })
  @IsArray()
  @ArrayNotEmpty()
  @ArrayMaxSize(100)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => SocialOrderItemDto)
  items!: SocialOrderItemDto[];
}

export class SocialOrderPreferencesDto {
  @Type(() => Object)
  @IsBoolean()
  customerSmsEnabled!: boolean;
}

export class UpdateSocialOrderDiscountDto {
  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  discountToman!: number;

  @Type(() => Object)
  @IsInt()
  @Min(1)
  @Max(TOMAN_INT_MAX)
  expectedGrandTotalToman!: number;

  @Type(() => Object)
  @IsInt()
  @Min(0)
  @Max(TOMAN_INT_MAX)
  expectedDiscountToman!: number;

  @IsString()
  @Length(3, 500)
  reason!: string;
}

export class SocialOrderDiscountResultDto {
  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  discountToman!: number;
  grandTotalToman!: number;
  receivedToman!: number;
  balanceToman!: number;
}

export class SocialCustomerLookupInputDto {
  @IsString()
  @Length(10, 40)
  phone!: string;
}

class SocialOrderCustomerResultDto {
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  firstName!: string | null;
  @ApiProperty({ type: String, nullable: true })
  lastName!: string | null;
}

export class SocialCustomerLookupDto {
  phone!: string;
  @ApiProperty({ type: SocialOrderCustomerResultDto, nullable: true })
  customer!: SocialOrderCustomerResultDto | null;
}

export class SocialOrderResultDto {
  id!: string;
  orderNumber!: string;
  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;
  @ApiProperty({ enum: OrderChannel })
  channel!: OrderChannel;
  grandTotalToman!: number;
  customerSmsEnabled!: boolean;
}
