import { canCancelShipmentBeforeHandoff } from '../shipping/shipment-cancellation';
import { ShippingService } from '../shipping/shipping.service';
import { PlatingFulfillmentService } from '../plating/plating-fulfillment.service';
import { StoreMaintenanceService } from '../site-settings/store-maintenance.service';
import { priceOrderItemAdjustment } from './order-item-adjustment-pricing';
import { isNonNegativeInt32 } from '../../common/int32';
import type { SetOrderStockSourceDto } from './dto/set-order-stock-source.dto';
import { createSupplierPayables } from '../finance/create-supplier-payables';
import type { RemoveOrderItemDto, ReplaceOrderItemDto } from './dto/replace-order-item.dto';
import {
  enqueueOrderRefund,
  orderCashReceived,
  verifiedCashAttempts,
} from '../finance/order-refund-queue';
import { SaleRecognitionService } from '../finance/sale-recognition.service';
import { restoreCommittedOrderStock, settleOrderReservations } from './committed-order-stock';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DomainException } from '../../common/errors/domain-exception';

import { ErrorCode } from '../../common/errors/error-codes';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { createHash, randomUUID } from 'node:crypto';
import { calculatePlatingPriceToman } from '../../common/plating-price';
import { isNonNegativeTomanInt } from '../../common/toman';
import { Prisma, type OrderItemReplacement } from '../../generated/prisma/client';
import {
  NotificationOutboxEventType,
  NotificationOutboxStatus,
  OrderChannel,
  OrderItemSource,
  OrderStatus,
  PaymentRefundStatus,
  PaymentStatus,
  PlatingType,
  ProductStatus,
  ShipmentStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { normalizeIranianMobile, toAsciiDigits } from '../auth/phone-normalizer';
import { attachHumanAuditEvent } from '../audit/audit-event';
import {
  hasOpenCampaignFundingAttempt,
  hasV2OfferCommitment,
  orderOfferQuotaAllocations,
  releaseCampaignQuota,
} from '../campaigns/campaign-quota';
import { ORDER_ITEM_PRODUCT_PRESENTATION_SELECT } from './order-item-presentation';
import { readCatalogSilverFineness } from '../catalog/catalog-silver-fineness';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import {
  attributionPolicy,
  buildOrderAttribution,
  giftFinderVisitId,
} from '../growth-attribution/attribution';
import {
  createQuoteToken,
  matchesQuote,
  parseQuoteToken,
  quoteTokenHash,
} from '../promotions/promotion-quote';
import { normalizeCoupon, PromotionsService } from '../promotions/promotions.service';
import type { BasketOfferLine } from '../promotions/promotion-combinations';
import type { PromotionLine } from '../promotions/promotion-engine';
import type {
  BasketOfferAllocationDto,
  BasketOfferPlanDto,
  BasketLinePricingDto,
  CheckoutPriceQuoteDto,
  OfferCouponStatus,
} from '../promotions/dto/promotion.dto';
import {
  catalogCampaignConditions,
  selectCatalogPromotion,
} from '../promotions/promotion-presentation';
import { effectiveCampaignPrice, hasValidCampaignBase } from '../pricing/campaign-base-price';
import { NotificationOutboxService } from '../notifications/notification-outbox.service';
import { ShippingPricingService } from '../shipping/shipping-pricing.service';
import { ShippingCarriersService } from '../shipping/shipping-carriers.service';
import {
  dedicatedStockEnabled,
  lockInventory,
  reserveDedicated,
  selectOrderStock,
  settleDedicatedOrder,
  supplierStockItems,
  updateSource,
} from '../inventory/dedicated-order-stock';
import type { OrderStockSource } from '../../generated/prisma/enums';
import { resolveVariantInventoryRequirements } from '../inventory/variant-inventory-requirements';
import { CartRecoveryService } from './cart-recovery.service';
import { loadCartReviewItems, loadRecoveryItems } from './cart-recovery-pricing';
import { WalletCheckoutService } from '../wallet/wallet-checkout.service';
import { allocateCheckoutDiscount } from '../wallet/wallet-checkout';
import {
  checkoutBenefitSegments,
  checkoutWalletExclusion,
  recordCheckoutBenefitSegments,
} from '../wallet/checkout-benefit-segments';
import { quoteReferralCheckout } from '../referrals/referral-checkout';
import { lockReferralBuyer } from '../referrals/referral-eligibility';
import { purchaseRewardLines, type PurchaseRewardBasis } from '../wallet/purchase-reward-basis';
import type { CustomerPurchaseRewardDto } from './dto/customer-order-response.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import { CreateOrderAddressDto, CreateOrderDto, CreateOrderItemDto } from './dto/create-order.dto';
import {
  AdminListOrdersQueryDto,
  AdminOrderOverviewQueryDto,
  ListOrdersQueryDto,
} from './dto/list-orders-query.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import {
  FUNDED_ORDER_RESERVATION_MS,
  hasRestrictedOrderFunding,
  STANDARD_ORDER_RESERVATION_MS,
} from './order-reservation-policy';

import type { CreateSocialOrderDto } from './dto/social-order.dto';
import { customerOrderOwnership, isSocialOrderChannel, socialOrderChannels } from './order-channel';
import { ORDER_INVOICE_SELECT, legacyInvoiceProductId, toOrderInvoice } from './order-invoice-data';
import { renderOrderInvoice } from './order-invoice';
import { normalizeSocialOrder, normalizeSocialOrderItem } from './social-order-input';
import { socialOrderFieldErrors } from './social-order-fields';

const SOCIAL_ORDER_SELECT = {
  id: true,
  orderNumber: true,
  channel: true,
  status: true,
  grandTotalToman: true,
  customerSmsEnabled: true,
} satisfies Prisma.OrderSelect;

function orderItemSignature(
  items: Array<{
    variantId: string | null;
    productNameSnapshot: string;
    quantity: number;
    unitSalePriceToman: number;
    platingType?: PlatingType | null;
  }>,
) {
  return JSON.stringify(
    items
      .map((item) =>
        JSON.stringify([
          item.variantId ?? item.productNameSnapshot.normalize('NFKC').trim().replace(/\s+/g, ' '),
          item.quantity,
          item.unitSalePriceToman,
          item.platingType ?? null,
        ]),
      )
      .sort(),
  );
}

function orderNumberForId(id: string) {
  return `HS-${id.replaceAll('-', '').slice(0, 16).toUpperCase()}`;
}

const LEGACY_CANCELLATION_REASON_TRANSLATIONS = new Map<string, string>([
  ['cancelled by customer', 'لغو سفارش توسط مشتری'],
  ['canceled by customer', 'لغو سفارش توسط مشتری'],
  ['customer cancellation', 'لغو سفارش توسط مشتری'],
  ['order cancelled by customer', 'لغو سفارش توسط مشتری'],
  ['order canceled by customer', 'لغو سفارش توسط مشتری'],
  ['manager cancellation', 'لغو سفارش توسط مدیریت'],
  ['cancelled by manager', 'لغو سفارش توسط مدیریت'],
  ['canceled by manager', 'لغو سفارش توسط مدیریت'],
  ['cancelled by management', 'لغو سفارش توسط مدیریت'],
  ['canceled by management', 'لغو سفارش توسط مدیریت'],
]);

function checkoutBenefit(promotion: {
  merchandiseDiscountToman: number;
  shippingDiscountToman: number;
}) {
  return promotion.merchandiseDiscountToman + promotion.shippingDiscountToman;
}

function offerLineDiscounts(
  offerLines: readonly BasketOfferLine[],
  offers: readonly BasketOfferAllocationDto[],
) {
  const amounts = new Map<string, number>();
  for (const { items } of offers) {
    for (const { lineId, discountToman } of items)
      amounts.set(lineId, (amounts.get(lineId) ?? 0) + discountToman);
  }
  return offerLines.map(({ lineId }) => amounts.get(lineId) ?? 0);
}

function basketPricingLines(
  offerLines: readonly BasketOfferLine[],
  items: readonly PreparedOrderItem[],
  discounts: readonly number[],
  offerPlan: BasketOfferPlanDto | null,
): BasketLinePricingDto[] {
  const quotaLimited = new Map(
    offerPlan?.ordinaryItems
      .filter(({ quotaLimited }) => quotaLimited)
      .map(({ lineId, quantity }) => [lineId, quantity]),
  );
  return offerLines.map((line, index) => {
    const { lineId, unitSalePriceToman, quantity, campaignBasePriceToman } = line;
    const unitPlatingToman = items[index].unitPlatingPriceToman;
    const campaignDiscountToman = discounts[index];
    return {
      lineId,
      quantity,
      unitBaseToman: hasValidCampaignBase(unitSalePriceToman, campaignBasePriceToman)
        ? campaignBasePriceToman
        : null,
      unitRegularToman: unitSalePriceToman,
      unitPlatingToman,
      campaignDiscountToman,
      lineTotalToman: (unitSalePriceToman + unitPlatingToman) * quantity - campaignDiscountToman,
      quotaLimitedQuantity: quotaLimited.get(lineId) ?? 0,
    };
  });
}

function offerPrecedes(
  left: { campaignId: string; priority: number },
  right: { campaignId: string; priority: number },
) {
  return (
    left.priority > right.priority ||
    (left.priority === right.priority && left.campaignId < right.campaignId)
  );
}

function customerFacingCancellationReason(reason: string | null | undefined): string | null {
  const normalizedReason = reason?.trim();
  if (!normalizedReason) return null;

  return (
    LEGACY_CANCELLATION_REASON_TRANSLATIONS.get(normalizedReason.toLowerCase()) ?? normalizedReason
  );
}

type ShippingCarrierPresentation = Readonly<{
  name: string | null;
  trackingUrl: string | null;
  logoUrl: string | null;
}>;

function publicShippingMethodName(
  shipment: Readonly<{
    provider: string;
    providerServiceName: string | null;
    carrierNameSnapshot: string | null;
    carrierPresentationSnapshottedAt: Date | null;
  }> | null,
  fallback: ShippingCarrierPresentation | null,
): string | null {
  if (!shipment) return null;
  if (shipment.carrierPresentationSnapshottedAt) {
    return shipment.carrierNameSnapshot ?? shipment.providerServiceName ?? shipment.provider;
  }
  if (fallback?.name) return fallback.name;
  if (shipment.providerServiceName) return shipment.providerServiceName;
  if (shipment.provider.toLowerCase() === 'postex') return 'پستکس';
  if (shipment.provider.toLowerCase() === 'manual') return 'ارسال فروشگاه';
  return shipment.provider;
}

const CUSTOMER_ORDER_ITEM_SELECT = {
  id: true,
  variantId: true,
  source: true,
  quantity: true,
  imageMedia: {
    select: { storageKey: true, mimeType: true, altText: true, width: true, height: true },
  },
  productNameSnapshot: true,
  campaignIdSnapshot: true,
  campaignNameSnapshot: true,
  variantNameSnapshot: true,
  skuSnapshot: true,
  sizeLabelSnapshot: true,
  unitSalePriceToman: true,
  platingType: true,
  platingWeightGrams: true,
  platingRateToman: true,
  unitPlatingPriceToman: true,
  platingLeadTimeDays: true,
  unitWeightGrams: true,
  lineTotalToman: true,
  returnAllocatedQuantity: true,
  createdAt: true,
  variant: {
    select: {
      product: {
        select: ORDER_ITEM_PRODUCT_PRESENTATION_SELECT,
      },
    },
  },
} satisfies Prisma.OrderItemSelect;

const CUSTOMER_ORDER_LIST_SELECT = {
  id: true,
  channel: true,
  manualBalanceRequired: true,
  orderNumber: true,
  status: true,
  merchandiseTotalToman: true,
  platingTotalToman: true,
  discountTotalToman: true,
  walletAppliedToman: true,
  referralDiscountToman: true,
  shippingTotalToman: true,
  shippingCarrierNameSnapshot: true,
  shippingCarrierTrackingUrlSnapshot: true,
  shippingPricingModeSnapshot: true,
  shippingDeliveryTypeSnapshot: true,
  shippingCarrierLogoSnapshot: { select: { storageKey: true } },
  taxTotalToman: true,
  grandTotalToman: true,
  reservationExpiresAt: true,
  paidAt: true,
  cancelledAt: true,
  deliveredAt: true,
  returnAuthorizedAt: true,
  createdAt: true,
  updatedAt: true,
  shipment: {
    select: {
      provider: true,
      providerServiceCode: true,
      providerServiceName: true,
      carrierNameSnapshot: true,
      carrierTrackingUrlSnapshot: true,
      carrierLogoSnapshot: { select: { storageKey: true } },
      carrierPresentationSnapshottedAt: true,
      trackingCode: true,
      deliveryTypeSnapshot: true,
    },
  },
  payment: {
    select: {
      status: true,
      attempts: {
        take: 1,
        orderBy: { createdAt: 'desc' as const },
        select: {
          provider: true,
          status: true,
          receiptOriginalName: true,
          receiptUploadedAt: true,
        },
      },
    },
  },
  items: {
    where: { removedAt: null },
    select: CUSTOMER_ORDER_ITEM_SELECT,
  },
} satisfies Prisma.OrderSelect;

const CUSTOMER_ORDER_DETAIL_SELECT = {
  ...CUSTOMER_ORDER_LIST_SELECT,
  customerNote: true,
  purchaseRewardJob: { select: { status: true, calculation: true } },
  walletRewardLots: {
    where: { source: 'PURCHASE' },
    take: 1,
    select: { grantedToman: true, revokedToman: true, activatedAt: true },
  },
  payment: {
    select: {
      status: true,
      refunds: {
        where: { status: PaymentRefundStatus.CONFIRMED, confirmedAt: { not: null } },
        orderBy: [{ confirmedAt: 'asc' as const }, { id: 'asc' as const }],
        select: { id: true, amountToman: true, confirmedAt: true },
      },
      attempts: {
        take: 1,
        orderBy: { createdAt: 'desc' as const },
        select: {
          provider: true,
          status: true,
          failureCode: true,
          failureMessage: true,
          receiptOriginalName: true,
          receiptUploadedAt: true,
        },
      },
    },
  },
  shippingAddress: {
    select: {
      recipientName: true,
      phone: true,
      province: true,
      city: true,
      addressLine: true,
      postalCode: true,
    },
  },
  statusHistory: {
    orderBy: {
      createdAt: 'asc',
    },
    select: {
      fromStatus: true,
      toStatus: true,
      reason: true,
      createdAt: true,
    },
  },
} satisfies Prisma.OrderSelect;

const ADMIN_ORDER_LIST_INCLUDE = {
  fulfillmentPlan: { select: { supplyDay: true, dispatchDay: true } },
  user: {
    select: {
      id: true,
      phone: true,
      firstName: true,
      lastName: true,
    },
  },
  returnAuthorizedBy: {
    select: {
      id: true,
      phone: true,
      firstName: true,
      lastName: true,
    },
  },
  items: {
    where: { removedAt: null },
    include: {
      imageMedia: {
        select: { storageKey: true, mimeType: true, altText: true, width: true, height: true },
      },
      variant: {
        select: {
          product: {
            select: ORDER_ITEM_PRODUCT_PRESENTATION_SELECT,
          },
        },
      },
    },
  },
  shippingAddress: true,
  payment: {
    select: {
      id: true,
      status: true,
      amountToman: true,
      verifiedReceivedToman: true,
      refundedAmountToman: true,
      refundAllocatedToman: true,
      paidAt: true,
      createdAt: true,
      updatedAt: true,
      attempts: {
        take: 3,
        orderBy: {
          createdAt: 'desc' as const,
        },
        select: {
          id: true,
          provider: true,
          status: true,
          amountToman: true,
          providerReference: true,
          failureCode: true,
          failureMessage: true,
          verifiedAt: true,
          receiptMimeType: true,
          receiptOriginalName: true,
          receiptSizeBytes: true,
          receiptUploadedAt: true,
          receiptAccountId: true,
          createdAt: true,
        },
      },
    },
  },
  shipment: {
    select: {
      id: true,
      provider: true,
      providerServiceCode: true,
      providerServiceName: true,
      status: true,
      providerCreationState: true,
      shippingCostToman: true,
      totalWeightGrams: true,
      estimatedDeliveryDays: true,
      providerShipmentId: true,
      trackingCode: true,
      deliveryTypeSnapshot: true,
      shippedAt: true,
      deliveredAt: true,
      createdAt: true,
      updatedAt: true,
      statusHistory: {
        orderBy: { createdAt: 'asc' as const },
        select: {
          id: true,
          fromStatus: true,
          toStatus: true,
          reason: true,
          createdAt: true,
          actor: {
            select: { id: true, phone: true, firstName: true, lastName: true },
          },
        },
      },
    },
  },
  statusHistory: {
    orderBy: {
      createdAt: 'asc' as const,
    },
    select: {
      id: true,
      fromStatus: true,
      toStatus: true,
      reason: true,
      createdAt: true,
      actor: {
        select: {
          id: true,
          phone: true,
          firstName: true,
          lastName: true,
        },
      },
    },
  },
} satisfies Prisma.OrderInclude;

