import { OrderChannel, OrderItemSource } from '../../../generated/prisma/enums';
import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { OrderStatus, PaymentStatus, PlatingType } from '../../../generated/prisma/enums';

export enum CustomerPaymentMethod {
  CARD_TO_CARD = 'CARD_TO_CARD',
  PAYMENT_GATEWAY = 'PAYMENT_GATEWAY',
}

export class CustomerOrderPaymentDto {
  @ApiProperty({ enum: PaymentStatus })
  status!: PaymentStatus;

  @ApiPropertyOptional()
  latestAttemptFailed?: boolean;

  @ApiProperty({ enum: CustomerPaymentMethod, nullable: true })
  method!: CustomerPaymentMethod | null;

  receiptAvailable!: boolean;

  @ApiProperty({ type: String, nullable: true })
  receiptOriginalName!: string | null;

  @ApiProperty({ type: Date, nullable: true })
  receiptUploadedAt!: Date | null;

  @ApiProperty({ type: String, nullable: true })
  rejectionReason!: string | null;
}

export class CustomerOrderMediaDto {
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

export class CustomerOrderItemDto {
  id!: string;
  @ApiProperty({ type: String, nullable: true })
  variantId!: string | null;

  @ApiProperty({ enum: OrderItemSource })
  source!: OrderItemSource;
  quantity!: number;
  productNameSnapshot!: string;

  @ApiPropertyOptional({ type: String, nullable: true, format: 'uuid' })
  campaignIdSnapshot?: string | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  campaignNameSnapshot?: string | null;
  productSlug!: string;

  @ApiProperty({ type: () => CustomerOrderMediaDto, nullable: true })
  primaryMedia!: CustomerOrderMediaDto | null;

  @ApiProperty({ type: String, nullable: true })
  variantNameSnapshot!: string | null;

  skuSnapshot!: string;

  @ApiProperty({ type: String, nullable: true })
  sizeLabelSnapshot!: string | null;

  unitSalePriceToman!: number;

  @ApiProperty({ enum: PlatingType, nullable: true })
  platingType!: PlatingType | null;

  @ApiProperty({ type: String, nullable: true })
  platingWeightGrams!: string | null;

  @ApiProperty({ type: Number, nullable: true })
  platingRateToman!: number | null;

  unitPlatingPriceToman!: number;

  @ApiProperty({ type: Number, nullable: true })
  platingLeadTimeDays!: number | null;

  @ApiProperty({ type: String, nullable: true })
  unitWeightGrams!: string | null;

  lineTotalToman!: number;
  returnableQuantity!: number;
  createdAt!: Date;
}

export class CustomerOrderSummaryDto {
  @ApiProperty({ enum: OrderChannel })
  channel!: OrderChannel;

  @ApiPropertyOptional({ description: 'The remaining balance is collected through support.' })
  manualBalanceRequired?: boolean;

  id!: string;
  orderNumber!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  merchandiseTotalToman!: number;
  platingTotalToman!: number;
  discountTotalToman!: number;

  @ApiPropertyOptional({ description: 'Wallet credit included in the order snapshot.' })
  walletAppliedToman?: number;

  @ApiPropertyOptional({
    description: 'Introductory referral credit included in discountTotalToman.',
  })
  referralDiscountToman?: number;
  shippingTotalToman!: number;
  taxTotalToman!: number;
  grandTotalToman!: number;
  returnAuthorized!: boolean;

  @ApiProperty({ type: () => CustomerOrderPaymentDto, nullable: true })
  payment!: CustomerOrderPaymentDto | null;

  @ApiProperty({ type: String, nullable: true })
  trackingCode!: string | null;

  @ApiProperty({ type: String, nullable: true })
  shippingMethodName!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uri' })
  shippingTrackingUrl!: string | null;

  @ApiProperty({ type: String, nullable: true, format: 'uri' })
  shippingCarrierLogoUrl!: string | null;

  shippingPayOnDelivery!: boolean;

  @ApiProperty({ enum: ['POST', 'COURIER'] })
  shippingDeliveryType!: 'POST' | 'COURIER';
  reservationExpiresAt!: Date;

  @ApiProperty({ type: Date, nullable: true })
  paidAt!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  cancelledAt!: Date | null;

  @ApiProperty({ type: Date, nullable: true })
  deliveredAt!: Date | null;

  createdAt!: Date;
  updatedAt!: Date;

  @ApiProperty({ type: () => CustomerOrderItemDto, isArray: true })
  items!: CustomerOrderItemDto[];
}

class CustomerLatestActiveOrderDto {
  @ApiProperty({ format: 'uuid' })
  id!: string;

  @ApiProperty({ enum: OrderStatus })
  status!: OrderStatus;

  @ApiProperty({ enum: PaymentStatus, nullable: true })
  paymentStatus!: PaymentStatus | null;
}

export class CustomerOrderCountDto {
  count!: number;
  activeCount!: number;

  @ApiProperty({ type: CustomerLatestActiveOrderDto, nullable: true })
  latestActive!: CustomerLatestActiveOrderDto | null;
}

export class CustomerOrderShippingAddressDto {
  recipientName!: string;
  phone!: string;
  province!: string;
  city!: string;
  addressLine!: string;
  @ApiProperty({ type: String, nullable: true })
  postalCode!: string | null;
}

export class CustomerOrderStatusHistoryDto {
  @ApiProperty({ enum: OrderStatus, nullable: true })
  fromStatus!: OrderStatus | null;

  @ApiProperty({ enum: OrderStatus })
  toStatus!: OrderStatus;

  createdAt!: Date;
}

export class CustomerOrderConfirmedRefundDto {
  id!: string;
  amountToman!: number;
  confirmedAt!: Date;
}

export class CustomerPurchaseRewardDto {
  @ApiProperty({ enum: ['PROCESSING', 'PENDING', 'ISSUED', 'REVOKED'] })
  status!: 'PROCESSING' | 'PENDING' | 'ISSUED' | 'REVOKED';

  @ApiProperty({ type: Number, nullable: true })
  amountToman!: number | null;

  @ApiProperty({ type: Number, nullable: true })
  activationDelayDays!: number | null;
}

export class CustomerOrderDetailDto extends CustomerOrderSummaryDto {
  @ApiPropertyOptional({ type: () => CustomerPurchaseRewardDto })
  purchaseReward?: CustomerPurchaseRewardDto;
  @ApiProperty({ type: String, nullable: true })
  customerNote!: string | null;

  @ApiProperty({ type: () => CustomerOrderShippingAddressDto })
  shippingAddress!: CustomerOrderShippingAddressDto;

  @ApiProperty({ type: () => CustomerOrderStatusHistoryDto, isArray: true })
  statusHistory!: CustomerOrderStatusHistoryDto[];

  @ApiProperty({ type: String, nullable: true })
  cancellationReason!: string | null;

  @ApiPropertyOptional({ type: () => CustomerOrderConfirmedRefundDto, isArray: true })
  confirmedRefunds?: CustomerOrderConfirmedRefundDto[];
}