type AdminOrderReadAccess = { finance: boolean; receiptReview: boolean; recordReceipt: boolean };

const orderReceiptReview: Prisma.OrderWhereInput = {
  payment: {
    is: {
      OR: [{ status: 'AWAITING_REVIEW' }, { attempts: { some: { status: 'AWAITING_REVIEW' } } }],
    },
  },
};

const orderAttention: Prisma.OrderWhereInput = {
  OR: [
    { payment: { is: { status: 'RECONCILIATION_REQUIRED' } } },
    { shipment: { is: { status: 'FAILED' } } },
    {
      status: 'PAID',
      OR: [{ payment: { is: null } }, { payment: { is: { status: { not: 'PAID' } } } }],
    },
  ],
};

type CustomerOrderListRecord = Prisma.OrderGetPayload<{
  select: typeof CUSTOMER_ORDER_LIST_SELECT;
}>;

type CustomerOrderDetailRecord = Prisma.OrderGetPayload<{
  select: typeof CUSTOMER_ORDER_DETAIL_SELECT;
}>;

type OrderItemProductPresentation = Prisma.ProductGetPayload<{
  select: typeof ORDER_ITEM_PRODUCT_PRESENTATION_SELECT;
}>;

type AdminOrderListRecord = Prisma.OrderGetPayload<{
  include: typeof ADMIN_ORDER_LIST_INCLUDE;
}>;

type PreparedOrderItem = {
  productId: string;
  variantId: string;
  quantity: number;
  productNameSnapshot: string;
  variantNameSnapshot?: string;
  skuSnapshot: string;
  sizeLabelSnapshot?: string;
  unitSalePriceToman: number;
  unitSupplierPriceToman?: number;
  supplierIdSnapshot?: string;
  supplierNameSnapshot?: string;
  supplierPreparationDaysSnapshot?: number;
  productPreparationDays?: number;
  platingType?: PlatingType;
  platingWeightGrams?: string;
  platingRateToman?: number;
  unitPlatingPriceToman: number;
  platingLeadTimeDays?: number;
  unitWeightGrams?: string;
  lineTotalToman: number;
};

@Injectable()
export class OrdersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly publicMediaUrl?: PublicMediaUrlService,
    @Optional() private readonly config?: ConfigService,
    @Optional() private readonly shippingPricing?: ShippingPricingService,
    @Optional() private readonly shippingCarriers?: ShippingCarriersService,
    @Optional() private readonly outbox?: NotificationOutboxService,
    @Optional() private readonly promotions?: PromotionsService,
    @Optional() private readonly walletCheckout?: WalletCheckoutService,
    @Optional() private readonly cartRecovery?: CartRecoveryService,
    @Optional() private readonly saleRecognition?: SaleRecognitionService,
    @Optional() private readonly shipping?: ShippingService,
    @Optional() private readonly platingFulfillment?: PlatingFulfillmentService,
    private readonly maintenance?: StoreMaintenanceService,
  ) {}

  async createOrder(userId: string, dto: CreateOrderDto) {
    this.assertUniqueItemSelections(dto.items);
    const customerNote = dto.customerNote?.trim() || null;
    const quote = dto.quoteToken ? parseQuoteToken(dto.quoteToken) : null;
    if (
      (dto.quoteToken ||
        dto.confirmOrdinaryPrice ||
        dto.couponCode ||
        dto.useWalletCredit ||
        dto.useReferralCredit ||
        dto.savedCartId) &&
      !quote
    )
      throw this.quoteChanged();
    const tokenHash = dto.quoteToken ? quoteTokenHash(dto.quoteToken) : null;

    const order = await this.prisma.$transaction(async (transaction) => {
      const maintenance = await this.maintenance?.enter(transaction);
      let lockedOfferCampaigns: { id: string }[] = [];
      if (quote && tokenHash) {
        await transaction.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${quote.orderId}, 0))`;
        const existing = await transaction.order.findFirst({
          where: { id: quote.orderId, userId, priceQuote: { tokenHash } },
          select: CUSTOMER_ORDER_DETAIL_SELECT,
        });
        if (existing) return existing;
        if (maintenance) this.maintenance?.requireAllowed(maintenance, 'websiteOrdersPaused');
        if (quote.expiresAt <= Date.now() || !this.promotions) throw this.quoteChanged();
        // Match payment's buyer, campaign, and referral budget lock order.
        if (dto.useReferralCredit) await lockReferralBuyer(transaction, userId);
        if (quote.version === 2)
          lockedOfferCampaigns = await this.promotions.lockCheckoutOfferCampaigns(
            transaction,
            quote.campaignId,
            normalizeCoupon(dto.couponCode),
          );
        else if (quote.campaignId)
          await this.promotions.lockCampaign(transaction, quote.campaignId);
      } else if (maintenance) {
        this.maintenance?.requireAllowed(maintenance, 'websiteOrdersPaused');
      }
      const shippingAddress = await this.resolveShippingAddress(transaction, userId, dto);

      const warehouse = await transaction.warehouse.findFirst({
        where: {
          isDefault: true,
          isActive: true,
          deletedAt: null,
        },
        select: {
          id: true,
        },
      });

      if (!warehouse) {
        throw new BadRequestException('No active default warehouse is configured.');
      }

      const {
        preparedItems,
        lines,
        shippingSelection,
        totals,
        promotion,
        wallet,
        binding,
        referral,
        discounts,
        benefits,
        offerPlan,
        quoteVersion,
      } = await this.priceOrder(transaction, userId, dto, shippingAddress, Boolean(quote), true);
      if (
        (quoteVersion === 2 && !quote) ||
        (quote &&
          (quote.version !== quoteVersion ||
            quote.campaignId !== (promotion?.campaignId ?? null) ||
            !matchesQuote(this.quoteSecret(), quote, binding, new Date()))) ||
        offerPlan?.offers.some(
          ({ campaignId }) => !lockedOfferCampaigns.some(({ id }) => id === campaignId),
        ) ||
        (offerPlan?.quotaLimited && !dto.confirmOrdinaryPrice)
      ) {
        throw this.quoteChanged();
      }
      const {
        merchandiseTotalToman,
        platingTotalToman,
        shippingTotalToman,
        payableToman: grandTotalToman,
      } = totals;
      const orderId = quote?.orderId ?? randomUUID();
      const orderNumber = orderNumberForId(orderId);
      const appliedOffers = offerPlan?.offers ?? [];
      const quotaAllocations = appliedOffers.length
        ? orderOfferQuotaAllocations(appliedOffers)
        : (promotion?.quotaAllocations ?? []);
      const campaignQuotaRestricted = quotaAllocations.length > 0 || appliedOffers.length > 0;
      const offerItemIds = new Map(
        appliedOffers.length
          ? preparedItems.map(({ variantId, platingType }) => [
              `${variantId}/${platingType ?? ''}`,
              randomUUID(),
            ])
          : [],
      );
      const offerSnapshot = offerPlan && {
        ...offerPlan,
        offers: appliedOffers.map((offer) => ({
          ...offer,
          items: offer.items.map((item) => ({
            ...item,
            orderItemId: offerItemIds.get(item.lineId)!,
          })),
          ...(offer.shippingQualifiers
            ? {
                shippingQualifiers: offer.shippingQualifiers.map((item) => ({
                  ...item,
                  orderItemId: offerItemIds.get(item.lineId)!,
                })),
              }
            : {}),
        })),
      };
      const reservationDuration = hasRestrictedOrderFunding({
        campaignQuotaRestricted,
        walletAppliedToman: wallet?.amountToman,
        referralCheckoutAttributionId: referral?.attributionId,
      })
        ? FUNDED_ORDER_RESERVATION_MS
        : STANDARD_ORDER_RESERVATION_MS;
      const inventoryExpiresAt = Date.now() + reservationDuration;
      const reservationExpiresAt = new Date(
        referral
          ? Math.min(inventoryExpiresAt, Date.parse(referral.expiresAt))
          : inventoryExpiresAt,
      );
      if (+reservationExpiresAt <= Date.now()) throw this.quoteChanged();
      const attribution = await buildOrderAttribution(
        transaction,
        dto.attribution,
        attributionPolicy(this.config),
      );

      const silverFineness = await readCatalogSilverFineness(
        transaction,
        preparedItems.map(({ productId }) => productId),
      );
      const campaignProducts = new Set(promotion?.rule.eligibleProductIds);
      const purchaseRewardBasis = {
        couponApplied:
          promotion?.rule.coupon ?? appliedOffers.some(({ couponApplied }) => couponApplied),
        shippingDiscountToman: totals.shippingDiscountToman,
        ...(referral ? { referralAllowsPurchaseReward: referral.allowPurchaseReward } : {}),
        items: preparedItems.map((item, index) => ({
          variantId: item.variantId,
          platingType: item.platingType ?? null,
          productId: item.productId,
          categoryIds: [...lines[index].categoryIds],
          directDiscountToman: discounts[index],
          ...(benefits[index]
            ? {
                benefitSegments: recordCheckoutBenefitSegments(
                  benefits[index]!,
                  item.unitSalePriceToman,
                  wallet?.lineAmounts[index] ?? 0,
                ),
              }
            : {}),
        })),
      } satisfies PurchaseRewardBasis;
      const order = await transaction.order.create({
        data: {
          id: orderId,
          orderNumber,
          userId,
          warehouseId: warehouse.id,
          status: OrderStatus.PENDING_PAYMENT,
          merchandiseTotalToman,
          platingTotalToman,
          shippingTotalToman,
          ...shippingSelection.snapshot,
          grandTotalToman,
          purchaseRewardBasis,
          ...(wallet ? { walletAppliedToman: wallet.amountToman } : {}),
          ...(referral
            ? {
                referralCheckoutAttributionId: referral.attributionId,
                referralCheckoutRuleCode: referral.ruleCode,
                referralCheckoutExpiresAt: new Date(referral.expiresAt),
                referralDiscountToman: referral.amountToman,
              }
            : {}),
          ...(campaignQuotaRestricted ? { campaignQuotaRestricted: true } : {}),
          ...(quotaAllocations.length
            ? { campaignQuotaAllocations: { createMany: { data: quotaAllocations } } }
            : {}),
          ...(quote && tokenHash
            ? {
                discountTotalToman: totals.discountTotalToman,
                priceQuote: {
                  create: {
                    tokenHash,
                    campaignId: promotion?.campaignId ?? null,
                    merchandiseDiscountToman:
                      offerPlan?.merchandiseDiscountToman ??
                      promotion?.merchandiseDiscountToman ??
                      0,
                    shippingDiscountToman: totals.shippingDiscountToman,
                    ...(appliedOffers.length
                      ? {
                          offerCommitments: {
                            createMany: {
                              data: appliedOffers.map(
                                ({
                                  campaignId,
                                  merchandiseDiscountToman,
                                  shippingDiscountToman,
                                }) => ({
                                  campaignId,
                                  merchandiseDiscountToman,
                                  shippingDiscountToman,
                                }),
                              ),
                            },
                          },
                        }
                      : {}),
                    snapshot: {
                      version: quoteVersion,
                      ...totals,
                      baseShippingToman: shippingSelection.costToman,
                      rule: promotion?.rule ?? null,
                      ...(offerSnapshot ? { offerPlan: offerSnapshot } : {}),
                      ...(referral ? { referral } : {}),
                      ...(wallet
                        ? {
                            walletPolicyVersion: wallet.policyVersion,
                            walletBandCode: wallet.bandCode,
                          }
                        : {}),
                      items: preparedItems.map((item, index) => ({
                        ...purchaseRewardBasis.items[index],
                        quantity: item.quantity,
                        unitSalePriceToman: item.unitSalePriceToman,
                        unitPlatingPriceToman: item.unitPlatingPriceToman,
                        ...(wallet ? { walletAppliedToman: wallet.lineAmounts[index] } : {}),
                      })),
                    },
                  },
                },
              }
            : {}),
          customerNote,
          reservationExpiresAt,
          ...(dto.growthDevice ? { growthDevice: dto.growthDevice } : {}),
          giftFinderVisitId: giftFinderVisitId(dto.attribution),
          ...(attribution ? { attribution: { create: attribution } } : {}),
          shippingAddress: {
            create: shippingAddress,
          },
          items: {
            create: preparedItems.map((item, index) => ({
              ...(offerItemIds.size
                ? { id: offerItemIds.get(`${item.variantId}/${item.platingType ?? ''}`)! }
                : {}),
              variantId: item.variantId,
              quantity: item.quantity,
              productNameSnapshot: item.productNameSnapshot,
              ...(promotion &&
              campaignProducts.has(item.productId) &&
              (promotion.rule.kind !== 'BUNDLE' ||
                promotion.rule.bundleProductIds.includes(item.productId))
                ? {
                    campaignIdSnapshot: promotion.campaignId,
                    campaignNameSnapshot: promotion.campaignName,
                  }
                : {}),
              variantNameSnapshot: item.variantNameSnapshot,
              skuSnapshot: item.skuSnapshot,
              sizeLabelSnapshot: item.sizeLabelSnapshot,
              unitSalePriceToman: item.unitSalePriceToman,
              unitSupplierPriceToman: item.unitSupplierPriceToman,
              supplierIdSnapshot: item.supplierIdSnapshot,
              supplierNameSnapshot: item.supplierNameSnapshot,
              supplierPreparationDaysSnapshot: item.supplierPreparationDaysSnapshot,
              platingType: item.platingType,
              platingWeightGrams: item.platingWeightGrams,
              platingRateToman: item.platingRateToman,
              unitPlatingPriceToman: item.unitPlatingPriceToman,
              platingLeadTimeDays: item.platingLeadTimeDays,
              unitWeightGrams: item.unitWeightGrams,
              silverFinenessPermilleSnapshot: silverFineness.get(item.productId) ?? null,
              silverFinenessCaptured: true,
              lineTotalToman: item.lineTotalToman,
              ...(wallet ? { walletAppliedToman: wallet.lineAmounts[index] } : {}),
            })),
          },
        },
        select: {
          id: true,
        },
      });

      await transaction.orderStatusHistory.create({
        data: {
          orderId: order.id,
          actorUserId: userId,
          fromStatus: null,
          toStatus: OrderStatus.PENDING_PAYMENT,
          reason: 'Order created',
        },
      });

      if (wallet) {
        await this.walletCheckout?.reserve(
          transaction,
          {
            id: order.id,
            userId,
            walletAppliedToman: wallet.amountToman,
          },
          `checkout:order:${order.id}`,
        );
      }
      await this.reserveInventory(transaction, warehouse.id, order.id, preparedItems, userId);
      await this.cartRecovery?.closeForOrder(transaction, {
        userId,
        orderId: order.id,
        cartId: dto.savedCartId,
        revision: dto.savedCartRevision,
        items: dto.items,
      });

      return transaction.order.findUniqueOrThrow({
        where: {
          id: order.id,
        },
        select: CUSTOMER_ORDER_DETAIL_SELECT,
      });
    });

    return this.toCustomerOrder(order, null);
  }

  async lookupSocialCustomer(rawPhone: string) {
    const phone = normalizeIranianMobile(rawPhone);
    const customer = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true, firstName: true, lastName: true, isActive: true, deletedAt: true },
    });
    if (!customer) return { phone, customer: null };
    if (!customer.isActive || customer.deletedAt) {
      throw new ConflictException('پروفایل این شماره برای ثبت سفارش در دسترس نیست.');
    }
    const { id, firstName, lastName } = customer;
    return { phone, customer: { id, firstName, lastName } };
  }

  createSocialOrder(
    actorUserId: string,
    dto: CreateSocialOrderDto,
    intake?: {
      tx: Prisma.TransactionClient;
      silent: boolean;
      duplicateReason?: string;
      canRepeat: boolean;
      requestFingerprint: string;
    },
  ) {
    const input = normalizeSocialOrder(dto);
    const requestHash = createHash('sha256')
      .update(JSON.stringify(intake ? { input, fingerprint: intake.requestFingerprint } : input))
      .digest('hex');
    const create = async (tx: Prisma.TransactionClient) => {
      const maintenance = await this.maintenance?.enter(tx);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`social-order:${input.requestId}`}, 0))`;
      const existing = await tx.order.findUnique({
        where: { socialRequestId: input.requestId },
        select: { ...SOCIAL_ORDER_SELECT, socialRequestHash: true },
      });
      if (existing) {
        if (existing.socialRequestHash !== requestHash) {
          throw new ConflictException('این شناسهٔ ثبت با اطلاعات دیگری استفاده شده است.');
        }
        const { socialRequestHash: _hash, ...order } = existing;
        return order;
      }

      if (maintenance) this.maintenance?.requireAllowed(maintenance, 'socialOrdersPaused');
      const warehouse = await tx.warehouse.findFirst({
        where: { isDefault: true, isActive: true, deletedAt: null },
        select: { id: true },
      });
      if (!warehouse) throw new BadRequestException('انبار پیش‌فرض فعال تعریف نشده است.');
      if (!this.shippingCarriers) throw new BadRequestException('سرویس روش ارسال در دسترس نیست.');
      const items = await this.prepareSocialOrderItems(tx, input.items);
      const carrier = await this.shippingCarriers
        .quoteForCheckout(input.shippingCarrierId, 0, input.shippingAddress, tx, 'SOCIAL')
        .catch((error: unknown) => {
          if (!(error instanceof BadRequestException)) throw error;
          throw socialOrderFieldErrors({
            'order.shippingCarrierId': 'روش ارسال فعال و مناسب نشانی را انتخاب کنید.',
          });
        });
      const total = items.reduce((sum, item) => sum + item.lineTotalToman, 0);
      this.assertSafeTomanAmount(total);
      const discount = input.discountToman ?? 0;
      if (discount >= total || !isNonNegativeTomanInt(discount)) {
        throw socialOrderFieldErrors({
          'order.discountToman': 'تخفیف کل باید کمتر از جمع اقلام سفارش باشد.',
        });
      }
      const payable = total - discount;

      // OTP and admin intake share the database's canonical phone identity.
      await tx.user.createMany({ data: input.customer, skipDuplicates: true });
      const customer = await tx.user.findUniqueOrThrow({
        where: { phone: input.customer.phone },
        select: { id: true, isActive: true, deletedAt: true },
      });
      if (!customer.isActive || customer.deletedAt) {
        throw new ConflictException('پروفایل این شماره برای ثبت سفارش در دسترس نیست.');
      }

      let duplicateReason: string | undefined;
      if (intake) {
        const reason = intake.duplicateReason?.trim();
        if (reason && !intake.canRepeat) {
          throw new ForbiddenException(
            'ادامه پس از هشدار شباهت به مجوز تغییر وضعیت سفارش نیاز دارد.',
          );
        }
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`social-order-customer:${customer.id}`}, 0))`;
        const recent = await tx.order.findMany({
          where: {
            userId: customer.id,
            channel: { in: [...socialOrderChannels] },
            createdAt: { gte: new Date(Date.now() - 24 * 60 * 60 * 1000) },
            status: { notIn: ['CANCELLED', 'EXPIRED'] },
            merchandiseTotalToman: total,
          },
          select: {
            orderNumber: true,
            items: {
              where: { removedAt: null },
              select: {
                variantId: true,
                productNameSnapshot: true,
                quantity: true,
                unitSalePriceToman: true,
                platingType: true,
              },
            },
          },
          orderBy: { createdAt: 'desc' },
          take: 30,
        });
        const signature = orderItemSignature(items);
        const duplicate = recent.find((order) => orderItemSignature(order.items) === signature);
        if (duplicate) {
          if (!reason || reason.length < 3) {
            throw new ConflictException(
              `سفارش مشابه ${duplicate.orderNumber} پیدا شد. ادامه به مجوز و ثبت دلیل نیاز دارد.`,
            );
          }
          duplicateReason = `سفارش مشابه ${duplicate.orderNumber} · ${reason}`;
        }
      }

      const id = randomUUID();
      const itemIds = dedicatedStockEnabled() ? items.map(() => randomUUID()) : [];
      const forced = new Map<string, OrderStockSource>(
        itemIds.flatMap((itemId, index) =>
          input.items[index].supplierId ? [[itemId, 'SUPPLIER']] : [],
        ),
      );
      const order = await tx.order.create({
        data: {
          id,
          orderNumber: orderNumberForId(id),
          channel: input.channel,
          socialRequestId: input.requestId,
          socialRequestHash: requestHash,
          socialContact: input.socialContact,
          socialCustomerName: `${input.customer.firstName} ${input.customer.lastName}`,
          socialOrderDate: input.socialOrderDate,
          shippingPriority: input.shippingPriority,
          customerSmsEnabled: input.customerSmsEnabled,
          customerNote: input.customerNote,
          userId: customer.id,
          warehouseId: warehouse.id,
          merchandiseTotalToman: total,
          discountTotalToman: discount,
          grandTotalToman: payable,
          ...carrier.snapshot,
          reservationExpiresAt: new Date(Date.now() + STANDARD_ORDER_RESERVATION_MS),
          shippingAddress: { create: input.shippingAddress },
          items: {
            create: items.map((item, index) =>
              itemIds.length ? { ...item, id: itemIds[index] } : item,
            ),
          },
          payment: { create: { amountToman: payable } },
          statusHistory: {
            create: {
              actorUserId,
              toStatus: OrderStatus.PENDING_PAYMENT,
              reason: duplicateReason ?? 'ثبت سفارش سوشال توسط اپراتور',
            },
          },
        },
        select: SOCIAL_ORDER_SELECT,
      });
      await this.reserveInventory(tx, warehouse.id, order.id, items, actorUserId, { forced });
      if (!intake?.silent) await this.enqueueSocialRegistration(tx, order.id);
      return attachHumanAuditEvent(order, {
        title: `سفارش سوشال ${order.orderNumber} ثبت شد.`,
        operationType: 'CREATE',
        entityName: order.orderNumber,
        changes: [],
      });
    };
    return intake ? create(intake.tx) : this.prisma.$transaction(create);
  }

  async enqueueSocialRegistration(
    tx: Prisma.TransactionClient,
    orderId: string,
    payment?: { receivedToman: number; balanceToman: number },
  ) {
    await this.outbox?.enqueueOrderEvent(tx, {
      type: NotificationOutboxEventType.SOCIAL_ORDER_REGISTERED,
      orderId,
      deduplicationKey: `order:${orderId}:social-registered`,
      payload: payment,
    });
  }

  updateSocialOrderSms(orderId: string, customerSmsEnabled: boolean) {
    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, orderId);
      const current = await tx.order.findUnique({
        where: { id: orderId },
        select: SOCIAL_ORDER_SELECT,
      });
      if (!current || current.channel === OrderChannel.WEBSITE) {
        throw new NotFoundException('سفارش سوشال پیدا نشد.');
      }
      if (current.customerSmsEnabled === customerSmsEnabled) return current;

      const order = await tx.order.update({
        where: { id: orderId },
        data: { customerSmsEnabled },
        select: SOCIAL_ORDER_SELECT,
      });
      if (!customerSmsEnabled) {
        await tx.notificationOutboxEvent.updateMany({
          where: {
            aggregateType: 'ORDER',
            aggregateId: orderId,
            status: {
              in: [
                NotificationOutboxStatus.PENDING,
                NotificationOutboxStatus.PROCESSING,
                NotificationOutboxStatus.FAILED,
              ],
            },
          },
          data: {
            status: NotificationOutboxStatus.SKIPPED,
            processedAt: new Date(),
            claimedAt: null,
            lastError: null,
          },
        });
      }
      return attachHumanAuditEvent(order, {
        title: `تنظیم پیامک سفارش ${order.orderNumber} تغییر کرد.`,
        operationType: 'UPDATE',
        entityName: order.orderNumber,
        changes: [
          {
            field: 'customerSmsEnabled',
            label: 'پیامک مشتری',
            before: current.customerSmsEnabled,
            after: customerSmsEnabled,
          },
        ],
      });
    });
  }

  async socialReceiptAmounts(tx: Prisma.TransactionClient, orderId: string) {
    const order = await tx.order.findUniqueOrThrow({
      where: { id: orderId },
      select: SOCIAL_ORDER_SELECT,
    });
    const amounts = await tx.paymentReceiptProof.aggregate({
      where: { attempt: { status: 'VERIFIED', payment: { orderId } } },
      _sum: { amountToman: true },
    });
    const receivedToman = amounts._sum.amountToman ?? 0;
    return {
      ...order,
      receivedToman,
      balanceToman: Math.max(0, order.grandTotalToman - receivedToman),
    };
  }

  private async prepareSocialOrderItems(
    tx: Prisma.TransactionClient,
    items: ReturnType<typeof normalizeSocialOrder>['items'],
  ) {
    const catalog = items.flatMap((item, index) =>
      item.source === OrderItemSource.CATALOG ? [{ ...item, field: `order.items.${index}` }] : [],
    );
    const catalogItems = catalog.length
      ? (await this.preparePricingItems(tx, catalog)).preparedItems
      : [];
    const silverFineness = await readCatalogSilverFineness(
      tx,
      catalogItems.map(({ productId }) => productId),
    );
    const supplierIds = [
      ...new Set(items.flatMap(({ supplierId }) => (supplierId ? [supplierId] : []))),
    ];
    const images = [
      ...new Set(
        items.flatMap((item) =>
          item.source === 'MANUAL' && item.imageMediaId ? [item.imageMediaId] : [],
        ),
      ),
    ];
    const suppliers = supplierIds.length
      ? await tx.supplier.findMany({
          where: { id: { in: supplierIds }, isActive: true, deletedAt: null },
          select: {
            id: true,
            name: true,
            preparationDays: true,
            products: {
              where: {
                isActive: true,
                priceMode: 'FIXED',
                productId: { in: catalogItems.map(({ productId }) => productId) },
              },
              select: { productId: true, supplierPriceToman: true },
            },
          },
        })
      : [];
    const supplierById = new Map(suppliers.map((supplier) => [supplier.id, supplier]));
    const validImages = new Set(
      images.length
        ? (
            await tx.media.findMany({
              where: { id: { in: images }, mimeType: { startsWith: 'image/' }, deletedAt: null },
              select: { id: true },
            })
          ).map(({ id }) => id)
        : [],
    );

    let catalogIndex = 0;
    return items.map((item, index) => {
      const field = `order.items.${index}`;
      const prepared = item.source === 'CATALOG' ? catalogItems[catalogIndex++] : null;
      const supplier = item.supplierId ? supplierById.get(item.supplierId) : undefined;
      if (item.supplierId && !supplier)
        throw socialOrderFieldErrors({
          [`${field}.supplierId`]: 'تأمین‌کنندهٔ انتخاب‌شده فعال نیست.',
        });
      if (item.source === 'MANUAL' && item.imageMediaId && !validImages.has(item.imageMediaId))
        throw socialOrderFieldErrors({ [`${field}.imageMediaId`]: 'تصویر این قلم معتبر نیست.' });
      const supplierIdSnapshot = supplier?.id ?? prepared?.supplierIdSnapshot;
      if (item.unitSupplierPriceToman !== undefined && !supplierIdSnapshot) {
        throw socialOrderFieldErrors({
          [`${field}.supplierId`]: 'برای ثبت بهای تأمین، تأمین‌کننده را مشخص کنید.',
        });
      }
      const supplierCost = supplier
        ? supplier.products.find(({ productId }) => productId === prepared?.productId)
            ?.supplierPriceToman
        : prepared?.unitSupplierPriceToman;
      const unitSalePriceToman =
        item.unitSalePriceToman ??
        (prepared ? prepared.unitSalePriceToman + prepared.unitPlatingPriceToman : 0);
      const lineTotalToman = unitSalePriceToman * item.quantity;
      const unitSupplierPriceToman = item.unitSupplierPriceToman ?? supplierCost ?? undefined;
      this.assertSafeTomanAmount(lineTotalToman);
      if (unitSupplierPriceToman !== undefined) {
        this.assertSafeTomanAmount(unitSupplierPriceToman * item.quantity);
      }
      const row = {
        source: item.source,
        silverFinenessPermilleSnapshot: prepared
          ? (silverFineness.get(prepared.productId) ?? null)
          : null,
        silverFinenessCaptured: true,
        quantity: item.quantity,
        unitSalePriceToman,
        lineTotalToman,
        platingType: item.platingType,
        supplierIdSnapshot,
        supplierNameSnapshot: supplier?.name ?? prepared?.supplierNameSnapshot,
        supplierPreparationDaysSnapshot:
          item.supplierPreparationDays ??
          prepared?.productPreparationDays ??
          (supplier
            ? (supplier.preparationDays ?? undefined)
            : prepared?.supplierPreparationDaysSnapshot),
        unitSupplierPriceToman,
      };
      if (item.source === 'MANUAL') {
        return {
          ...row,
          variantId: null,
          productNameSnapshot: item.name,
          skuSnapshot: '',
          sizeLabelSnapshot: item.sizeLabel,
          unitWeightGrams: item.unitWeightGrams,
          imageMediaId: item.imageMediaId,
        };
      }
      return {
        ...row,
        variantId: prepared!.variantId,
        productNameSnapshot: prepared!.productNameSnapshot,
        skuSnapshot: prepared!.skuSnapshot,
        variantNameSnapshot: prepared!.variantNameSnapshot,
        sizeLabelSnapshot: prepared!.sizeLabelSnapshot,
        unitWeightGrams: item.unitWeightGrams ?? prepared!.unitWeightGrams,
        platingWeightGrams: prepared!.platingWeightGrams,
        platingLeadTimeDays: prepared!.platingLeadTimeDays,
      };
    });
  }

  async estimatePromotions(items: CreateOrderItemDto[]) {
    this.assertUniqueItemSelections(items);
    return this.prisma.$transaction(
      async (tx) => {
        const { lines, offerLines, preparedItems, merchandiseTotalToman, platingTotalToman } =
          await this.preparePricingItems(tx, items);
        const [{ offerPlan, promotion }, catalog, legacy] = await Promise.all([
          this.pickCheckoutPromotion(tx, lines, offerLines, 0, null, undefined, true),
          this.promotions?.catalogOfferPrices?.(tx, [
            ...new Set(lines.map(({ productId }) => productId)),
          ]),
          this.promotions?.catalogPromotions?.(tx),
        ]);
        const totals = this.promotionTotals(
          merchandiseTotalToman,
          platingTotalToman,
          0,
          offerPlan?.offers.length
            ? {
                ...offerPlan,
                campaignName: offerPlan.offers.map(({ name }) => name).join('، '),
              }
            : promotion,
        );
        const discounts = offerPlan
          ? offerLineDiscounts(offerLines, offerPlan.offers)
          : allocateCheckoutDiscount(lines, promotion);
        const conditionalLegacy = (legacy ?? []).filter(
          (rule) => catalogCampaignConditions(rule.campaign, rule).length > 0,
        );
        const pricingLines = basketPricingLines(offerLines, preparedItems, discounts, offerPlan);
        const conditionalByVariant = new Map<
          string,
          NonNullable<BasketLinePricingDto['conditionalOffers']>
        >();
        return {
          ...totals,
          pricingLines: pricingLines.map((price, index) => {
            const line = offerLines[index];
            if (!conditionalByVariant.has(line.variantId)) {
              const legacyOffer = selectCatalogPromotion(
                conditionalLegacy,
                line,
                line.unitSalePriceToman,
              );
              const offers = [...(catalog?.conditionalVariants.get(line.variantId) ?? [])];
              if (legacyOffer) offers.push(legacyOffer);
              conditionalByVariant.set(
                line.variantId,
                offers.map(({ name, conditions, minimumToman }) => ({
                  name,
                  conditions,
                  minimumToman,
                })),
              );
            }
            const conditionalOffers = conditionalByVariant.get(line.variantId);
            return conditionalOffers?.length ? { ...price, conditionalOffers } : price;
          }),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async reviewCart(items: CreateOrderItemDto[]) {
    return this.prisma.$transaction(
      async (transaction) => ({ lines: await loadCartReviewItems(transaction, items) }),
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async estimateWallet(userId: string, items: CreateOrderItemDto[]) {
    this.assertUniqueItemSelections(items);
    return this.prisma.$transaction(async (tx) => {
      const { lines, offerLines, merchandiseTotalToman, platingTotalToman } =
        await this.preparePricingItems(tx, items);
      const { offerPlan, promotion } = await this.pickCheckoutPromotion(
        tx,
        lines,
        offerLines,
        0,
        null,
        userId,
        true,
      );
      const totals = this.promotionTotals(
        merchandiseTotalToman,
        platingTotalToman,
        0,
        offerPlan?.offers.length
          ? {
              ...offerPlan,
              campaignName: offerPlan.offers.map(({ name }) => name).join('، '),
            }
          : promotion,
      );
      const discounts = offerPlan ? offerLineDiscounts(offerLines, offerPlan.offers) : undefined;
      const preview = await this.walletCheckout?.quote(
        tx,
        userId,
        lines,
        totals.payableToman,
        promotion,
        discounts,
        undefined,
        offerPlan?.offers.length
          ? offerLines.map((line) =>
              checkoutWalletExclusion(
                checkoutBenefitSegments(line, offerPlan.offers),
                line.unitSalePriceToman,
              ),
            )
          : undefined,
      );
      return {
        walletAppliedToman: preview?.allocation?.amountToman ?? 0,
        walletUnavailableReason: preview ? preview.reason : ('POLICY_DISABLED' as const),
      };
    });
  }

  async estimatePurchaseReward(userId: string | null, item: CreateOrderItemDto) {
    if (!this.config?.get<boolean>('PURCHASE_REWARD_WORKER_ENABLED', false)) {
      return { estimatedRewardToman: 0 };
    }
    return this.prisma.$transaction(async (tx) => {
      const {
        lines: [line],
        offerLines: [offerLine],
      } = await this.preparePricingItems(tx, [{ ...item, quantity: 1 }]);
      const now = new Date();
      const { offerPlan, promotion } = await this.pickCheckoutPromotion(
        tx,
        [line],
        [offerLine],
        0,
        null,
        userId ?? undefined,
        true,
      );
      const offer = offerPlan?.offers.find(({ items }) =>
        items.some(({ lineId }) => lineId === offerLine.lineId),
      );
      if (offer?.allowPurchaseReward === false) return { estimatedRewardToman: 0 };
      const amount = await this.walletCheckout?.estimatePurchaseReward(
        tx,
        userId,
        line,
        offer
          ? {
              merchandiseDiscountToman: offer.merchandiseDiscountToman,
              merchandiseDiscountWeights: [line.unitSalePriceToman],
              rule: {
                coupon: false,
                kind: 'COMBINATION',
                eligibleProductIds: [],
                bundleProductIds: [],
              },
            }
          : promotion,
        now,
      );
      return { estimatedRewardToman: amount ?? 0 };
    });
  }

  async quotePrice(userId: string, dto: CreateOrderDto): Promise<CheckoutPriceQuoteDto> {
    return this.checkoutQuote(userId, dto);
  }

  async estimateCheckoutPurchaseReward(userId: string, dto: CreateOrderDto) {
    if (!this.config?.get<boolean>('PURCHASE_REWARD_WORKER_ENABLED', false)) {
      return { estimatedRewardToman: 0 };
    }
    const quote = await this.checkoutQuote(userId, dto, true);
    return { estimatedRewardToman: quote.estimatedRewardToman ?? 0 };
  }

  private async checkoutQuote(
    userId: string,
    dto: CreateOrderDto,
    includeReward = false,
  ): Promise<CheckoutPriceQuoteDto & { estimatedRewardToman?: number }> {
    if (dto.items.length > 100)
      throw new BadRequestException('A quote can contain up to 100 lines.');
    this.assertUniqueItemSelections(dto.items);
    return this.prisma.$transaction(
      async (tx) => {
        const address = await this.resolveShippingAddress(tx, userId, dto);
        if (dto.savedCartId) {
          const available = await loadRecoveryItems(tx, dto.items);
          if (available.some((item, index) => item?.quantity !== dto.items[index].quantity))
            throw new DomainException(
              ErrorCode.INVENTORY_NOT_AVAILABLE,
              'Inventory is not available.',
            );
        }
        const priced = await this.priceOrder(tx, userId, dto, address, true);
        if (priced.binding.coupon && !priced.promotion && priced.quoteVersion === 1) {
          throw new BadRequestException('The coupon is unavailable for this basket.');
        }
        const estimatedRewardToman =
          includeReward && this.walletCheckout && priced.referral?.allowPurchaseReward !== false
            ? await this.walletCheckout.estimateBasketPurchaseReward(tx, userId, new Date(), {
                lines: purchaseRewardLines(
                  priced.lines.flatMap((line, index) => {
                    const segments = priced.benefits[index];
                    const walletToman = priced.wallet?.lineAmounts[index] ?? 0;
                    return (
                      segments
                        ? recordCheckoutBenefitSegments(
                            segments,
                            line.unitSalePriceToman,
                            walletToman,
                          )
                        : [
                            {
                              quantity: line.quantity,
                              directDiscountToman: priced.discounts[index],
                              walletAppliedToman: walletToman,
                            },
                          ]
                    ).map((segment) => ({
                      ...line,
                      ...segment,
                      categoryIds: [...line.categoryIds],
                      returnedQuantity: 0,
                    }));
                  }),
                  0,
                ),
                couponApplied: priced.promotion?.rule.coupon ?? priced.couponStatus === 'APPLIED',
                shippingDiscountToman: priced.totals.shippingDiscountToman,
              })
            : 0;
        return {
          ...priced.totals,
          pricingLines: priced.pricingLines,
          ...(estimatedRewardToman > 0 ? { estimatedRewardToman } : {}),
          ...(priced.quoteVersion === 2
            ? {
                quoteVersion: priced.quoteVersion,
                ...(priced.offerPlan
                  ? {
                      offerPlan: {
                        ...priced.offerPlan,
                        offers: priced.offerPlan.offers.map(
                          ({
                            campaignId,
                            name,
                            merchandiseDiscountToman,
                            shippingDiscountToman,
                            items,
                          }) => ({
                            campaignId,
                            name,
                            merchandiseDiscountToman,
                            shippingDiscountToman,
                            items: items.map(
                              ({
                                lineId,
                                variantId,
                                quantity,
                                unitRegularToman,
                                discountToman,
                              }) => ({
                                lineId,
                                variantId,
                                quantity,
                                unitRegularToman,
                                discountToman,
                              }),
                            ),
                          }),
                        ),
                      },
                    }
                  : {}),
                couponStatus: priced.couponStatus,
              }
            : {}),
          ...(dto.useWalletCredit
            ? {
                walletUnavailableReason: priced.walletUnavailableReason,
                walletMaximumToman: priced.walletMaximumToman,
                walletRedemptionBaseToman: priced.walletRedemptionBaseToman,
              }
            : {}),
          ...createQuoteToken(
            this.quoteSecret(),
            priced.promotion?.campaignId ?? null,
            priced.binding,
            new Date(),
            priced.quoteVersion,
          ),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  private quoteSecret() {
    const secret = this.config?.get<string>('OTP_PEPPER');
    if (!secret) throw new Error('Checkout quote signing is unavailable.');
    return secret;
  }

  private quoteChanged() {
    return new DomainException(
      ErrorCode.ORDER_PRICE_QUOTE_CHANGED,
      'The checkout quote changed or expired.',
    );
  }

  private async preparePricingItems(
    transaction: Prisma.TransactionClient,
    items: (CreateOrderItemDto & { field?: string })[],
  ) {
    const variantIds = [...new Set(items.map(({ variantId }) => variantId))];
    const variants = await transaction.productVariant.findMany({
      where: {
        id: {
          in: variantIds,
        },
        isActive: true,
        deletedAt: null,
        product: {
          status: ProductStatus.ACTIVE,
          deletedAt: null,
        },
      },
      include: {
        size: true,
        product: {
          include: {
            _count: { select: { variants: { where: { isActive: true, deletedAt: null } } } },
            categories: {
              where: { category: { isActive: true, deletedAt: null } },
              select: { categoryId: true },
            },
            suppliers: {
              where: {
                isActive: true,
                supplier: {
                  isActive: true,
                  deletedAt: null,
                },
              },
              orderBy: [{ isPreferred: 'desc' }, { updatedAt: 'desc' }, { supplierId: 'asc' }],
              take: 1,
              include: {
                supplier: true,
              },
            },
          },
        },
        platingOptions: {
          where: {
            isActive: true,
            platingRate: {
              isActive: true,
            },
          },
          include: {
            platingRate: true,
          },
        },
      },
    });

    const variantById = new Map(variants.map((variant) => [variant.id, variant]));
    const preparedItems = items.map((item) => {
      const variant = variantById.get(item.variantId);

      if (!variant) {
        if (item.field)
          throw socialOrderFieldErrors({
            [`${item.field}.variantId`]: 'این محصول یا تنوع در کاتالوگ فعال نیست.',
          });
        throw new NotFoundException('One or more product variants were not found.');
      }

      return this.prepareOrderItem(item, variant);
    });

    const merchandiseTotalToman = preparedItems.reduce(
      (total, item) => total + item.unitSalePriceToman * item.quantity,
      0,
    );
    const platingTotalToman = preparedItems.reduce(
      (total, item) => total + item.unitPlatingPriceToman * item.quantity,
      0,
    );
    this.assertSafeTomanAmount(merchandiseTotalToman);
    this.assertSafeTomanAmount(platingTotalToman);
    const offerLines = preparedItems.map((item) => {
      const variant = variantById.get(item.variantId)!;
      const activeVariantCount = variant.product._count?.variants ?? 1;
      return {
        lineId: `${item.variantId}/${item.platingType ?? ''}`,
        productId: variant.productId,
        variantId: item.variantId,
        categoryIds: variant.product.categories?.map(({ categoryId }) => categoryId) ?? [],
        unitSalePriceToman: item.unitSalePriceToman,
        quantity: item.quantity,
        activeVariantCount,
        campaignBasePriceToman: effectiveCampaignPrice(variant.product, variant, activeVariantCount)
          .baseToman,
      };
    });
    const lines = offerLines.map(
      ({ productId, variantId, categoryIds, unitSalePriceToman, quantity }) => ({
        productId,
        variantId,
        categoryIds,
        unitSalePriceToman,
        quantity,
      }),
    );
    return { preparedItems, lines, offerLines, merchandiseTotalToman, platingTotalToman };
  }

  private async pickCheckoutPromotion(
    tx: Prisma.TransactionClient,
    lines: readonly PromotionLine[],
    offerLines: readonly BasketOfferLine[],
    baseShipping: number,
    coupon: string | null,
    userId: string | undefined,
    usePromotions: boolean,
  ) {
    const now = new Date();
    const combined = await this.promotions?.checkoutOfferPlan?.(
      tx,
      offerLines,
      baseShipping,
      now,
      coupon,
      userId,
    );
    let promotion = usePromotions
      ? await this.promotions?.apply(tx, lines, baseShipping, now, coupon, userId)
      : null;
    const legacyCouponEligible = Boolean(promotion?.rule.coupon);
    if (usePromotions && combined && coupon) {
      const automatic = await this.promotions?.apply(tx, lines, baseShipping, now, null, userId);
      if (
        automatic &&
        (!promotion ||
          checkoutBenefit(automatic) > checkoutBenefit(promotion) ||
          (checkoutBenefit(automatic) === checkoutBenefit(promotion) &&
            offerPrecedes(
              { campaignId: automatic.campaignId, priority: automatic.rule.priority },
              { campaignId: promotion.campaignId, priority: promotion.rule.priority },
            )))
      )
        promotion = automatic;
    }
    const leadingOffer = combined?.offers.reduce<BasketOfferAllocationDto | undefined>(
      (leading, next) => (!leading || offerPrecedes(next, leading) ? next : leading),
      undefined,
    );
    const offerPlan =
      combined &&
      (!promotion ||
        checkoutBenefit(combined) > checkoutBenefit(promotion) ||
        (checkoutBenefit(combined) === checkoutBenefit(promotion) &&
          leadingOffer &&
          offerPrecedes(leadingOffer, {
            campaignId: promotion.campaignId,
            priority: promotion.rule.priority,
          })))
        ? combined
        : null;
    return { combined, promotion: offerPlan ? null : promotion, offerPlan, legacyCouponEligible };
  }

  private async priceOrder(
    tx: Prisma.TransactionClient,
    userId: string,
    dto: CreateOrderDto,
    address: CreateOrderAddressDto,
    usePromotions: boolean,
    reserveReferral = false,
  ) {
    if (dto.walletRequestedToman != null && !dto.useWalletCredit) {
      throw new BadRequestException('فعال‌کردن مصرف اعتبار برای تعیین مبلغ الزامی است.');
    }
    const { preparedItems, lines, offerLines, merchandiseTotalToman, platingTotalToman } =
      await this.preparePricingItems(tx, dto.items);
    const shippingSelection = await this.resolveShippingSelection(
      dto.shippingCarrierId,
      merchandiseTotalToman + platingTotalToman,
      address,
      tx,
    );
    const baseShipping = shippingSelection.costToman;
    const coupon = usePromotions ? normalizeCoupon(dto.couponCode) : null;
    const { combined, promotion, offerPlan, legacyCouponEligible } =
      await this.pickCheckoutPromotion(
        tx,
        lines,
        offerLines,
        baseShipping,
        coupon,
        userId,
        usePromotions,
      );
    const quoteVersion: 1 | 2 = combined ? 2 : 1;
    const couponStatus: OfferCouponStatus = !coupon
      ? 'NONE'
      : promotion?.rule.coupon || offerPlan?.couponStatus === 'APPLIED'
        ? 'APPLIED'
        : legacyCouponEligible ||
            combined?.couponStatus === 'APPLIED' ||
            combined?.couponStatus === 'BETTER_OFFER'
          ? 'BETTER_OFFER'
          : 'UNAVAILABLE';
    const combinationPromotion = offerPlan?.offers.length
      ? {
          merchandiseDiscountToman: offerPlan.merchandiseDiscountToman,
          shippingDiscountToman: offerPlan.shippingDiscountToman,
          campaignName: offerPlan.offers.map(({ name }) => name).join('، '),
          rule: {
            coupon: couponStatus === 'APPLIED',
            kind: 'COMBINATION',
            bundleProductIds: [],
            eligibleProductIds: [],
          },
        }
      : null;
    const campaignPricing = combinationPromotion ?? promotion;
    const campaignTotals = this.promotionTotals(
      merchandiseTotalToman,
      platingTotalToman,
      baseShipping,
      campaignPricing,
    );
    const campaignDiscounts = offerPlan
      ? offerLineDiscounts(offerLines, offerPlan.offers)
      : allocateCheckoutDiscount(lines, promotion);
    const referral =
      dto.useReferralCredit && this.config?.get<boolean>('REFERRALS_ENABLED', false) === true
        ? await quoteReferralCheckout(tx, {
            userId,
            lines,
            discounts: campaignDiscounts,
            payableToman: campaignTotals.payableToman,
            campaignId: promotion?.campaignId ?? null,
            offerCampaignIds: offerPlan?.offers.map(({ campaignId }) => campaignId),
            couponApplied: campaignPricing?.rule.coupon ?? false,
            reserve: reserveReferral,
          })
        : null;
    const discounts = referral
      ? campaignDiscounts.map((amount, index) => amount + referral.lineAmounts[index])
      : campaignDiscounts;
    const benefits = offerLines.map((line, index) =>
      checkoutBenefitSegments(line, offerPlan?.offers ?? [], referral?.lineAmounts[index]),
    );
    const walletExclusions = benefits.map((segments, index) =>
      checkoutWalletExclusion(segments, lines[index].unitSalePriceToman),
    );
    const beforeWallet = referral
      ? {
          ...campaignTotals,
          referralDiscountToman: referral.amountToman,
          discountTotalToman: campaignTotals.discountTotalToman + referral.amountToman,
          payableToman: campaignTotals.payableToman - referral.amountToman,
        }
      : campaignTotals;
    const walletPreview = dto.useWalletCredit
      ? await this.walletCheckout?.quote(
          tx,
          userId,
          lines,
          beforeWallet.payableToman,
          campaignPricing,
          discounts,
          dto.walletRequestedToman,
          walletExclusions,
        )
      : null;
    const wallet = walletPreview?.allocation ?? null;
    const totals = wallet
      ? {
          ...beforeWallet,
          walletAppliedToman: wallet.amountToman,
          payableToman: beforeWallet.payableToman - wallet.amountToman,
        }
      : beforeWallet;
    const binding = {
      userId,
      address,
      coupon,
      shippingCarrierId: dto.shippingCarrierId ?? null,
      shippingSelection,
      totals,
      promotion,
      ...(quoteVersion === 2 ? { offerPlan, couponStatus } : {}),
      ...(dto.useWalletCredit ? { wallet: wallet ?? null } : {}),
      ...(dto.useReferralCredit ? { referral } : {}),
      items: preparedItems.map(
        ({ variantId, quantity, platingType, unitSalePriceToman, unitPlatingPriceToman }) => ({
          variantId,
          quantity,
          platingType,
          unitSalePriceToman,
          unitPlatingPriceToman,
        }),
      ),
    };
    return {
      preparedItems,
      lines,
      pricingLines: basketPricingLines(offerLines, preparedItems, campaignDiscounts, offerPlan),
      shippingSelection,
      promotion,
      offerPlan,
      quoteVersion,
      couponStatus,
      totals,
      wallet,
      binding,
      referral,
      discounts,
      benefits,
      walletUnavailableReason: walletPreview ? walletPreview.reason : ('POLICY_DISABLED' as const),
      walletMaximumToman: walletPreview?.maximumToman ?? 0,
      walletRedemptionBaseToman: walletPreview?.redemptionBaseToman ?? 0,
    };
  }

  private promotionTotals(
    merchandiseTotalToman: number,
    platingTotalToman: number,
    baseShippingToman: number,
    promotion?: {
      merchandiseDiscountToman: number;
      shippingDiscountToman: number;
      campaignName: string;
    } | null,
  ) {
    const discountTotalToman = promotion?.merchandiseDiscountToman ?? 0;
    const shippingDiscountToman = promotion?.shippingDiscountToman ?? 0;
    const shippingTotalToman = baseShippingToman - shippingDiscountToman;
    const walletAppliedToman = 0;
    const payableToman =
      merchandiseTotalToman +
      platingTotalToman -
      discountTotalToman +
      shippingTotalToman -
      walletAppliedToman;
    this.assertSafeTomanAmount(baseShippingToman);
    this.assertSafeTomanAmount(payableToman);
    return {
      merchandiseTotalToman,
      platingTotalToman,
      discountTotalToman,
      shippingTotalToman,
      shippingDiscountToman,
      walletAppliedToman,
      payableToman,
      campaignName: promotion?.campaignName ?? null,
    };
  }

  private async resolveInitialShippingCostToman(
    cartSubtotalToman: number,
    transaction: Prisma.TransactionClient,
  ): Promise<number> {
    const shippingProvider =
      this.config?.get<string>('SHIPPING_PROVIDER', 'disabled') ?? 'disabled';

    if (shippingProvider !== 'disabled') return 0;

    if (this.shippingPricing) {
      return this.shippingPricing.calculateCostToman(cartSubtotalToman, transaction);
    }

    return this.config?.get<number>('MANUAL_SHIPPING_COST_TOMAN', 0) ?? 0;
  }

  private async resolveShippingSelection(
    carrierId: string | undefined,
    cartSubtotalToman: number,
    destination: Readonly<{ province: string; city: string }>,
    transaction: Prisma.TransactionClient,
  ) {
    if (this.shippingCarriers) {
      if (!carrierId) throw new BadRequestException('Select a shipping carrier.');
      return this.shippingCarriers.quoteForCheckout(
        carrierId,
        cartSubtotalToman,
        destination,
        transaction,
      );
    }
    return {
      costToman: await this.resolveInitialShippingCostToman(cartSubtotalToman, transaction),
      snapshot: {},
    };
  }

  async listMyOrders(userId: string, query: ListOrdersQueryDto) {
    const orders = await this.prisma.order.findMany({
      where: {
        ...customerOrderOwnership(userId),
        status: query.status,
      },
      take: query.limit ?? 50,
      orderBy: {
        createdAt: 'desc',
      },
      select: CUSTOMER_ORDER_LIST_SELECT,
    });

    const carrier = await this.shippingPricing?.getPublicCarrierPresentation();
    return orders.map((order) => this.toCustomerOrder(order, carrier ?? null));
  }

  async countMyOrders(userId: string) {
    const owned = customerOrderOwnership(userId);
    const active: Prisma.OrderWhereInput = {
      ...owned,
      status: { in: ['PENDING_PAYMENT', 'PAID', 'PROCESSING', 'SHIPPED'] },
    };
    const [count, activeCount, latest] = await this.prisma.$transaction(
      [
        this.prisma.order.count({ where: owned }),
        this.prisma.order.count({ where: active }),
        this.prisma.order.findFirst({
          where: active,
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
          select: { id: true, status: true, payment: { select: { status: true } } },
        }),
      ],
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
    return {
      count,
      activeCount,
      latestActive: latest
        ? { id: latest.id, status: latest.status, paymentStatus: latest.payment?.status ?? null }
        : null,
    };
  }

  async getMyOrder(userId: string, orderId: string) {
    const order = await this.prisma.order.findFirst({
      where: {
        id: orderId,
        ...customerOrderOwnership(userId),
      },
      select: CUSTOMER_ORDER_DETAIL_SELECT,
    });

    if (!order) {
      throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
    }

    const carrier = await this.shippingPricing?.getPublicCarrierPresentation();
    return this.toCustomerOrder(order, carrier ?? null);
  }

  async exportInvoice(orderId: string, ownerUserId: string | null) {
    const invoice = await this.prisma.$transaction(
      async (tx) => {
        const order = await tx.order.findFirst({
          where: {
            id: orderId,
            ...(ownerUserId === null
              ? {}
              : {
                  userId: ownerUserId,
                  user: { phoneVerifiedAt: { not: null }, isActive: true, deletedAt: null },
                }),
          },
          select: ORDER_INVOICE_SELECT,
        });
        if (!order) throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');

        const productIds = order.items.flatMap((item) => legacyInvoiceProductId(item) ?? []);
        const legacyFineness = await readCatalogSilverFineness(tx, productIds);
        return toOrderInvoice(order, legacyFineness);
      },
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      data: await renderOrderInvoice(invoice),
      orderNumber: invoice.orderNumber,
    };
  }

  private toCustomerOrder(
    order: CustomerOrderListRecord | CustomerOrderDetailRecord,
    carrier: ShippingCarrierPresentation | null,
  ) {
    const {
      shipment,
      payment,
      items: selectedItems,
      returnAuthorizedAt,
      referralDiscountToman,
      shippingCarrierNameSnapshot,
      shippingCarrierTrackingUrlSnapshot,
      shippingPricingModeSnapshot,
      shippingDeliveryTypeSnapshot,
      shippingCarrierLogoSnapshot,
      purchaseRewardJob,
      walletRewardLots,
      ...summary
    } = order as CustomerOrderListRecord & Partial<CustomerOrderDetailRecord>;
    const purchaseReward = this.customerPurchaseReward(
      order,
      purchaseRewardJob,
      walletRewardLots?.[0],
    );
    const items = Array.isArray(selectedItems) ? selectedItems : [];
    const latestAttempt = payment?.attempts[0];
    const confirmedRefunds =
      'statusHistory' in order
        ? (order.payment?.refunds?.flatMap(({ id, amountToman, confirmedAt }) =>
            confirmedAt ? [{ id, amountToman, confirmedAt }] : [],
          ) ?? [])
        : [];
    const statusHistory = 'statusHistory' in order ? order.statusHistory : undefined;
    const cancellationReason = customerFacingCancellationReason(
      [...(statusHistory ?? [])].reverse().find((entry) => entry.toStatus === OrderStatus.CANCELLED)
        ?.reason,
    );

    return {
      ...summary,
      ...(purchaseReward ? { purchaseReward } : {}),
      ...(referralDiscountToman ? { referralDiscountToman } : {}),
      returnAuthorized: returnAuthorizedAt !== null,
      trackingCode: shipment?.trackingCode ?? null,
      shippingMethodName: shipment
        ? publicShippingMethodName(shipment, carrier)
        : (shippingCarrierNameSnapshot ?? null),
      shippingTrackingUrl: shipment
        ? shipment.carrierPresentationSnapshottedAt
          ? shipment.carrierTrackingUrlSnapshot
          : (carrier?.trackingUrl ?? null)
        : (shippingCarrierTrackingUrlSnapshot ?? null),
      shippingCarrierLogoUrl: shipment
        ? shipment.carrierPresentationSnapshottedAt
          ? shipment.carrierLogoSnapshot
            ? (this.publicMediaUrl?.resolve(shipment.carrierLogoSnapshot.storageKey) ?? null)
            : null
          : (carrier?.logoUrl ?? null)
        : shippingCarrierLogoSnapshot
          ? (this.publicMediaUrl?.resolve(shippingCarrierLogoSnapshot.storageKey) ?? null)
          : null,
      shippingPayOnDelivery: shippingPricingModeSnapshot === 'COLLECT',
      shippingDeliveryType: shipment?.deliveryTypeSnapshot ?? shippingDeliveryTypeSnapshot,
      payment: payment
        ? {
            status: payment.status,
            ...(payment.status === PaymentStatus.PENDING && latestAttempt?.status === 'FAILED'
              ? { latestAttemptFailed: true }
              : {}),
            method: latestAttempt
              ? latestAttempt.provider === 'card_to_card'
                ? 'CARD_TO_CARD'
                : 'PAYMENT_GATEWAY'
              : null,
            receiptAvailable:
              latestAttempt?.provider === 'card_to_card' &&
              latestAttempt.receiptUploadedAt !== null,
            receiptOriginalName: latestAttempt?.receiptOriginalName ?? null,
            receiptUploadedAt: latestAttempt?.receiptUploadedAt ?? null,
            rejectionReason:
              payment.status === PaymentStatus.PENDING &&
              latestAttempt &&
              'failureCode' in latestAttempt &&
              latestAttempt.failureCode === 'CARD_TO_CARD_RECEIPT_REJECTED'
                ? (latestAttempt.failureMessage ?? null)
                : null,
          }
        : null,
      items: items.map(({ variant, imageMedia, returnAllocatedQuantity, ...item }) => ({
        ...item,
        returnableQuantity: Math.max(0, item.quantity - returnAllocatedQuantity),
        ...this.orderItemProductPresentation(variant?.product, imageMedia),
      })),
      ...(statusHistory
        ? {
            cancellationReason,
            confirmedRefunds,
            statusHistory: statusHistory.map(({ reason: _reason, ...entry }) => entry),
          }
        : {}),
    };
  }

  private orderItemProductPresentation(
    product: OrderItemProductPresentation | undefined,
    image?: CustomerOrderListRecord['items'][number]['imageMedia'],
  ) {
    const catalogMedia = product?.media[0];
    const primaryMedia = image ?? catalogMedia?.media;
    return {
      productSlug:
        product?.status === ProductStatus.ACTIVE && product.deletedAt === null ? product.slug : '',
      primaryMedia: primaryMedia
        ? {
            url: this.publicMediaUrl?.resolve(primaryMedia.storageKey) ?? null,
            mimeType: primaryMedia.mimeType,
            altText: catalogMedia?.altText ?? primaryMedia.altText,
            width: primaryMedia.width,
            height: primaryMedia.height,
          }
        : null,
    };
  }

  private customerPurchaseReward(
    order: CustomerOrderListRecord,
    job?: CustomerOrderDetailRecord['purchaseRewardJob'],
    lot?: CustomerOrderDetailRecord['walletRewardLots'][number],
  ): CustomerPurchaseRewardDto | undefined {
    const calculation = job?.calculation as { activationDelayDays?: number } | null;
    const activationDelayDays = calculation?.activationDelayDays ?? null;
    const paid =
      order.paidAt &&
      ['PAID', 'PROCESSING', 'SHIPPED', 'DELIVERED'].includes(order.status) &&
      ['PAID', 'PARTIALLY_REFUNDED'].includes(order.payment?.status ?? '');
    if (lot) {
      const amountToman = Math.max(0, lot.grantedToman - lot.revokedToman);
      const status = !paid || !amountToman ? 'REVOKED' : lot.activatedAt ? 'ISSUED' : 'PENDING';
      return { status, amountToman: status === 'REVOKED' ? 0 : amountToman, activationDelayDays };
    }
    if (paid && job && ['PENDING', 'PROCESSING', 'WAITING', 'DEAD_LETTER'].includes(job.status)) {
      return { status: 'PROCESSING', amountToman: null, activationDelayDays };
    }
  }

  listOrders(
    query: AdminListOrdersQueryDto,
    access: AdminOrderReadAccess = { finance: false, receiptReview: false, recordReceipt: false },
  ) {
    return this.readAdminOrders(
      this.prisma,
      this.adminOrderScope(query),
      access,
      query.limit ?? 50,
    );
  }

  async orderOverview(query: AdminOrderOverviewQueryDto, access: AdminOrderReadAccess) {
    if (query.from && query.to && query.from > query.to) {
      throw new BadRequestException('پایان بازه باید پس از شروع بازه باشد.');
    }
    return this.prisma.$transaction(
      async (tx) => {
        const where = this.adminOrderScope(query);
        const filters: Prisma.OrderWhereInput[] = [];
        if (query.from || query.to) {
          const [limits] = await tx.$queryRaw<{ start: number | null; end: number | null }[]>`
          SELECT (extract(epoch FROM (${query.from ?? null}::date::timestamp AT TIME ZONE 'Asia/Tehran')) * 1000)::float8 AS start,
                 (extract(epoch FROM ((${query.to ?? null}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')) * 1000)::float8 AS end
        `;
          filters.push({
            OR: [
              {
                socialOrderDate: {
                  gte: query.from ? new Date(`${query.from}T00:00:00Z`) : undefined,
                  lte: query.to ? new Date(`${query.to}T00:00:00Z`) : undefined,
                },
              },
              {
                socialOrderDate: null,
                createdAt: {
                  gte: limits.start === null ? undefined : new Date(limits.start),
                  lt: limits.end === null ? undefined : new Date(limits.end),
                },
              },
            ],
          });
        }
        if (query.priority) filters.push({ shippingPriority: query.priority });
        if (query.focus === 'attention') filters.push(orderAttention);
        if (query.payment === 'NONE') filters.push({ payment: { is: null } });
        else if (query.payment === 'RECEIPT_REVIEW') filters.push(orderReceiptReview);
        else if (query.payment) filters.push({ payment: { is: { status: query.payment } } });

        const search = toAsciiDigits(query.q?.trim() ?? '').replace(/^[#＃]/, '');
        for (const part of search.split(/\s+/).filter(Boolean)) {
          const literal = part.replace(/[\\%_]/g, '\\$&');
          const contains = { contains: literal, mode: 'insensitive' as const };
          const phone = /^0\d{5,}$/.test(literal) ? literal.slice(1) : literal;
          filters.push({
            OR: [
              { orderNumber: contains },
              { socialCustomerName: contains },
              {
                user: {
                  is: {
                    OR: [
                      { firstName: contains },
                      { lastName: contains },
                      { phone: { contains: phone } },
                    ],
                  },
                },
              },
              {
                shippingAddress: {
                  is: {
                    OR: [
                      { recipientName: contains },
                      { phone: { contains: phone } },
                      { postalCode: contains },
                    ],
                  },
                },
              },
              {
                items: {
                  some: {
                    removedAt: null,
                    OR: [{ productNameSnapshot: contains }, { skuSnapshot: contains }],
                  },
                },
              },
              { shipment: { is: { trackingCode: contains } } },
            ],
          });
        }
        const scope = { AND: [where, ...filters] };
        const total = await tx.order.count({ where: scope });
        const awaitingReview = await tx.order.count({
          where: { AND: [scope, orderReceiptReview] },
        });
        const processing = await tx.order.count({
          where: { AND: [scope, { status: { in: ['PAID', 'PROCESSING'] } }] },
        });
        const shipped = await tx.order.count({ where: { AND: [scope, { status: 'SHIPPED' }] } });
        const limit = query.limit ?? 20;
        const page = Math.min(query.page ?? 1, Math.max(1, Math.ceil(total / limit)));
        const orders = await this.readAdminOrders(tx, scope, access, limit, (page - 1) * limit);
        return { orders, stats: { total, awaitingReview, processing, shipped }, page, limit };
      },
      { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead },
    );
  }

  private adminOrderScope(query: AdminListOrdersQueryDto): Prisma.OrderWhereInput {
    return {
      ...(query.orderId ? { id: query.orderId } : {}),
      ...(query.status ? { status: query.status } : {}),
      ...(query.channel
        ? {
            channel: query.channel === 'SOCIAL' ? { in: [...socialOrderChannels] } : query.channel,
          }
        : {}),
    };
  }

  private async readAdminOrders(
    tx: Prisma.TransactionClient,
    where: Prisma.OrderWhereInput,
    access: AdminOrderReadAccess,
    limit: number,
    skip = 0,
  ) {
    const orders: AdminOrderListRecord[] = await tx.order.findMany({
      where,
      take: limit,
      skip,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      include: ADMIN_ORDER_LIST_INCLUDE,
    });

    const socialPendingPayments = orders.flatMap((order) =>
      isSocialOrderChannel(order.channel) && order.status === 'PENDING_PAYMENT' && order.payment
        ? [order.payment.id]
        : [],
    );
    const verifiedTotals = socialPendingPayments.length
      ? await tx.paymentAttempt.groupBy({
          by: ['paymentId'],
          where: {
            paymentId: { in: socialPendingPayments },
            status: 'VERIFIED',
            receiptProof: { isNot: null },
          },
          _sum: { amountToman: true },
        })
      : [];
    const amounts = new Map(
      verifiedTotals.map((row) => [row.paymentId, row._sum.amountToman ?? 0]),
    );

    return orders.map(
      ({ socialRequestId: _requestId, socialRequestHash: _hash, payment, shipment, ...order }) => {
        const receivedToman =
          payment &&
          (access.finance || access.recordReceipt) &&
          (isSocialOrderChannel(order.channel) || order.manualBalanceRequired)
            ? (payment.verifiedReceivedToman ??
              (payment.paidAt ? payment.amountToman : (amounts.get(payment.id) ?? 0)))
            : undefined;
        return {
          ...order,
          payment: payment
            ? {
                id: payment.id,
                status: payment.status,
                paidAt: payment.paidAt,
                createdAt: payment.createdAt,
                updatedAt: payment.updatedAt,
                amountToman: access.finance ? payment.amountToman : null,
                refundedAmountToman: access.finance ? payment.refundedAmountToman : null,
                verifiedReceivedToman: access.finance ? payment.verifiedReceivedToman : null,
                receivedToman,
                balanceToman:
                  receivedToman === undefined
                    ? undefined
                    : order.status === OrderStatus.CANCELLED
                      ? 0
                      : Math.max(
                          0,
                          order.grandTotalToman -
                            receivedToman +
                            (order.manualBalanceRequired ? payment.refundAllocatedToman : 0),
                        ),
                receiptUnderReview: payment.attempts.some(
                  ({ status }) => status === 'AWAITING_REVIEW',
                ),
                attempts: access.finance
                  ? payment.attempts
                  : access.receiptReview
                    ? payment.attempts.filter(
                        ({ status, provider }) =>
                          status === 'AWAITING_REVIEW' && provider === 'card_to_card',
                      )
                    : [],
              }
            : null,
          shipment: shipment
            ? { ...shipment, shippingCostToman: access.finance ? shipment.shippingCostToman : null }
            : null,
          items: order.items.map(
            ({
              variant,
              imageMedia,
              stockSupplierSnapshot: _stockSupplierSnapshot,
              dedicatedStockRevision: _dedicatedStockRevision,
              silverFinenessCaptured: _silverFinenessCaptured,
              silverFinenessPermilleSnapshot: _silverFinenessPermilleSnapshot,
              ...item
            }) => ({
              ...item,
              unitSupplierPriceToman: access.finance ? item.unitSupplierPriceToman : null,
              ...this.orderItemProductPresentation(variant?.product, imageMedia),
            }),
          ),
        };
      },
    );
  }

  async updateStatus(orderId: string, dto: UpdateOrderStatusDto, actorUserId: string) {
    return this.prisma.$transaction(async (transaction) => {
      const order = await transaction.order.findUnique({
        where: {
          id: orderId,
        },
        include: {
          payment: {
            select: {
              status: true,
            },
          },
          shipment: true,
        },
      });

      if (!order) {
        throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
      }

      if (order.status === dto.status) {
        return attachHumanAuditEvent(order, {
          title: `وضعیت سفارش شماره ${order.orderNumber} بدون تغییر باقی ماند.`,
          operationType: 'STATUS_CHANGE',
          entityName: order.orderNumber,
          changes: [],
        });
      }

      const allowedNextStatus: Partial<Record<OrderStatus, OrderStatus>> = {
        [OrderStatus.PAID]: OrderStatus.PROCESSING,
        [OrderStatus.PROCESSING]: OrderStatus.SHIPPED,
        [OrderStatus.SHIPPED]: OrderStatus.DELIVERED,
      };

      if (allowedNextStatus[order.status] !== dto.status) {
        throw new DomainException(
          ErrorCode.ORDER_INVALID_STATUS_TRANSITION,
          'This order status transition is not allowed.',
        );
      }

      if (
        order.status === OrderStatus.PAID &&
        dto.status === OrderStatus.PROCESSING &&
        order.payment?.status !== PaymentStatus.PAID
      ) {
        throw new DomainException(
          ErrorCode.ORDER_PAYMENT_NOT_SETTLED,
          'Order payment is not settled.',
        );
      }

      if (dto.status === OrderStatus.SHIPPED) {
        if (
          !order.shipment ||
          !new Set<ShipmentStatus>([
            ShipmentStatus.HANDED_OVER,
            ShipmentStatus.IN_TRANSIT,
            ShipmentStatus.DELIVERED,
          ]).has(order.shipment.status)
        ) {
          throw new DomainException(
            ErrorCode.ORDER_SHIPMENT_NOT_READY,
            'Order shipment is not ready.',
          );
        }
      }

      if (
        dto.status === OrderStatus.DELIVERED &&
        order.shipment?.status !== ShipmentStatus.DELIVERED
      ) {
        throw new DomainException(
          ErrorCode.ORDER_SHIPMENT_NOT_READY,
          'Order shipment is not ready.',
        );
      }

      const delivery = dto.status === OrderStatus.DELIVERED ? order.shipment : null;
      let deliveredAt = order.deliveredAt;
      if (delivery) {
        deliveredAt =
          delivery.deliveredAt && order.paidAt && delivery.deliveredAt >= order.paidAt
            ? delivery.deliveredAt
            : new Date();
      }
      const claimed = await transaction.order.updateMany({
        where: {
          id: orderId,
          status: order.status,
          ...(dto.status === OrderStatus.PROCESSING
            ? {
                payment: {
                  is: {
                    status: PaymentStatus.PAID,
                  },
                },
              }
            : {}),
        },
        data: {
          status: dto.status,
          deliveredAt,
        },
      });

      if (claimed.count !== 1) {
        throw new DomainException(
          ErrorCode.ORDER_STATE_CHANGED,
          'Order state changed. Please retry.',
        );
      }

      const updated = await transaction.order.findUniqueOrThrow({
        where: {
          id: orderId,
        },
      });

      await transaction.orderStatusHistory.create({
        data: {
          orderId,
          actorUserId,
          fromStatus: order.status,
          toStatus: dto.status,
          reason: dto.reason,
        },
      });

      if (delivery) {
        await this.saleRecognition?.recognizeDelivery(transaction, orderId, delivery, actorUserId);
      }

      const notificationType: Partial<Record<OrderStatus, NotificationOutboxEventType>> = {
        [OrderStatus.PROCESSING]: NotificationOutboxEventType.ORDER_PROCESSING,
        [OrderStatus.SHIPPED]: NotificationOutboxEventType.ORDER_SHIPPED,
        [OrderStatus.DELIVERED]: NotificationOutboxEventType.ORDER_DELIVERED,
      };
      const selectedNotificationType = notificationType[dto.status];
      if (dto.sendCustomerSms !== false && selectedNotificationType) {
        await this.outbox?.enqueueOrderEvent(transaction, {
          type: selectedNotificationType,
          orderId,
          deduplicationKey: `order:${orderId}:${dto.status.toLowerCase()}`,
          payload: {},
        });
      }

      const statusNames: Partial<Record<OrderStatus, string>> = {
        [OrderStatus.PROCESSING]: 'آماده‌سازی',
        [OrderStatus.SHIPPED]: 'ارسال‌شده',
        [OrderStatus.DELIVERED]: 'تحویل‌شده',
      };
      return attachHumanAuditEvent(updated, {
        title: `سفارش شماره ${updated.orderNumber} به مرحله ${statusNames[updated.status] ?? updated.status} منتقل شد.`,
        operationType: 'STATUS_CHANGE',
        entityName: updated.orderNumber,
        changes: [
          {
            field: 'status',
            label: 'وضعیت سفارش',
            before: order.status,
            after: updated.status,
          },
        ],
      });
    });
  }

  async cancelOrder(orderId: string, dto: CancelOrderDto, actorUserId: string) {
    return this.cancelOrderReservation(orderId, dto, actorUserId);
  }

  async cancelMyOrder(userId: string, orderId: string, dto: CancelOrderDto) {
    await this.cancelOrderReservation(orderId, dto, userId, userId);
    return this.getMyOrder(userId, orderId);
  }

  private async cancelOrderReservation(
    orderId: string,
    dto: CancelOrderDto,
    actorUserId: string,
    ownerUserId?: string,
  ) {
    const cancellationReason = ownerUserId ? 'لغو سفارش توسط مشتری' : dto.reason?.trim();
    if (!cancellationReason || cancellationReason.length < 3 || cancellationReason.includes('\0')) {
      throw new BadRequestException('دلیل لغو سفارش باید دست‌کم سه نویسه باشد.');
    }

    return this.prisma.$transaction(async (transaction) => {
      await lockOrderRowForUpdate(transaction, orderId);
      const order = await transaction.order.findUnique({
        where: {
          id: orderId,
          ...(ownerUserId ? { AND: [customerOrderOwnership(ownerUserId)] } : {}),
        },
        include: {
          items: { where: { removedAt: null } },
          shipment: {
            select: {
              status: true,
              providerCreationState: true,
              shippedAt: true,
              deliveredAt: true,
            },
          },
          platingFulfillment: { select: { status: true } },
          returns: { take: 1, select: { id: true } },
          payment: {
            select: {
              status: true,
              attempts: {
                where: {
                  OR: [verifiedCashAttempts, { status: 'AWAITING_REVIEW' }],
                },
                select: { id: true, status: true },
              },
            },
          },
        },
      });

      if (!order) {
        throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
      }

      if (ownerUserId && order.userId !== ownerUserId) {
        throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
      }

      if (!ownerUserId && order.status === OrderStatus.CANCELLED) return order;
      const paidBeforeShipment =
        !ownerUserId &&
        (order.status === OrderStatus.PAID || order.status === OrderStatus.PROCESSING);
      if (order.status !== OrderStatus.PENDING_PAYMENT && !paidBeforeShipment) {
        throw new DomainException(
          ErrorCode.ORDER_CANNOT_CANCEL,
          'Order cannot be cancelled in current state.',
        );
      }
      if (
        !ownerUserId &&
        (order.returns?.length ||
          (order.shipment && !canCancelShipmentBeforeHandoff(order.shipment)))
      ) {
        throw new ConflictException(
          'پس از تحویل مرسوله، یا تا تعیین وضعیت ثبت آن، سفارش قابل لغو نیست.',
        );
      }

      if (
        ownerUserId &&
        (order.manualBalanceRequired ||
          (isSocialOrderChannel(order.channel) && order.payment?.attempts?.length))
      ) {
        throw new ConflictException('سفارش دارای وجه تأییدشده باید در مسیر مالی تعیین تکلیف شود.');
      }

      if (
        order.payment?.status === PaymentStatus.AWAITING_REVIEW ||
        order.payment?.attempts?.some((attempt) => attempt.status === 'AWAITING_REVIEW')
      ) {
        throw new DomainException(
          ErrorCode.ORDER_CANNOT_CANCEL,
          'برای لغو سفارش، ابتدا رسید در حال بررسی را تأیید یا رد کنید.',
        );
      }

      if (!ownerUserId && order.payment?.status === PaymentStatus.RECONCILIATION_REQUIRED) {
        throw new ConflictException(
          'برای لغو سفارش، ابتدا نتیجهٔ پرداخت را در بخش مغایرت‌ها تعیین تکلیف کنید.',
        );
      }

      if (
        !paidBeforeShipment &&
        (order.walletAppliedToman || order.referralCheckoutAttributionId) &&
        this.walletCheckout
      ) {
        if (await this.walletCheckout.hasOpenPayment(transaction, order.id)) {
          throw new DomainException(
            ErrorCode.ORDER_CANNOT_CANCEL,
            'نتیجهٔ پرداخت در حال بررسی است. پس از مشخص شدن نتیجه می‌توانید سفارش را لغو کنید.',
          );
        }
      }
      if (
        !paidBeforeShipment &&
        order.campaignQuotaRestricted &&
        (await hasV2OfferCommitment(transaction, order.id))
      ) {
        if (await hasOpenCampaignFundingAttempt(transaction, order.id)) {
          throw new DomainException(
            ErrorCode.ORDER_CANNOT_CANCEL,
            'نتیجهٔ پرداخت در حال بررسی است. پس از مشخص شدن نتیجه می‌توانید سفارش را لغو کنید.',
          );
        }
      }

      if (!ownerUserId && order.shipment && order.shipment.status !== ShipmentStatus.CANCELLED) {
        if (!this.shipping) throw new ConflictException('گردش مرسوله در دسترس نیست.');
        await this.shipping.updateStatus(
          orderId,
          {
            status: ShipmentStatus.CANCELLED,
            reason: cancellationReason,
            sendCustomerSms: false,
          },
          actorUserId,
          transaction,
        );
      }
      if (
        !ownerUserId &&
        (order.platingFulfillment?.status === 'PENDING' ||
          order.platingFulfillment?.status === 'IN_PROGRESS')
      ) {
        if (!this.platingFulfillment) throw new ConflictException('گردش آبکاری در دسترس نیست.');
        await this.platingFulfillment.cancel(
          orderId,
          actorUserId,
          { reason: cancellationReason },
          transaction,
        );
      }

      const cancelledAt = new Date();
      const claimed = await transaction.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
          ...(ownerUserId ? { userId: ownerUserId } : {}),
          OR: [
            { payment: { is: null } },
            {
              payment: {
                is: {
                  status: { not: PaymentStatus.AWAITING_REVIEW },
                  ...(ownerUserId && isSocialOrderChannel(order.channel)
                    ? { attempts: { none: { status: 'VERIFIED', receiptProof: { isNot: null } } } }
                    : {}),
                },
              },
            },
          ],
        },
        data: {
          status: OrderStatus.CANCELLED,
          ...(order.manualBalanceRequired ? { manualBalanceRequired: false } : {}),
          cancelledAt,
        },
      });

      if (claimed.count !== 1) {
        throw new DomainException(
          ErrorCode.ORDER_STATE_CHANGED,
          'Order state changed. Please retry.',
        );
      }

      if (order.campaignQuotaRestricted) await releaseCampaignQuota(transaction, order.id);
      await this.walletCheckout?.release(transaction, order);
      if (order.items.some(({ stockSource }) => stockSource === 'DEDICATED')) {
        await settleDedicatedOrder(
          transaction,
          { id: order.id, type: 'DEDICATED_ORDER', actorId: actorUserId },
          'CANCEL',
        );
      }
      if (paidBeforeShipment) {
        await restoreCommittedOrderStock(
          transaction,
          order.id,
          actorUserId,
          cancellationReason,
          supplierStockItems(order.items).some((item) => item.variantId !== null),
        );
      }
      if (paidBeforeShipment || order.manualBalanceRequired) {
        const correction = { actorUserId, reason: cancellationReason.slice(0, 250) };
        const cancellationKey = `checkout:cancel:${order.id}:${cancelledAt.toISOString()}`;
        if (order.walletAppliedToman) {
          await this.walletCheckout?.restore(
            transaction,
            order,
            order.walletAppliedToman,
            `${cancellationKey}:restore`,
            correction,
          );
        }
        await this.walletCheckout?.adjustPurchaseReward(
          transaction,
          order,
          `${cancellationKey}:reward`,
          true,
          correction,
        );
      }
      if (!paidBeforeShipment) {
        const quantitiesByVariant = await resolveVariantInventoryRequirements(
          transaction,
          supplierStockItems(order.items),
        );

        for (const [variantId, quantity] of quantitiesByVariant) {
          const inventory = await transaction.inventory.findUnique({
            where: {
              warehouseId_variantId: {
                warehouseId: order.warehouseId,
                variantId,
              },
            },
          });

          if (!inventory || inventory.reserved < quantity) {
            throw new DomainException(
              ErrorCode.INVENTORY_STATE_CHANGED,
              'Inventory state changed.',
            );
          }

          const nextReserved = inventory.reserved - quantity;
          const updated = await transaction.inventory.updateMany({
            where: {
              id: inventory.id,
              onHand: inventory.onHand,
              reserved: inventory.reserved,
            },
            data: {
              reserved: nextReserved,
            },
          });

          if (updated.count !== 1) {
            throw new DomainException(
              ErrorCode.INVENTORY_STATE_CHANGED,
              'Inventory state changed.',
            );
          }

          await transaction.inventoryMovement.create({
            data: {
              inventoryId: inventory.id,
              actorUserId,
              type: 'RELEASE',
              onHandDelta: 0,
              reservedDelta: -quantity,
              onHandAfter: inventory.onHand,
              reservedAfter: nextReserved,
              reason: cancellationReason,
              referenceType: 'ORDER',
              referenceId: order.id,
            },
          });
        }
      }

      if (
        !ownerUserId &&
        (paidBeforeShipment || order.manualBalanceRequired || order.payment?.attempts?.length)
      ) {
        await enqueueOrderRefund(transaction, {
          orderId: order.id,
          actorUserId,
          key: `order-cancelled:${order.id}:${cancelledAt.toISOString()}`,
          retainedToman: 0,
          note: cancellationReason,
        });
      }

      const cancelled = await transaction.order.findUniqueOrThrow({
        where: {
          id: order.id,
        },
      });

      await transaction.orderStatusHistory.create({
        data: {
          orderId: order.id,
          actorUserId,
          fromStatus: order.status,
          toStatus: OrderStatus.CANCELLED,
          reason: cancellationReason,
        },
      });

      await this.outbox?.enqueueOrderEvent(transaction, {
        type: NotificationOutboxEventType.ORDER_CANCELLED,
        orderId: order.id,
        deduplicationKey: `order:${order.id}:cancelled`,
      });

      return cancelled;
    });
  }

  async setOrderStockSource(
    orderId: string,
    itemId: string,
    actorUserId: string,
    dto: SetOrderStockSourceDto,
  ) {
    const reason = dto.reason.trim();
    if (reason.length < 3 || reason.includes('\0') || dto.source === dto.expectedSource)
      throw new BadRequestException('منبع تازه و دلیل تغییر را مشخص کنید.');
    const request = JSON.stringify({
      source: dto.source,
      expectedSource: dto.expectedSource,
      reason,
    });
    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            where: { id: itemId, removedAt: null },
            include: { supplierPayable: { select: { id: true } } },
          },
          shipment: { select: { status: true } },
          platingFulfillment: { select: { status: true } },
          payment: {
            select: {
              status: true,
              attempts: {
                where: {
                  status: {
                    in: ['CREATED', 'REDIRECTED', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'],
                  },
                },
                take: 1,
                select: { id: true },
              },
            },
          },
        },
      });
      const item = order?.items[0];
      if (!order || !item) throw new NotFoundException('قلم سفارش پیدا نشد.');
      const replay = await tx.orderItemReplacement.findUnique({ where: { id: dto.requestId } });
      if (replay) {
        if (
          replay.kind !== 'STOCK_SOURCE' ||
          replay.orderItemId !== itemId ||
          replay.actorUserId !== actorUserId ||
          replay.request !== request
        )
          throw new ConflictException('شناسهٔ درخواست برای گردش دیگری استفاده شده است.');
        return { source: dto.source };
      }
      const current = item.stockSource ?? 'SUPPLIER';
      if (current !== dto.expectedSource) throw new ConflictException('منبع قلم تغییر کرده است.');
      const paid = order.status === 'PAID' || order.status === 'PROCESSING';
      if (
        !item.variantId ||
        (!paid && order.status !== 'PENDING_PAYMENT') ||
        (order.shipment && order.shipment.status !== 'CANCELLED') ||
        (order.platingFulfillment && order.platingFulfillment.status !== 'CANCELLED') ||
        order.supplyCompletedAt ||
        item.returnAllocatedQuantity ||
        item.supplierPayable ||
        order.payment?.attempts.length ||
        order.payment?.status === 'RECONCILIATION_REQUIRED'
      ) {
        throw new ConflictException(
          'وضعیت پرداخت، تأمین، آبکاری، ارسال یا مرجوعی اجازهٔ تغییر منبع را نمی‌دهد.',
        );
      }
      if (dto.source === 'DEDICATED' && !dedicatedStockEnabled())
        throw new ConflictException('رزرو موجودی اختصاصی هنوز فعال نشده است.');
      const reference = { id: orderId, type: 'DEDICATED_ORDER' as const, actorId: actorUserId };
      const requirements = await resolveVariantInventoryRequirements(tx, [item], {
        requirePurchasable: true,
      });
      const stock = await lockInventory(tx, order.warehouseId, [...requirements.keys()]);
      if (current === 'DEDICATED') {
        await settleDedicatedOrder(tx, reference, 'CANCEL', itemId);
        await this.reserveInventory(tx, order.warehouseId, orderId, [item], actorUserId, {
          direct: true,
        });
        if (paid) await settleOrderReservations(tx, orderId, actorUserId, reason, 'SALE');
      } else {
        await this.releaseSupplierLineStock(
          tx,
          stock,
          requirements,
          orderId,
          actorUserId,
          reason,
          paid,
        );
        if (!(await reserveDedicated(tx, itemId, requirements, stock, reference)))
          throw new ConflictException('موجودی اختصاصی آزاد کافی نیست.');
      }
      await updateSource(tx, itemId, dto.source);
      const updated = await tx.orderItem.findUniqueOrThrow({ where: { id: itemId } });
      if (paid) {
        if (dto.source === 'DEDICATED') await settleDedicatedOrder(tx, reference, 'SALE', itemId);
        else await createSupplierPayables(tx, orderId, [updated]);
      }
      const snapshot = (row: typeof updated) => ({
        source: row.stockSource ?? 'SUPPLIER',
        supplierId: row.supplierIdSnapshot,
        supplierName: row.supplierNameSnapshot,
        supplierUnitCostToman: row.unitSupplierPriceToman,
      });
      await tx.orderItemReplacement.create({
        data: {
          id: dto.requestId,
          kind: 'STOCK_SOURCE',
          orderItemId: itemId,
          actorUserId,
          reason,
          request,
          before: snapshot(item),
          after: snapshot(updated),
          totalBefore: order.grandTotalToman,
          totalAfter: order.grandTotalToman,
        },
      });
      await tx.order.update({ where: { id: orderId }, data: { supplyRevision: { increment: 1 } } });
      return attachHumanAuditEvent(
        { source: dto.source },
        {
          title: 'منبع تأمین قلم سفارش تغییر کرد.',
          operationType: 'UPDATE',
          entityName: order.orderNumber,
          changes: [
            { field: 'stockSource', label: 'منبع تأمین', before: current, after: dto.source },
          ],
        },
      );
    });
  }

  private async releaseSupplierLineStock(
    tx: Prisma.TransactionClient,
    stock: Awaited<ReturnType<typeof lockInventory>>,
    requirements: Map<string, number>,
    orderId: string,
    actorUserId: string,
    reason: string,
    paid: boolean,
    expected?: ReadonlyMap<string, number>,
  ) {
    for (const [variantId, quantity] of requirements) {
      const inventory = stock.find((row) => row.variantId === variantId);
      if (!inventory) throw new ConflictException('سابقهٔ موجودی قلم پیدا نشد.');
      const { _sum } = await tx.inventoryMovement.aggregate({
        where: { inventoryId: inventory.id, referenceType: 'ORDER', referenceId: orderId },
        _sum: { onHandDelta: true, reservedDelta: true },
      });
      const recordedQuantity = paid ? -(_sum.onHandDelta ?? 0) : (_sum.reservedDelta ?? 0);
      const onHandDelta = paid ? quantity : 0;
      const reservedDelta = paid ? 0 : -quantity;
      const onHand = inventory.onHand + onHandDelta;
      const reserved = inventory.reserved + reservedDelta;
      if (
        recordedQuantity < quantity ||
        (expected && recordedQuantity !== expected.get(variantId)) ||
        !isNonNegativeInt32(onHand) ||
        reserved < 0
      )
        throw new ConflictException('سابقهٔ موجودی قلم با رزرو یا فروش مطابقت ندارد.');
      await tx.inventory.update({ where: { id: inventory.id }, data: { onHand, reserved } });
      await tx.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          referenceType: 'ORDER',
          referenceId: orderId,
          type: paid ? 'CANCELLATION' : 'RELEASE',
          onHandDelta,
          reservedDelta,
          onHandAfter: onHand,
          reservedAfter: reserved,
          actorUserId,
          reason,
        },
      });
    }
  }

  removeOrderItem(orderId: string, itemId: string, actorUserId: string, dto: RemoveOrderItemDto) {
    return this.adjustOrderItem(orderId, itemId, actorUserId, dto, null);
  }

  replaceOrderItem(orderId: string, itemId: string, actorUserId: string, dto: ReplaceOrderItemDto) {
    return this.adjustOrderItem(
      orderId,
      itemId,
      actorUserId,
      dto,
      normalizeSocialOrderItem(dto.item),
    );
  }

  private async adjustOrderItem(
    orderId: string,
    itemId: string,
    actorUserId: string,
    dto: RemoveOrderItemDto,
    input: ReturnType<typeof normalizeSocialOrderItem> | null,
  ) {
    const reason = dto.reason.trim();
    if (reason.length < 3)
      throw new BadRequestException('دلیل تغییر قلم باید دست‌کم سه نویسه باشد.');
    const kind = input ? 'REPLACEMENT' : 'REMOVAL';
    const request = JSON.stringify(input ? { reason, item: input } : { reason });

    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          items: {
            where: { removedAt: null },
            include: { supplierPayable: { select: { id: true } } },
          },
          shipment: { select: { status: true } },
          priceQuote: { select: { snapshot: true, shippingDiscountToman: true } },
          payment: true,
          returns: { take: 1, select: { id: true } },
          platingFulfillment: { select: { status: true } },
        },
      });
      if (!order) throw new NotFoundException('سفارش پیدا نشد.');
      const previous = await tx.orderItemReplacement.findUnique({
        where: { id: dto.requestId },
        include: { item: { select: { orderId: true } } },
      });
      if (previous) {
        const { item, ...revision } = previous;
        if (
          item.orderId !== orderId ||
          revision.kind !== kind ||
          revision.orderItemId !== itemId ||
          revision.request !== request
        ) {
          throw new ConflictException('شناسهٔ درخواست برای تغییر دیگری ثبت شده است.');
        }
        return input ? revision : this.removalResponse(revision);
      }
      const old = order.items.find((item) => item.id === itemId);
      if (!old) throw new NotFoundException('قلم فعال سفارش پیدا نشد.');
      if (!input && (order.status === 'SHIPPED' || order.status === 'DELIVERED')) {
        throw new ConflictException('تغییر قلم ارسال‌شده از مسیر مرجوعی پیگیری می‌شود.');
      }

      const paid = order.status === 'PAID' || order.status === 'PROCESSING';
      if (
        (!paid && order.status !== 'PENDING_PAYMENT' && !(input && order.status === 'CANCELLED')) ||
        (order.shipment && order.shipment.status !== 'CANCELLED') ||
        (order.platingFulfillment && order.platingFulfillment.status !== 'CANCELLED') ||
        order.payment?.status === 'AWAITING_REVIEW' ||
        order.payment?.status === 'RECONCILIATION_REQUIRED' ||
        (!input && order.supplyCompletedAt) ||
        order.returns.length ||
        old.returnAllocatedQuantity ||
        old.supplierPayable
      ) {
        throw new ConflictException(
          'وضعیت ارسال، آبکاری، رسید، تأمین یا مرجوعی نیازمند تعیین تکلیف است.',
        );
      }

      if (!input && order.items.length === 1) {
        throw new ConflictException('برای آخرین قلم از مسیر لغو کامل سفارش استفاده کنید.');
      }

      if (
        order.payment &&
        (await tx.paymentAttempt.findFirst({
          where: {
            paymentId: order.payment.id,
            status: { in: ['CREATED', 'REDIRECTED', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'] },
          },
          select: { id: true },
        }))
      )
        throw new ConflictException('نتیجهٔ تلاش پرداخت باز را تعیین کنید.');
      const received = order.payment ? await orderCashReceived(tx, order.payment.id) : 0;
      const allocated = order.payment?.refundAllocatedToman ?? 0;
      const reopening = order.status === 'CANCELLED';
      if (reopening && order.payment?.refundedAmountToman) {
        throw new ConflictException('ابتدا بازپرداخت سفارش لغوشده را تعیین تکلیف کنید.');
      }

      if (
        input &&
        order.channel === OrderChannel.WEBSITE &&
        input.unitSalePriceToman === undefined
      ) {
        throw new BadRequestException('قیمت تأییدشدهٔ قلم جایگزین را وارد کنید.');
      }
      const [replacement] = input ? await this.prepareSocialOrderItems(tx, [input]) : [];
      if (replacement && !replacement.lineTotalToman)
        throw new BadRequestException('مبلغ نهایی جایگزین باید مثبت باشد.');
      const variant = replacement?.variantId
        ? await tx.productVariant.findUniqueOrThrow({
            where: { id: replacement.variantId },
            select: {
              productId: true,
              product: {
                select: {
                  categories: {
                    where: { category: { isActive: true, deletedAt: null } },
                    select: { categoryId: true },
                  },
                },
              },
            },
          })
        : null;
      const { basis, removedDiscountToman, ...totals } = priceOrderItemAdjustment(
        order,
        old,
        replacement && variant && replacement.variantId
          ? {
              lineTotalToman: replacement.lineTotalToman,
              variantId: replacement.variantId,
              platingType: replacement.platingType ?? null,
              productId: variant.productId,
              categoryIds: variant.product.categories.map(({ categoryId }) => categoryId),
              directDiscountToman: 0,
            }
          : (replacement ?? null),
      );
      const { grandTotalToman: updatedTotal } = totals;
      for (const amount of Object.values(totals)) this.assertSafeTomanAmount(amount);
      const reconciledTotal =
        totals.merchandiseTotalToman +
        totals.platingTotalToman +
        order.shippingTotalToman +
        order.taxTotalToman -
        totals.discountTotalToman -
        totals.walletAppliedToman;
      if (updatedTotal !== reconciledTotal) {
        throw new ConflictException('اجزای مبلغ سفارش با مبلغ نهایی مطابقت ندارند.');
      }
      if (!updatedTotal) {
        throw new ConflictException('تسویهٔ سفارش با مبلغ صفر نیازمند بررسی مالی است.');
      }
      const retained = received - (reopening ? 0 : allocated);
      if (retained < 0 || (paid && retained < Math.min(order.grandTotalToman, updatedTotal))) {
        throw new ConflictException('وجه تأییدشدهٔ سفارش با ماندهٔ ثبت‌شده مطابقت ندارد.');
      }
      const fullyFunded = retained >= updatedTotal;
      const website = order.channel === OrderChannel.WEBSITE;
      const manualBalanceRequired = website && !fullyFunded && received > 0;
      if (!website && allocated && !reopening && !fullyFunded) {
        throw new ConflictException('پیش از افزایش مبلغ، استرداد قبلی سفارش را تعیین تکلیف کنید.');
      }

      if (order.status === 'CANCELLED' && allocated && order.payment) {
        const cancelled = await tx.paymentRefund.updateMany({
          where: {
            paymentId: order.payment.id,
            status: 'PENDING',
            idempotencyKey: `order-cancelled:${order.id}:${order.cancelledAt?.toISOString()}`,
            amountToman: allocated,
          },
          data: {
            status: 'CANCELLED',
            cancelledAt: new Date(),
            cancelledByUserId: actorUserId,
            resolutionNote: 'سفارش با کالای جایگزین باز شد.',
          },
        });
        if (!cancelled.count)
          throw new ConflictException('صف بازپرداخت این سفارش نیازمند بررسی است.');
        await tx.payment.update({
          where: { id: order.payment.id },
          data: { refundAllocatedToman: 0 },
        });
      }

      const usesDedicated = order.items.some(({ stockSource }) => stockSource === 'DEDICATED');
      if (old.stockSource === 'DEDICATED') {
        await settleDedicatedOrder(
          tx,
          { id: orderId, type: 'DEDICATED_ORDER', actorId: actorUserId },
          'CANCEL',
          itemId,
        );
      }
      if (!replacement && old.variantId && old.stockSource !== 'DEDICATED') {
        const requirements = await resolveVariantInventoryRequirements(tx, [old]);
        const stock = await lockInventory(tx, order.warehouseId, [...requirements.keys()]);
        const expected = await resolveVariantInventoryRequirements(
          tx,
          supplierStockItems(order.items),
        );
        await this.releaseSupplierLineStock(
          tx,
          stock,
          requirements,
          orderId,
          actorUserId,
          reason,
          paid,
          expected,
        );
      } else if (replacement && paid) {
        await restoreCommittedOrderStock(
          tx,
          orderId,
          actorUserId,
          reason,
          supplierStockItems(order.items).some((item) => item.variantId !== null),
        );
      } else if (replacement && order.status === 'PENDING_PAYMENT') {
        await settleOrderReservations(tx, orderId, actorUserId, reason, 'RELEASE');
      }

      if (old.walletAppliedToman) {
        if (!this.walletCheckout) throw new ConflictException('سرویس اعتبار سفارش در دسترس نیست.');
        await this.walletCheckout.reduceOrderCredit(
          tx,
          order,
          old.walletAppliedToman,
          dto.requestId,
          paid || order.manualBalanceRequired,
          { actorUserId, reason: 'آزادسازی سهم اعتبار هنگام تغییر قلم سفارش' },
        );
      }

      const removedAt = new Date();
      const nextItem = replacement
        ? {
            ...replacement,
            variantNameSnapshot:
              ('variantNameSnapshot' in replacement ? replacement.variantNameSnapshot : null) ??
              null,
            sizeLabelSnapshot: replacement.sizeLabelSnapshot ?? null,
            supplierIdSnapshot: replacement.supplierIdSnapshot ?? null,
            supplierNameSnapshot: replacement.supplierNameSnapshot ?? null,
            supplierPreparationDaysSnapshot: replacement.supplierPreparationDaysSnapshot ?? null,
            unitSupplierPriceToman: replacement.unitSupplierPriceToman ?? null,
            unitWeightGrams: replacement.unitWeightGrams ?? null,
            imageMediaId: ('imageMediaId' in replacement ? replacement.imageMediaId : null) ?? null,
            platingType: replacement.platingType ?? null,
            platingRateToman: null,
            platingWeightGrams:
              ('platingWeightGrams' in replacement ? replacement.platingWeightGrams : null) ?? null,
            platingLeadTimeDays:
              ('platingLeadTimeDays' in replacement ? replacement.platingLeadTimeDays : null) ??
              null,
            unitPlatingPriceToman: 0,
            walletAppliedToman: 0,
            campaignIdSnapshot: null,
            campaignNameSnapshot: null,
          }
        : null;
      const { supplierPayable: _payable, ...snapshot } = old;
      const revision = await tx.orderItemReplacement.create({
        data: {
          id: dto.requestId,
          kind,
          orderItemId: itemId,
          actorUserId,
          reason,
          request,
          before: JSON.parse(
            JSON.stringify({
              ...snapshot,
              orderPaidAt: order.paidAt,
              discountToman: removedDiscountToman,
            }),
          ),
          after: JSON.parse(JSON.stringify(nextItem ?? { removedAt })),
          totalBefore: order.grandTotalToman,
          totalAfter: updatedTotal,
        },
      });
      await tx.orderItem.update({
        where: { id: itemId },
        data: nextItem
          ? {
              ...nextItem,
              ...(usesDedicated || dedicatedStockEnabled()
                ? { stockSource: null, stockSupplierSnapshot: Prisma.DbNull }
                : {}),
            }
          : { removedAt },
      });
      if (nextItem) {
        const newItems = order.items.map((line) => (line.id === itemId ? nextItem : line));
        await this.reserveInventory(tx, order.warehouseId, order.id, newItems, actorUserId, {
          onlyItemId: itemId,
          reopen: reopening && usesDedicated,
          forced:
            dedicatedStockEnabled() && input?.supplierId
              ? new Map([[itemId, 'SUPPLIER']])
              : undefined,
          usesDedicated,
        });
      }
      if (fullyFunded && (nextItem || !paid)) {
        await settleOrderReservations(tx, orderId, actorUserId, reason, 'SALE');
        if (usesDedicated || dedicatedStockEnabled()) {
          await settleDedicatedOrder(
            tx,
            { id: orderId, type: 'DEDICATED_ORDER', actorId: actorUserId },
            'SALE',
          );
        }
        const items = await tx.orderItem.findMany({ where: { orderId, removedAt: null } });
        await createSupplierPayables(tx, orderId, items);
      }

      const status = fullyFunded
        ? paid
          ? order.status
          : OrderStatus.PAID
        : OrderStatus.PENDING_PAYMENT;
      const paidAt = fullyFunded ? (order.paidAt ?? new Date()) : null;
      await tx.order.update({
        where: { id: orderId },
        data: {
          status,
          cancelledAt: null,
          paidAt,
          ...totals,
          manualBalanceRequired,
          supplyCompletedAt: null,
          supplyCompletedById: null,
          supplyRevision: { increment: 1 },
          reservationExpiresAt: input
            ? new Date(Date.now() + STANDARD_ORDER_RESERVATION_MS)
            : undefined,
          purchaseRewardBasis: website && basis ? basis : undefined,
        },
      });
      if (order.payment) {
        await tx.payment.update({
          where: { id: order.payment.id },
          data: {
            amountToman: updatedTotal,
            verifiedReceivedToman: received,
            paidAt,
            status: fullyFunded ? PaymentStatus.PAID : PaymentStatus.PENDING,
          },
        });
      }
      if (status !== order.status) {
        await tx.orderStatusHistory.create({
          data: { orderId, actorUserId, fromStatus: order.status, toStatus: status, reason },
        });
        if (fullyFunded) {
          await this.outbox?.enqueueOrderEvent(tx, {
            type: NotificationOutboxEventType.PAYMENT_VERIFIED,
            orderId,
            deduplicationKey: `order:${orderId}:payment-verified`,
          });
        }
      }
      await enqueueOrderRefund(tx, {
        orderId,
        actorUserId,
        key: `${kind === 'REMOVAL' ? 'removal' : 'replacement'}:${dto.requestId}`,
        retainedToman: updatedTotal,
        note: reason,
      });
      return attachHumanAuditEvent(input ? revision : this.removalResponse(revision), {
        title: `${kind === 'REMOVAL' ? 'حذف' : 'جایگزینی'} قلم سفارش ${order.orderNumber}`,
        operationType: 'UPDATE',
        entityName: order.orderNumber,
        changes: [
          {
            field: 'grandTotalToman',
            label: 'مبلغ نهایی سفارش',
            before: order.grandTotalToman,
            after: updatedTotal,
          },
        ],
      });
    });
  }

  private removalResponse(
    revision: Pick<
      OrderItemReplacement,
      | 'id'
      | 'kind'
      | 'orderItemId'
      | 'actorUserId'
      | 'reason'
      | 'totalBefore'
      | 'totalAfter'
      | 'occurredAt'
    >,
  ) {
    const { id, kind, orderItemId, actorUserId, reason, totalBefore, totalAfter, occurredAt } =
      revision;
    return { id, kind, orderItemId, actorUserId, reason, totalBefore, totalAfter, occurredAt };
  }

  private async resolveShippingAddress(
    transaction: Prisma.TransactionClient,
    userId: string,
    dto: CreateOrderDto,
  ): Promise<CreateOrderAddressDto> {
    const hasSavedAddress = dto.userAddressId !== undefined;
    const hasInlineAddress = dto.shippingAddress !== undefined;

    if (hasSavedAddress === hasInlineAddress) {
      throw new BadRequestException('Provide exactly one of userAddressId or shippingAddress.');
    }

    if (dto.userAddressId) {
      const address = await transaction.userAddress.findFirst({
        where: {
          id: dto.userAddressId,
          userId,
          deletedAt: null,
        },
        select: {
          recipientName: true,
          phone: true,
          province: true,
          city: true,
          addressLine: true,
          postalCode: true,
        },
      });

      if (!address) {
        throw new NotFoundException('Saved address was not found.');
      }

      return address;
    }

    const address = dto.shippingAddress;

    if (!address) {
      throw new BadRequestException('Shipping address is required.');
    }

    return {
      recipientName: address.recipientName,
      phone: normalizeIranianMobile(address.phone),
      province: address.province,
      city: address.city,
      addressLine: address.addressLine,
      postalCode: address.postalCode,
    };
  }

  private prepareOrderItem(
    item: CreateOrderItemDto & { field?: string },
    variant: {
      id: string;
      productId: string;
      sku: string;
      name: string | null;
      weightGrams: { toString(): string } | null;
      platingEligible: boolean;
      salePriceToman: number | null;
      size: { label: string } | null;
      product: {
        name: string;
        salePriceToman: number | null;
        supplierPreparationDays?: number | null;
        suppliers: Array<{
          supplierId: string;
          supplierPriceToman: number | null;
          priceMode?: 'FIXED' | 'WEIGHTED' | 'ESTIMATED';
          supplier: { name: string; preparationDays?: number | null };
        }>;
      };
      platingOptions: Array<{
        platingRate: {
          type: PlatingType;
          pricePerGramToman: number;
          leadTimeDays: number;
        };
      }>;
    },
  ): PreparedOrderItem {
    const effectiveSalePriceToman = variant.salePriceToman ?? variant.product.salePriceToman;
    if (effectiveSalePriceToman === null) {
      if (item.field)
        throw socialOrderFieldErrors({
          [`${item.field}.variantId`]: 'قیمت فروش این تنوع در کاتالوگ ثبت نشده است.',
        });
      throw new BadRequestException('Product sale price is not configured.');
    }

    const supplier = variant.product.suppliers[0];
    let unitPlatingPriceToman = 0;
    let platingWeightGrams: string | undefined;
    let platingRateToman: number | undefined;
    let platingLeadTimeDays: number | undefined;

    if (item.platingType) {
      if (!variant.platingEligible) {
        if (item.field)
          throw socialOrderFieldErrors({
            [`${item.field}.platingType`]: 'آبکاری برای این تنوع فعال نیست.',
          });
        throw new BadRequestException('Plating is not available for this variant.');
      }

      if (!variant.weightGrams) {
        if (item.field)
          throw socialOrderFieldErrors({
            [`${item.field}.platingType`]: 'وزن کاتالوگ برای محاسبهٔ آبکاری لازم است.',
          });
        throw new BadRequestException('Variant weight is required for plating.');
      }

      const option = variant.platingOptions.find(
        ({ platingRate }) => platingRate.type === item.platingType,
      );

      if (!option) {
        if (item.field)
          throw socialOrderFieldErrors({
            [`${item.field}.platingType`]: 'این نوع آبکاری برای تنوع انتخاب‌شده فعال نیست.',
          });
        throw new BadRequestException(
          'The selected plating type is not available for this variant.',
        );
      }

      platingWeightGrams = variant.weightGrams.toString();
      platingRateToman = option.platingRate.pricePerGramToman;
      platingLeadTimeDays = option.platingRate.leadTimeDays;
      unitPlatingPriceToman = calculatePlatingPriceToman(platingWeightGrams, platingRateToman);
    }

    const unitSalePriceToman = effectiveSalePriceToman;
    const lineTotalToman = (unitSalePriceToman + unitPlatingPriceToman) * item.quantity;

    this.assertSafeTomanAmount(lineTotalToman);

    return {
      productId: variant.productId,
      variantId: variant.id,
      quantity: item.quantity,
      productNameSnapshot: variant.product.name,
      variantNameSnapshot: variant.name ?? undefined,
      skuSnapshot: variant.sku,
      sizeLabelSnapshot: variant.size?.label,
      unitSalePriceToman,
      unitSupplierPriceToman:
        supplier?.priceMode === 'WEIGHTED' || supplier?.priceMode === 'ESTIMATED'
          ? undefined
          : (supplier?.supplierPriceToman ?? undefined),
      supplierIdSnapshot: supplier?.supplierId,
      supplierNameSnapshot: supplier?.supplier.name,
      supplierPreparationDaysSnapshot:
        variant.product.supplierPreparationDays ?? supplier?.supplier.preparationDays ?? undefined,
      productPreparationDays: variant.product.supplierPreparationDays ?? undefined,
      platingType: item.platingType,
      platingWeightGrams,
      platingRateToman,
      unitPlatingPriceToman,
      platingLeadTimeDays,
      unitWeightGrams: variant.weightGrams?.toString(),
      lineTotalToman,
    };
  }

  private async reserveInventory(
    transaction: Prisma.TransactionClient,
    warehouseId: string,
    orderId: string,
    items: readonly { variantId: string | null; quantity: number }[],
    actorUserId: string,
    options: {
      forced?: ReadonlyMap<string, OrderStockSource>;
      onlyItemId?: string;
      usesDedicated?: boolean;
      direct?: boolean;
      reopen?: boolean;
    } = {},
  ): Promise<void> {
    let legacyItems = items;
    if (!options.direct && (dedicatedStockEnabled() || options.usesDedicated)) {
      const saved = await transaction.orderItem.findMany({
        where: { orderId, removedAt: null },
        select: { id: true, variantId: true, quantity: true, stockSource: true },
      });
      legacyItems = await selectOrderStock(
        transaction,
        warehouseId,
        { id: orderId, type: 'DEDICATED_ORDER', actorId: actorUserId },
        saved,
        options,
      );
    }
    const quantitiesByVariant = await resolveVariantInventoryRequirements(
      transaction,
      legacyItems,
      {
        requirePurchasable: true,
      },
    );

    for (const [variantId, quantity] of quantitiesByVariant) {
      const inventory = await transaction.inventory.findUnique({
        where: {
          warehouseId_variantId: {
            warehouseId,
            variantId,
          },
        },
      });

      if (!inventory || inventory.onHand - inventory.reserved < quantity) {
        throw new DomainException(ErrorCode.INVENTORY_NOT_AVAILABLE, 'Inventory is not available.');
      }

      const nextReserved = inventory.reserved + quantity;
      const updated = await transaction.inventory.updateMany({
        where: {
          id: inventory.id,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
        },
        data: {
          reserved: nextReserved,
        },
      });

      if (updated.count !== 1) {
        throw new DomainException(
          ErrorCode.INVENTORY_STATE_CHANGED,
          'Inventory state changed. Please retry.',
        );
      }

      await transaction.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          actorUserId,
          type: 'RESERVATION',
          onHandDelta: 0,
          reservedDelta: quantity,
          onHandAfter: inventory.onHand,
          reservedAfter: nextReserved,
          reason: 'Order inventory reservation',
          referenceType: 'ORDER',
          referenceId: orderId,
        },
      });
    }
  }

  private assertSafeTomanAmount(amount: number): void {
    if (!isNonNegativeTomanInt(amount)) {
      throw new BadRequestException('Calculated order amount exceeds the supported range.');
    }
  }

  private assertUniqueItemSelections(items: CreateOrderItemDto[]): void {
    const keys = items.map(({ variantId, platingType }) => `${variantId}:${platingType ?? 'NONE'}`);

    if (new Set(keys).size !== keys.length) {
      throw new BadRequestException('Duplicate order item selections are not allowed.');
    }
  }
}
