import {
  dedicateLatePayment,
  settleDedicatedOrder,
  supplierStockItems,
  type StockOrderItem,
} from '../inventory/dedicated-order-stock';
import { createSupplierPayables } from '../finance/create-supplier-payables';
import { enqueueOrderRefund, orderCashReceived } from '../finance/order-refund-queue';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type {
  SocialOrderDiscountResultDto,
  UpdateSocialOrderDiscountDto,
} from '../orders/dto/social-order.dto';
import {
  customerOrderOwnership,
  isSocialOrderChannel,
  socialOrderChannels,
} from '../orders/order-channel';
import { socialOrderFieldErrors } from '../orders/social-order-fields';
import {
  type CardReceiptEvidence,
  DuplicatePaymentReceiptException,
  PaymentAccountingService,
} from './payment-accounting.service';
import {
  BadGatewayException,
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  Optional,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { StoreMaintenanceService } from '../site-settings/store-maintenance.service';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { isNonNegativeTomanInt } from '../../common/toman';
import { detectReceiptImageMime } from '../../common/upload-image-mime';
import type { Prisma } from '../../generated/prisma/client';
import {
  InventoryMovementType,
  NotificationOutboxEventType,
  OrderCostEntryType,
  OrderChannel,
  OrderStatus,
  PaymentAttemptStatus,
  PaymentReconciliationResolution,
  PaymentReconciliationStatus,
  PaymentRefundStatus,
  PaymentStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  captureCampaignQuota,
  hasOpenCampaignFundingAttempt,
  hasV2OfferCommitment,
  reacquireCampaignQuota,
  releaseQuotaAfterFailedAttempt,
} from '../campaigns/campaign-quota';
import { resolveVariantInventoryRequirements } from '../inventory/variant-inventory-requirements';
import { OrderCostsService } from '../finance/order-costs.service';
import { OrderFinanceService } from '../finance/order-finance.service';
import { AdminOrderNotificationOutboxService } from '../notifications/admin-order-notification-outbox.service';
import { NotificationOutboxService } from '../notifications/notification-outbox.service';
import {
  hasRestrictedOrderFunding,
  IRANDARGAH_RESERVATION_WINDOW_MS,
  MAX_STANDARD_ORDER_RESERVATION_MS,
} from '../orders/order-reservation-policy';
import {
  assertReferralPayment,
  reacquireReferralCheckout,
  releaseReferralCheckoutAfterFailure,
} from '../referrals/referral-checkout';
import { InitiatePaymentDto } from './dto/initiate-payment.dto';
import type { RecoverReconciledOrderDto } from './dto/recover-reconciled-order.dto';
import { PAYMENT_GATEWAY_CODES } from './payment-gateway.constants';
import { isPaymentInitiationUnknownError } from './payment-initiation-unknown.error';
import { firstGatewayInquiryAt } from './payment-gateway-inquiry-policy';
import {
  PAYMENT_GATEWAY,
  type InitiateGatewayPaymentInput,
  type PaymentGateway,
  type VerifyGatewayPaymentInput,
} from './payment-gateway.port';
import { WalletCheckoutService } from '../wallet/wallet-checkout.service';

const CARD_TO_CARD_PROVIDER = 'card_to_card';
const MAX_RECEIPT_SIZE_BYTES = 10 * 1024 * 1024;
const RECEIPT_REVIEW_HOLD_MS = 7 * 24 * 60 * 60 * 1000;
const INCONCLUSIVE_VERIFICATION_CODES = new Set([
  'AMOUNT_MISMATCH',
  'AUTHORITY_MISMATCH',
  'ORDER_ID_MISMATCH',
  'INVALID_CALLBACK',
  'INVALID_RESPONSE',
]);

export type PaymentReceiptUpload = {
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
};

type InitiationContext = {
  attemptId: string;
  orderNumber: string;
  amountToman: number;
  authority?: string | null;
  paymentUrl?: string | null;
  status: PaymentAttemptStatus;
  provider: string;
  isNew: boolean;
  campaignQuotaRestricted?: boolean;
  walletAppliedToman?: number;
  referralCheckoutAttributionId?: string | null;
  reservationCapAt?: Date;
};

type HistoricalRecovery = {
  reconciliationId: string;
  amountToman: number;
  dryRun: boolean;
  resolutionNote: string;
};

@Injectable()
export class PaymentsService {
  private readonly callbackBaseUrl: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly config: ConfigService,
    @Inject(PAYMENT_GATEWAY) private readonly gateway: PaymentGateway,
    @Inject(NotificationOutboxService)
    private readonly outbox?: NotificationOutboxService,
    @Inject(OrderFinanceService)
    private readonly orderFinance: OrderFinanceService | undefined = undefined,
    @Optional()
    @Inject(OrderCostsService)
    private readonly orderCosts: OrderCostsService | undefined = undefined,
    @Optional()
    @Inject(AdminOrderNotificationOutboxService)
    private readonly adminOrderOutbox: AdminOrderNotificationOutboxService | undefined = undefined,
    @Optional() private readonly walletCheckout?: WalletCheckoutService,
    @Optional() private readonly paymentAccounting?: PaymentAccountingService,
    private readonly maintenance?: StoreMaintenanceService,
  ) {
    this.callbackBaseUrl = this.config.get<string>(
      'PAYMENT_CALLBACK_URL',
      'http://localhost:3000/api/v1/payments/callback',
    );
  }

  async initiateOrderPayment(userId: string, orderId: string, dto: InitiatePaymentDto) {
    const requestedProvider = dto.provider;
    const provider =
      this.gateway.providerCode === 'registry'
        ? (requestedProvider ?? PAYMENT_GATEWAY_CODES.IRANDARGAH)
        : this.gateway.providerCode;
    let context: InitiationContext;

    try {
      context = await this.createOrLoadAttempt(
        userId,
        orderId,
        dto.idempotencyKey,
        provider,
        dto.resumeExisting,
      );
    } catch (error) {
      if (!this.isUniqueConstraintError(error)) {
        throw error;
      }

      const existing = await this.prisma.paymentAttempt.findUnique({
        where: {
          idempotencyKey: dto.idempotencyKey,
        },
        include: {
          payment: {
            include: {
              order: {
                select: {
                  id: true,
                  userId: true,
                  orderNumber: true,
                },
              },
            },
          },
        },
      });

      if (
        !existing ||
        existing.payment.order.id !== orderId ||
        existing.payment.order.userId !== userId ||
        (existing.provider && existing.provider !== provider)
      ) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Idempotency key is already in use.');
      }

      context = {
        attemptId: existing.id,
        orderNumber: existing.payment.order.orderNumber,
        amountToman: existing.amountToman,
        authority: existing.authority,
        paymentUrl: existing.paymentUrl,
        status: existing.status,
        provider: existing.provider ?? provider,
        isNew: false,
      };
    }

    if (context.status === PaymentAttemptStatus.VERIFIED) {
      return {
        attemptId: context.attemptId,
        status: context.status,
        alreadyPaid: true,
      };
    }

    if (context.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED) {
      return {
        attemptId: context.attemptId,
        status: context.status,
        reconciliationRequired: true,
      };
    }

    if (context.status === PaymentAttemptStatus.RECONCILED) {
      return {
        attemptId: context.attemptId,
        status: context.status,
        reconciled: true,
      };
    }

    if (context.status === PaymentAttemptStatus.FAILED) {
      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'This idempotency key belongs to a failed payment attempt. Use a new key.',
      );
    }

    if (context.paymentUrl && context.authority) {
      return {
        attemptId: context.attemptId,
        status: context.status,
        authority: context.authority,
        paymentUrl: context.paymentUrl,
      };
    }

    if (!context.isNew) {
      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        context.status === PaymentAttemptStatus.CREATED
          ? 'Payment attempt is still being initialized.'
          : 'This payment attempt does not have an available redirect.',
      );
    }

    const callbackUrl = `${this.callbackBaseUrl}/${context.attemptId}`;

    const gatewayInput: InitiateGatewayPaymentInput = {
      attemptId: context.attemptId,
      orderNumber: context.orderNumber,
      amountRial: this.tomanToRial(context.amountToman),
      callbackUrl,
    };

    if (this.gateway.providerCode === 'registry') {
      gatewayInput.provider = context.provider;
    }

    let initiated: Awaited<ReturnType<PaymentGateway['initiate']>>;

    try {
      initiated = await this.gateway.initiate(gatewayInput);
    } catch (error) {
      if (!isPaymentInitiationUnknownError(error)) {
        await this.failAttempt(
          context.attemptId,
          PaymentAttemptStatus.CREATED,
          'Payment initiation failed.',
          undefined,
          context.campaignQuotaRestricted ||
            context.walletAppliedToman ||
            context.referralCheckoutAttributionId
            ? {
                id: orderId,
                userId,
                campaignQuotaRestricted: context.campaignQuotaRestricted,
                walletAppliedToman: context.walletAppliedToman ?? 0,
                referralCheckoutAttributionId: context.referralCheckoutAttributionId,
              }
            : undefined,
        );
      }

      throw error;
    }

    this.assertGatewayInitiationResult(initiated);

    const now = new Date();
    const redirectUpdate = {
      where: {
        id: context.attemptId,
        status: PaymentAttemptStatus.CREATED,
      },
      data: {
        authority: initiated.authority,
        paymentUrl: initiated.paymentUrl,
        status: PaymentAttemptStatus.REDIRECTED,
        failureMessage: null,
        ...(context.provider === PAYMENT_GATEWAY_CODES.IRANDARGAH
          ? { nextGatewayInquiryAt: firstGatewayInquiryAt(now) }
          : {}),
      },
    } satisfies Prisma.PaymentAttemptUpdateManyArgs;

    const reservationCapAt = context.reservationCapAt;
    const persisted = reservationCapAt
      ? await this.prisma.$transaction(async (transaction) => {
          await lockOrderRowForUpdate(transaction, orderId);
          const startedAt = new Date();
          const deadline = new Date(+startedAt + IRANDARGAH_RESERVATION_WINDOW_MS);
          const order = await transaction.order.findFirst({
            where: {
              id: orderId,
              status: OrderStatus.PENDING_PAYMENT,
              reservationExpiresAt: { gt: startedAt },
              payment: { is: { status: PaymentStatus.PENDING } },
            },
            select: { reservationExpiresAt: true },
          });
          const canRedirect = Boolean(order && deadline <= reservationCapAt);
          // Keep the provider identity even if the order expired during the network call.
          const saved = await transaction.paymentAttempt.updateMany({
            ...redirectUpdate,
            data: canRedirect
              ? redirectUpdate.data
              : {
                  ...redirectUpdate.data,
                  status: PaymentAttemptStatus.FAILED,
                  failureCode: 'ORDER_RESERVATION_UNAVAILABLE',
                  failureMessage: 'The payment URL was not issued because the reservation expired.',
                },
          });
          if (saved.count === 1 && canRedirect && order && order.reservationExpiresAt < deadline) {
            await transaction.order.update({
              where: { id: orderId },
              data: { reservationExpiresAt: deadline },
            });
          }
          return { ...saved, canRedirect };
        })
      : { ...(await this.prisma.paymentAttempt.updateMany(redirectUpdate)), canRedirect: true };

    if (persisted.count === 1) {
      if (!persisted.canRedirect) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'مهلت رزرو برای ادامهٔ پرداخت کافی نیست.',
        );
      }
      return {
        attemptId: context.attemptId,
        status: PaymentAttemptStatus.REDIRECTED,
        authority: initiated.authority,
        paymentUrl: initiated.paymentUrl,
      };
    }

    const current = await this.prisma.paymentAttempt.findUnique({
      where: {
        id: context.attemptId,
      },
    });

    if (
      current?.status === PaymentAttemptStatus.REDIRECTED &&
      current.authority === initiated.authority &&
      current.paymentUrl === initiated.paymentUrl
    ) {
      return {
        attemptId: current.id,
        status: current.status,
        authority: current.authority,
        paymentUrl: current.paymentUrl,
      };
    }

    if (current?.status === PaymentAttemptStatus.VERIFIED) {
      return {
        attemptId: current.id,
        status: current.status,
        alreadyPaid: true,
      };
    }

    if (current?.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED) {
      return {
        attemptId: current.id,
        status: current.status,
        reconciliationRequired: true,
      };
    }

    if (current?.status === PaymentAttemptStatus.RECONCILED) {
      return {
        attemptId: current.id,
        status: current.status,
        reconciled: true,
      };
    }

    throw new DomainException(
      ErrorCode.PAYMENT_FAILED,
      'Payment attempt state changed while storing the gateway initiation result.',
    );
  }

  async requireNewPaymentAvailable() {
    const maintenance = this.maintenance;
    if (!maintenance) return;
    const config = await this.prisma.$transaction((tx) => maintenance.enter(tx));
    maintenance.requireAllowed(config, 'newPaymentsPaused');
  }

  async verifyCallback(
    attemptId: string,
    authority: string,
    callbackData?: Record<string, string>,
  ) {
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: {
        id: attemptId,
      },
      include: {
        payment: {
          include: {
            order: true,
          },
        },
      },
    });

    if (!attempt) {
      throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment attempt was not found.');
    }

    if (!attempt.authority || attempt.authority !== authority) {
      throw new DomainException(
        ErrorCode.PAYMENT_CALLBACK_INVALID,
        'Payment authority does not match.',
      );
    }

    if (attempt.status === PaymentAttemptStatus.VERIFIED) {
      return {
        success: true,
        alreadyVerified: true,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference,
      };
    }

    if (attempt.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED) {
      return {
        success: true,
        reconciliationRequired: true,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference,
      };
    }

    if (attempt.status === PaymentAttemptStatus.RECONCILED) {
      return {
        success: true,
        reconciled: true,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference,
      };
    }

    const gatewayInput: VerifyGatewayPaymentInput & {
      callbackData?: Record<string, string>;
    } = {
      authority,
      amountRial: this.tomanToRial(attempt.amountToman),
    };

    if (callbackData) {
      gatewayInput.callbackData = callbackData;
    }

    if (this.gateway.providerCode === 'registry') {
      gatewayInput.provider = attempt.provider;
    }

    const verification = await this.gateway.verify(gatewayInput);

    if (!verification.success) {
      this.assertGatewayFailureResult(verification.code, verification.message);

      if (
        attempt.provider === PAYMENT_GATEWAY_CODES.IRANDARGAH &&
        !verification.definitiveFailure
      ) {
        throw new ServiceUnavailableException('نتیجهٔ پرداخت در حال بررسی است.');
      }

      // A verification error does not itself prove the provider never collected funds.
      if (
        !verification.definitiveFailure &&
        (attempt.payment.order.walletAppliedToman ||
          attempt.payment.order.referralCheckoutAttributionId ||
          (attempt.payment.order.campaignQuotaRestricted &&
            (await hasV2OfferCommitment(this.prisma, attempt.payment.orderId))))
      ) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'نتیجهٔ پرداخت در حال بررسی است.');
      }
      if (
        attempt.payment.order.campaignQuotaRestricted &&
        !verification.definitiveFailure &&
        (!verification.code || INCONCLUSIVE_VERIFICATION_CODES.has(verification.code))
      ) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Payment could not be verified.');
      }

      const failed = await this.failAttempt(
        attempt.id,
        attempt.status,
        verification.message ?? 'Payment verification failed.',
        verification.code,
        attempt.payment.order.campaignQuotaRestricted ||
          attempt.payment.order.walletAppliedToman ||
          attempt.payment.order.referralCheckoutAttributionId
          ? attempt.payment.order
          : undefined,
      );

      if (failed.count === 1) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Payment verification failed.');
      }

      const current = await this.prisma.paymentAttempt.findUnique({
        where: {
          id: attempt.id,
        },
        include: {
          payment: {
            include: {
              order: true,
            },
          },
        },
      });

      if (current?.status === PaymentAttemptStatus.VERIFIED) {
        return {
          success: true,
          alreadyVerified: true,
          orderId: current.payment.orderId,
          referenceId: current.providerReference,
        };
      }

      if (current?.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED) {
        return {
          success: true,
          reconciliationRequired: true,
          orderId: current.payment.orderId,
          referenceId: current.providerReference,
        };
      }

      if (current?.status === PaymentAttemptStatus.RECONCILED) {
        return {
          success: true,
          reconciled: true,
          orderId: current.payment.orderId,
          referenceId: current.providerReference,
        };
      }

      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'Payment attempt state changed while processing a verification failure.',
      );
    }

    this.assertGatewayVerificationResult(verification.referenceId, verification.actualFeeToman);

    try {
      return await this.finalizeVerifiedPayment(
        attempt.id,
        authority,
        verification.referenceId,
        verification.actualFeeToman,
      );
    } catch (error) {
      if (!(error instanceof ConflictException)) {
        throw error;
      }

      return this.recordPaymentReconciliation(
        attempt.id,
        verification.referenceId,
        this.conflictMessage(error),
        verification.actualFeeToman,
      );
    }
  }

  async recoverReconciledOrder(
    reconciliationId: string,
    actorUserId: string,
    input: RecoverReconciledOrderDto,
  ) {
    const resolutionNote = input.resolutionNote?.trim() ?? '';
    if (!input.dryRun && (input.noExternalRefundConfirmed !== true || resolutionNote.length < 3)) {
      throw new BadRequestException(
        'بررسی استرداد بیرونی و یادداشت اپراتور برای بازیابی الزامی است.',
      );
    }

    const reconciliation = await this.prisma.paymentReconciliation.findUnique({
      where: { id: reconciliationId },
      include: { paymentAttempt: { include: { payment: { include: { order: true } } } } },
    });
    if (!reconciliation) throw new NotFoundException('مغایرت پرداخت پیدا نشد.');
    const attempt = reconciliation.paymentAttempt;
    const order = attempt.payment.order;
    if (
      attempt.id !== input.expectedAttemptId ||
      order.orderNumber !== input.expectedOrderNumber ||
      attempt.amountToman !== input.expectedAmountToman ||
      reconciliation.amountToman !== input.expectedAmountToman ||
      attempt.provider !== PAYMENT_GATEWAY_CODES.IRANDARGAH ||
      reconciliation.provider !== attempt.provider ||
      !attempt.authority ||
      !attempt.providerReference ||
      reconciliation.providerReference !== attempt.providerReference ||
      !attempt.verifiedAt ||
      reconciliation.duplicateReceipt
    ) {
      throw new ConflictException('شناسه یا شواهد پرداخت با سفارش مورد انتظار تطابق ندارد.');
    }

    if (
      reconciliation.resolution === PaymentReconciliationResolution.ORDER_RECOVERED &&
      reconciliation.status === PaymentReconciliationStatus.RESOLVED &&
      attempt.status === PaymentAttemptStatus.VERIFIED
    ) {
      return { success: true, alreadyVerified: true, orderId: order.id };
    }

    if (
      reconciliation.status !== PaymentReconciliationStatus.OPEN ||
      attempt.status !== PaymentAttemptStatus.RECONCILIATION_REQUIRED ||
      order.status !== OrderStatus.EXPIRED ||
      attempt.payment.status !== PaymentStatus.RECONCILIATION_REQUIRED
    ) {
      throw new ConflictException('این مغایرت در وضعیت قابل بازیابی نیست.');
    }
    if (!this.gateway.readVerification) {
      throw new ServiceUnavailableException('خواندن وضعیت تأیید ایران‌درگاه در دسترس نیست.');
    }

    const verification = await this.gateway.readVerification({
      ...(this.gateway.providerCode === 'registry' ? { provider: attempt.provider } : {}),
      authority: attempt.authority,
      amountRial: this.tomanToRial(attempt.amountToman),
    });
    if (!verification.success || verification.referenceId !== attempt.providerReference) {
      throw new ConflictException('استعلام ایران‌درگاه همان مرجع پرداخت ثبت‌شده را تأیید نکرد.');
    }

    return this.finalizeVerifiedPayment(
      attempt.id,
      attempt.authority,
      attempt.providerReference,
      undefined,
      actorUserId,
      {
        reconciliationId,
        amountToman: input.expectedAmountToman,
        dryRun: input.dryRun,
        resolutionNote,
      },
    );
  }

  private async failAttempt(
    id: string,
    expectedStatus: PaymentAttemptStatus,
    failureMessage: string,
    failureCode: string | undefined,
    order:
      | {
          id: string;
          userId: string;
          campaignQuotaRestricted?: boolean;
          walletAppliedToman: number;
          referralCheckoutAttributionId?: string | null;
        }
      | undefined,
  ) {
    const update = (tx: Prisma.TransactionClient) =>
      tx.paymentAttempt.updateMany({
        where: { id, status: expectedStatus },
        data: { status: PaymentAttemptStatus.FAILED, failureCode, failureMessage },
      });

    if (!order) return update(this.prisma);
    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, order.id);
      const failed = await update(tx);
      if (failed.count === 1) {
        if (order.campaignQuotaRestricted) await releaseQuotaAfterFailedAttempt(tx, order.id);
        await this.walletCheckout?.releaseAfterFailure(tx, order);
        await releaseReferralCheckoutAfterFailure(tx, order);
      }
      return failed;
    });
  }

  async submitCardToCardReceipt(
    userId: string,
    orderId: string,
    idempotencyKey: string,
    file?: PaymentReceiptUpload,
  ) {
    return this.storeCardToCardReceipt(orderId, idempotencyKey, { userId }, file);
  }

  async submitSocialCardToCardReceipt(
    orderId: string,
    idempotencyKey: string,
    file?: PaymentReceiptUpload,
    intake?: {
      tx?: Prisma.TransactionClient;
      amountToman: number;
      accountId: string;
      silent?: boolean;
      allowExcess?: boolean;
      fieldErrors?: boolean;
    },
  ) {
    return this.storeCardToCardReceipt(orderId, idempotencyKey, null, file, intake);
  }

  private async storeCardToCardReceipt(
    orderId: string,
    idempotencyKey: string,
    websiteCustomer: { userId: string } | null,
    file?: PaymentReceiptUpload,
    intake?: {
      tx?: Prisma.TransactionClient;
      amountToman: number;
      accountId: string;
      silent?: boolean;
      allowExcess?: boolean;
      fieldErrors?: boolean;
    },
  ) {
    const receipt = (() => {
      try {
        return this.validatePaymentReceipt(file);
      } catch (error) {
        if (!intake?.fieldErrors || !(error instanceof BadRequestException)) throw error;
        throw socialOrderFieldErrors({
          'receipt.file': 'تصویر JPEG، PNG یا WebP معتبر تا ۱۰ مگابایت انتخاب کنید.',
        });
      }
    })();

    const store = async (transaction: Prisma.TransactionClient) => {
      const maintenance = await this.maintenance?.enter(transaction);
      await lockOrderRowForUpdate(transaction, orderId);

      const order = await transaction.order.findFirst({
        where: {
          id: orderId,
          ...(websiteCustomer
            ? { ...websiteCustomer, channel: OrderChannel.WEBSITE }
            : intake
              ? {}
              : { channel: { in: [...socialOrderChannels] } }),
        },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          grandTotalToman: true,
          reservationExpiresAt: true,
          channel: true,
          manualBalanceRequired: true,
          campaignQuotaRestricted: true,
          walletAppliedToman: true,
          referralCheckoutAttributionId: true,
          referralCheckoutExpiresAt: true,
          userId: true,
        },
      });

      if (!order) {
        throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
      }
      const websiteBalance = order.channel === OrderChannel.WEBSITE && order.manualBalanceRequired;
      if (websiteCustomer && websiteBalance) {
        throw new ConflictException('مابه‌التفاوت این سفارش از طریق پشتیبانی ثبت می‌شود.');
      }
      if (intake) {
        const original = await transaction.paymentAttempt.findUnique({
          where: { idempotencyKey },
          select: {
            id: true,
            payment: { select: { orderId: true } },
            provider: true,
            amountToman: true,
            receiptAccountId: true,
            receiptData: true,
            status: true,
            receiptUploadedAt: true,
          },
        });
        if (original) {
          if (
            original.provider !== CARD_TO_CARD_PROVIDER ||
            original.payment.orderId !== order.id ||
            original.amountToman !== intake.amountToman ||
            original.receiptAccountId !== intake.accountId ||
            !original.receiptData ||
            !Buffer.from(original.receiptData).equals(receipt.buffer)
          ) {
            throw new ConflictException('شناسهٔ رسید با اطلاعات دیگری ثبت شده است.');
          }
          return {
            attemptId: original.id,
            orderId: order.id,
            orderNumber: order.orderNumber,
            status: original.status,
            receiptUploadedAt: original.receiptUploadedAt,
            alreadySubmitted: true,
          };
        }
        if (order.channel === OrderChannel.WEBSITE && !websiteBalance) {
          throw new ConflictException('سفارش سایت در انتظار دریافت مابه‌التفاوت نیست.');
        }
        const bank = await transaction.financeAccount.findFirst({
          where: {
            id: intake.accountId,
            kind: 'BANK',
            isActive: true,
            bankId: intake.accountId,
            bank: { archivedAt: null },
          },
          select: { id: true },
        });
        if (!bank) {
          if (intake.fieldErrors)
            throw socialOrderFieldErrors({ 'receipt.accountId': 'حساب بانکی مقصد فعال نیست.' });
          throw new BadRequestException('حساب بانکی مقصد فعال نیست.');
        }
      }
      const settledExtra =
        !websiteBalance && intake?.allowExcess === true && this.isSettledOrder(order.status);
      if (order.status !== OrderStatus.PENDING_PAYMENT && !settledExtra) {
        throw new ConflictException('Order is not awaiting payment.');
      }
      if (order.reservationExpiresAt <= new Date() && !intake?.allowExcess) {
        throw new ConflictException('Order inventory reservation has expired.');
      }

      const payment = await transaction.payment.upsert({
        where: { orderId: order.id },
        update: {},
        create: {
          orderId: order.id,
          amountToman: order.grandTotalToman,
        },
      });

      if (payment.amountToman !== order.grandTotalToman) {
        throw new ConflictException('Order and payment amounts do not match.');
      }

      const existingForOrder = await transaction.paymentAttempt.findFirst({
        where: {
          paymentId: payment.id,
          provider: CARD_TO_CARD_PROVIDER,
          status: {
            in: websiteCustomer
              ? [PaymentAttemptStatus.AWAITING_REVIEW, PaymentAttemptStatus.VERIFIED]
              : [PaymentAttemptStatus.AWAITING_REVIEW],
          },
        },
        orderBy: { createdAt: 'desc' },
      });

      if (existingForOrder) {
        if (intake) throw new ConflictException('رسید دیگری برای این سفارش در انتظار بررسی است.');
        return {
          attemptId: existingForOrder.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: existingForOrder.status,
          receiptUploadedAt: existingForOrder.receiptUploadedAt,
          alreadySubmitted: true,
        };
      }

      if (websiteCustomer) {
        const activeAccount = await transaction.cardToCardAccount.findFirst({
          where: {
            isActive: true,
            isCheckoutCard: true,
            archivedAt: null,
            cardNumber: { not: null },
            ibanNumber: { not: null },
          },
          select: { id: true },
        });
        if (!activeAccount) {
          throw new ConflictException('Card-to-card payment is not available.');
        }
      }

      if (
        payment.status !== PaymentStatus.PENDING &&
        !(
          settledExtra &&
          (payment.status === PaymentStatus.PAID ||
            payment.status === PaymentStatus.PARTIALLY_REFUNDED)
        )
      ) {
        throw new ConflictException('Payment is not awaiting a new receipt.');
      }

      const existingKey = await transaction.paymentAttempt.findUnique({
        where: { idempotencyKey },
      });

      if (existingKey) {
        if (
          existingKey.paymentId !== payment.id ||
          existingKey.provider !== CARD_TO_CARD_PROVIDER
        ) {
          throw new ConflictException('Idempotency key is already in use.');
        }

        return {
          attemptId: existingKey.id,
          orderId: order.id,
          orderNumber: order.orderNumber,
          status: existingKey.status,
          receiptUploadedAt: existingKey.receiptUploadedAt,
          alreadySubmitted: true,
        };
      }

      if (maintenance) this.maintenance?.requireAllowed(maintenance, 'newPaymentsPaused');
      const cashHeld = websiteBalance
        ? (await orderCashReceived(transaction, payment.id)) - payment.refundAllocatedToman
        : websiteCustomer
          ? 0
          : await this.confirmedSocialReceipts(transaction, payment.id);
      const remaining = payment.amountToman - cashHeld;
      if (
        !settledExtra &&
        order.reservationExpiresAt <= new Date() &&
        remaining === payment.amountToman
      ) {
        throw new ConflictException('Order inventory reservation has expired.');
      }
      const amountToman = intake?.amountToman ?? remaining;
      if (websiteBalance && (remaining <= 0 || amountToman !== remaining)) {
        throw new BadRequestException('مبلغ رسید باید دقیقاً برابر ماندهٔ سفارش سایت باشد.');
      }
      if (
        !websiteCustomer &&
        (amountToman <= 0 ||
          (!intake?.allowExcess && amountToman > remaining) ||
          !isNonNegativeTomanInt(payment.amountToman - remaining + amountToman))
      ) {
        throw new BadRequestException('مبلغ رسید باید مثبت و در محدودهٔ ماندهٔ سفارش باشد.');
      }
      if (!settledExtra && !websiteBalance) await this.prepareOrderFunding(transaction, order);
      await transaction.paymentAttempt.updateMany({
        where: {
          paymentId: payment.id,
          provider: { not: CARD_TO_CARD_PROVIDER },
          status: {
            in: [PaymentAttemptStatus.CREATED, PaymentAttemptStatus.REDIRECTED],
          },
        },
        data: {
          status: PaymentAttemptStatus.FAILED,
          failureCode: 'PAYMENT_METHOD_CHANGED',
          failureMessage: 'Payment method changed to card-to-card.',
        },
      });

      const uploadedAt = new Date();
      const attempt = await transaction.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          idempotencyKey,
          provider: CARD_TO_CARD_PROVIDER,
          status: PaymentAttemptStatus.AWAITING_REVIEW,
          amountToman,
          receiptAccountId: intake?.accountId,
          receiptData: Uint8Array.from(receipt.buffer),
          receiptMimeType: receipt.mimeType,
          receiptOriginalName: receipt.originalName,
          receiptSizeBytes: receipt.size,
          receiptUploadedAt: uploadedAt,
        },
      });

      if (!settledExtra) {
        const paymentAwaitingReview = await transaction.payment.updateMany({
          where: {
            id: payment.id,
            status: PaymentStatus.PENDING,
          },
          data: {
            status: PaymentStatus.AWAITING_REVIEW,
          },
        });

        if (paymentAwaitingReview.count !== 1) {
          throw new ConflictException('Payment state changed during receipt submission.');
        }

        await transaction.order.update({
          where: { id: order.id },
          data: {
            reservationExpiresAt: new Date(uploadedAt.getTime() + RECEIPT_REVIEW_HOLD_MS),
          },
        });
      }

      if (!intake?.silent)
        await this.outbox?.enqueueOrderEvent(transaction, {
          type: NotificationOutboxEventType.PAYMENT_RECEIPT_SUBMITTED,
          orderId: order.id,
          deduplicationKey: `payment-attempt:${attempt.id}:receipt-submitted`,
          payload: {
            paymentAttemptId: attempt.id,
            provider: CARD_TO_CARD_PROVIDER,
          },
        });

      if (order.channel === OrderChannel.WEBSITE) {
        await this.adminOrderOutbox?.enqueueOrder(transaction, order.id);
      }

      return {
        attemptId: attempt.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        status: attempt.status,
        receiptUploadedAt: uploadedAt,
        alreadySubmitted: false,
      };
    };
    return intake?.tx ? store(intake.tx) : this.prisma.$transaction(store);
  }

  async getCardToCardReceipt(attemptId: string, { pendingOnly }: { pendingOnly: boolean }) {
    const attempt = await this.prisma.paymentAttempt.findUnique({
      where: { id: attemptId, ...(pendingOnly ? { status: 'AWAITING_REVIEW' } : {}) },
      select: {
        provider: true,
        receiptData: true,
        receiptMimeType: true,
        receiptOriginalName: true,
      },
    });

    if (
      !attempt ||
      attempt.provider !== CARD_TO_CARD_PROVIDER ||
      !attempt.receiptData ||
      !attempt.receiptMimeType ||
      !attempt.receiptOriginalName
    ) {
      throw new NotFoundException('Payment receipt was not found.');
    }

    return {
      data: Buffer.from(attempt.receiptData),
      mimeType: attempt.receiptMimeType,
      originalName: attempt.receiptOriginalName,
    };
  }

  async getCustomerCardToCardReceipt(userId: string, orderId: string) {
    const attempt = await this.prisma.paymentAttempt.findFirst({
      where: {
        provider: CARD_TO_CARD_PROVIDER,
        receiptData: { not: null },
        payment: {
          order: { id: orderId, ...customerOrderOwnership(userId) },
        },
      },
      orderBy: { receiptUploadedAt: 'desc' },
      select: {
        receiptData: true,
        receiptMimeType: true,
        receiptOriginalName: true,
      },
    });

    if (!attempt?.receiptData || !attempt.receiptMimeType || !attempt.receiptOriginalName) {
      throw new NotFoundException('Payment receipt was not found.');
    }

    return {
      data: Buffer.from(attempt.receiptData),
      mimeType: attempt.receiptMimeType,
      originalName: attempt.receiptOriginalName,
    };
  }

  async confirmCardToCardReceipt(
    attemptId: string,
    actorUserId: string,
    bankEvidence?: CardReceiptEvidence,
    intake?: { tx: Prisma.TransactionClient; imageDigest: string },
  ) {
    if (intake && (!this.paymentAccounting || !bankEvidence)) {
      throw new ConflictException('ثبت مالی رسید سوشال در دسترس نیست.');
    }
    if (this.paymentAccounting && !intake && !bankEvidence?.bankReference) {
      throw new BadRequestException('برای تأیید رسید، شواهد گردش واقعی بانک لازم است.');
    }
    const attempt = await (intake?.tx ?? this.prisma).paymentAttempt.findUnique({
      where: { id: attemptId },
      select: {
        id: true,
        provider: true,
        status: true,
        receiptData: true,
        payment: {
          select: {
            order: {
              select: { orderNumber: true },
            },
          },
        },
      },
    });

    if (!attempt || attempt.provider !== CARD_TO_CARD_PROVIDER || !attempt.receiptData) {
      throw new NotFoundException('Payment receipt was not found.');
    }

    if (attempt.status === PaymentAttemptStatus.VERIFIED) {
      if (bankEvidence)
        await this.paymentAccounting?.checkBankReplay(
          attemptId,
          bankEvidence,
          intake?.tx,
          intake?.imageDigest,
        );
      return { success: true, alreadyVerified: true };
    }

    if (attempt.status !== PaymentAttemptStatus.AWAITING_REVIEW) {
      throw new ConflictException('Payment receipt is not awaiting review.');
    }

    const referenceId =
      `CARD-${attempt.payment.order.orderNumber}-` + attempt.id.slice(0, 8).toUpperCase();

    return this.finalizeVerifiedPayment(
      attempt.id,
      null,
      referenceId,
      undefined,
      actorUserId,
      undefined,
      bankEvidence,
      intake,
    );
  }

  async rejectCardToCardReceipt(attemptId: string, actorUserId: string, reason: string) {
    const rejectionReason = reason.trim().replace(/\s+/g, ' ');
    if (rejectionReason.length < 3 || rejectionReason.length > 200) {
      throw new BadRequestException(
        'Receipt rejection reason must be between 3 and 200 characters.',
      );
    }

    return this.prisma.$transaction(async (transaction) => {
      const readAttempt = () =>
        transaction.paymentAttempt.findUnique({
          where: { id: attemptId },
          select: {
            id: true,
            provider: true,
            status: true,
            receiptData: true,
            failureCode: true,
            paymentId: true,
            payment: {
              select: {
                status: true,
                orderId: true,
                order: {
                  select: {
                    id: true,
                    userId: true,
                    status: true,
                    channel: true,
                    manualBalanceRequired: true,
                    campaignQuotaRestricted: true,
                    walletAppliedToman: true,
                    referralCheckoutAttributionId: true,
                  },
                },
              },
            },
          },
        });

      let attempt = await readAttempt();
      if (
        attempt &&
        (isSocialOrderChannel(attempt.payment.order.channel) ||
          attempt.payment.order.manualBalanceRequired ||
          attempt.payment.order.campaignQuotaRestricted ||
          attempt.payment.order.walletAppliedToman ||
          attempt.payment.order.referralCheckoutAttributionId)
      ) {
        await lockOrderRowForUpdate(transaction, attempt.payment.orderId);
        attempt = await readAttempt();
      }

      if (!attempt || attempt.provider !== CARD_TO_CARD_PROVIDER || !attempt.receiptData) {
        throw new NotFoundException('Payment receipt was not found.');
      }
      if (
        attempt.status === PaymentAttemptStatus.FAILED &&
        attempt.failureCode === 'CARD_TO_CARD_RECEIPT_REJECTED'
      ) {
        return { success: true, alreadyRejected: true };
      }
      const settledExtra =
        isSocialOrderChannel(attempt.payment.order.channel) &&
        this.isSettledOrder(attempt.payment.order.status) &&
        (attempt.payment.status === PaymentStatus.PAID ||
          attempt.payment.status === PaymentStatus.PARTIALLY_REFUNDED);
      if (
        attempt.status !== PaymentAttemptStatus.AWAITING_REVIEW ||
        (!settledExtra &&
          (attempt.payment.status !== PaymentStatus.AWAITING_REVIEW ||
            attempt.payment.order.status !== OrderStatus.PENDING_PAYMENT))
      ) {
        throw new ConflictException('Payment receipt is not awaiting review.');
      }

      const rejectedAttempt = await transaction.paymentAttempt.updateMany({
        where: {
          id: attempt.id,
          status: PaymentAttemptStatus.AWAITING_REVIEW,
        },
        data: {
          status: PaymentAttemptStatus.FAILED,
          failureCode: 'CARD_TO_CARD_RECEIPT_REJECTED',
          failureMessage: rejectionReason,
          receiptRejectedAt: new Date(),
        },
      });
      if (rejectedAttempt.count !== 1) {
        throw new ConflictException('Payment receipt state changed during rejection.');
      }

      if (!settledExtra) {
        const reopenedPayment = await transaction.payment.updateMany({
          where: {
            id: attempt.paymentId,
            status: PaymentStatus.AWAITING_REVIEW,
          },
          data: {
            status: PaymentStatus.PENDING,
          },
        });
        if (reopenedPayment.count !== 1) {
          throw new ConflictException('Payment state changed during receipt rejection.');
        }

        if (!attempt.payment.order.manualBalanceRequired) {
          if (attempt.payment.order.campaignQuotaRestricted)
            await releaseQuotaAfterFailedAttempt(transaction, attempt.payment.orderId);
          await this.walletCheckout?.releaseAfterFailure(transaction, attempt.payment.order);
          await releaseReferralCheckoutAfterFailure(transaction, attempt.payment.order);
        }
      }

      await this.outbox?.enqueueOrderEvent(transaction, {
        type: NotificationOutboxEventType.PAYMENT_RECEIPT_REJECTED,
        orderId: attempt.payment.orderId,
        deduplicationKey: `payment-attempt:${attempt.id}:receipt-rejected`,
        payload: {
          paymentAttemptId: attempt.id,
          reason: rejectionReason,
          rejectedByUserId: actorUserId,
        },
      });

      return { success: true, alreadyRejected: false };
    });
  }

  async getOrderPayment(userId: string, orderId: string) {
    const payment = await this.prisma.payment.findFirst({
      where: {
        orderId,
        order: customerOrderOwnership(userId),
      },
      select: {
        id: true,
        orderId: true,
        status: true,
        amountToman: true,
        refundedAmountToman: true,
        paidAt: true,
        createdAt: true,
        updatedAt: true,
        attempts: {
          orderBy: {
            createdAt: 'desc',
          },
          select: {
            id: true,
            provider: true,
            status: true,
            amountToman: true,
            providerReference: true,
            verifiedAt: true,
            createdAt: true,
          },
        },
        refunds: {
          orderBy: {
            createdAt: 'desc',
          },
          select: {
            id: true,
            status: true,
            amountToman: true,
            confirmedAt: true,
            cancelledAt: true,
            createdAt: true,
          },
        },
      },
    });

    if (!payment) {
      throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment was not found.');
    }

    return payment;
  }

  private async createOrLoadAttempt(
    userId: string,
    orderId: string,
    idempotencyKey: string,
    provider: string,
    resumeExisting = false,
  ): Promise<InitiationContext> {
    return this.prisma.$transaction(async (transaction) => {
      const maintenance = await this.maintenance?.enter(transaction);
      await lockOrderRowForUpdate(transaction, orderId);

      const order = await transaction.order.findFirst({
        where: {
          id: orderId,
          userId,
          channel: OrderChannel.WEBSITE,
        },
        select: {
          id: true,
          orderNumber: true,
          status: true,
          grandTotalToman: true,
          reservationExpiresAt: true,
          manualBalanceRequired: true,
          createdAt: true,
          campaignQuotaRestricted: true,
          walletAppliedToman: true,
          referralCheckoutAttributionId: true,
          referralCheckoutExpiresAt: true,
          userId: true,
        },
      });

      if (!order) {
        throw new DomainException(ErrorCode.ORDER_NOT_FOUND, 'Order was not found.');
      }

      if (order.manualBalanceRequired) {
        throw new ConflictException('مابه‌التفاوت این سفارش از طریق پشتیبانی ثبت می‌شود.');
      }

      if (order.status === OrderStatus.PAID) {
        const paidAttempt = await transaction.paymentAttempt.findFirst({
          where: {
            payment: {
              orderId: order.id,
            },
            status: PaymentAttemptStatus.VERIFIED,
          },
          orderBy: {
            verifiedAt: 'desc',
          },
        });

        if (paidAttempt) {
          return {
            attemptId: paidAttempt.id,
            orderNumber: order.orderNumber,
            amountToman: paidAttempt.amountToman,
            authority: paidAttempt.authority,
            paymentUrl: paidAttempt.paymentUrl,
            status: paidAttempt.status,
            provider: paidAttempt.provider ?? provider,
            isNew: false,
          };
        }

        throw new DomainException(ErrorCode.PAYMENT_ALREADY_CONFIRMED, 'Order is already paid.');
      }

      if (order.status !== OrderStatus.PENDING_PAYMENT) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Order is not payable.');
      }

      if (order.reservationExpiresAt <= new Date()) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Order inventory reservation has expired.',
        );
      }

      const payment = await transaction.payment.upsert({
        where: {
          orderId: order.id,
        },
        update: {},
        create: {
          orderId: order.id,
          amountToman: order.grandTotalToman,
        },
      });

      if (payment.amountToman !== order.grandTotalToman) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Order total no longer matches payment amount.',
        );
      }

      if (payment.status !== PaymentStatus.PENDING) {
        throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Payment is not awaiting initiation.');
      }

      const existing = await transaction.paymentAttempt.findUnique({
        where: {
          idempotencyKey,
        },
      });

      if (existing) {
        if (
          existing.paymentId !== payment.id ||
          (existing.provider && existing.provider !== provider)
        ) {
          throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Idempotency key is already in use.');
        }

        return {
          attemptId: existing.id,
          orderNumber: order.orderNumber,
          amountToman: existing.amountToman,
          authority: existing.authority,
          paymentUrl: existing.paymentUrl,
          status: existing.status,
          provider: existing.provider ?? provider,
          isNew: false,
        };
      }

      if (resumeExisting) {
        const open = await transaction.paymentAttempt.findFirst({
          where: {
            paymentId: payment.id,
            status: {
              in: [
                PaymentAttemptStatus.CREATED,
                PaymentAttemptStatus.REDIRECTED,
                PaymentAttemptStatus.RECONCILIATION_REQUIRED,
              ],
            },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        });
        if (open) {
          if (open.amountToman !== payment.amountToman) {
            throw new ConflictException('مبلغ تلاش قبلی نیاز به بررسی دارد.');
          }
          return {
            attemptId: open.id,
            orderNumber: order.orderNumber,
            amountToman: open.amountToman,
            authority: open.authority,
            paymentUrl: open.paymentUrl,
            status: open.status,
            provider: open.provider,
            isNew: false,
          };
        }
      }

      if (maintenance) this.maintenance?.requireAllowed(maintenance, 'newPaymentsPaused');
      const reservationCapAt =
        provider === PAYMENT_GATEWAY_CODES.IRANDARGAH && !hasRestrictedOrderFunding(order)
          ? new Date(+order.createdAt + MAX_STANDARD_ORDER_RESERVATION_MS)
          : undefined;
      if (reservationCapAt && +reservationCapAt < Date.now() + IRANDARGAH_RESERVATION_WINDOW_MS) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'مهلت رزرو برای شروع پرداخت تازه کافی نیست.',
        );
      }

      await this.prepareOrderFunding(transaction, order);
      const attempt = await transaction.paymentAttempt.create({
        data: {
          paymentId: payment.id,
          idempotencyKey,
          provider,
          amountToman: payment.amountToman,
        },
      });

      return {
        attemptId: attempt.id,
        orderNumber: order.orderNumber,
        amountToman: attempt.amountToman,
        authority: attempt.authority,
        paymentUrl: attempt.paymentUrl,
        status: attempt.status,
        provider,
        isNew: true,
        campaignQuotaRestricted: order.campaignQuotaRestricted,
        walletAppliedToman: order.walletAppliedToman,
        referralCheckoutAttributionId: order.referralCheckoutAttributionId,
        reservationCapAt,
      };
    });
  }

  private async prepareOrderFunding(
    tx: Prisma.TransactionClient,
    order: {
      id: string;
      userId: string;
      campaignQuotaRestricted: boolean;
      walletAppliedToman: number;
      referralCheckoutAttributionId?: string | null;
      referralCheckoutExpiresAt?: Date | null;
    },
  ) {
    if (
      ((order.walletAppliedToman || order.referralCheckoutAttributionId) &&
        (await this.walletCheckout?.hasOpenPayment(tx, order.id))) ||
      (order.campaignQuotaRestricted &&
        (await hasV2OfferCommitment(tx, order.id)) &&
        (await hasOpenCampaignFundingAttempt(tx, order.id)))
    ) {
      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'نتیجهٔ تلاش قبلی برای پرداخت هنوز مشخص نشده است.',
      );
    }
    try {
      await assertReferralPayment(tx, order);
      if (order.referralCheckoutExpiresAt && order.referralCheckoutExpiresAt <= new Date()) {
        throw new ConflictException('مهلت استفاده از اعتبار معرفی پایان یافته است.');
      }
    } catch (error) {
      if (error instanceof ConflictException) {
        throw new DomainException(ErrorCode.REFERRAL_CHECKOUT_UNAVAILABLE, error.message);
      }
      throw error;
    }
    if (order.campaignQuotaRestricted) await reacquireCampaignQuota(tx, order.id);
    try {
      await reacquireReferralCheckout(tx, order);
    } catch (error) {
      if (error instanceof ConflictException) {
        throw new DomainException(ErrorCode.REFERRAL_CHECKOUT_UNAVAILABLE, error.message);
      }
      throw error;
    }
    await this.walletCheckout?.reacquire(tx, order);
  }

  private async finalizeVerifiedPayment(
    attemptId: string,
    authority: string | null,
    referenceId: string,
    actualFeeToman?: number,
    actorUserId: string | null = null,
    recovery?: HistoricalRecovery,
    bankEvidence?: CardReceiptEvidence,
    intake?: { tx: Prisma.TransactionClient; imageDigest: string },
  ) {
    const isManualReceipt = authority === null;
    const finalize = async (transaction: Prisma.TransactionClient) => {
      if (recovery?.dryRun) await transaction.$executeRaw`SET TRANSACTION READ ONLY`;
      if (this.paymentAccounting) await transaction.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
      const readAttempt = () =>
        transaction.paymentAttempt.findUnique({
          where: {
            id: attemptId,
          },
          include: {
            payment: {
              include: {
                order: {
                  include: {
                    items: { where: { removedAt: null } },
                  },
                },
              },
            },
          },
        });

      let attempt = await readAttempt();
      if (
        !recovery?.dryRun &&
        attempt &&
        (this.paymentAccounting ||
          attempt.provider === PAYMENT_GATEWAY_CODES.IRANDARGAH ||
          attempt?.payment.order.campaignQuotaRestricted ||
          attempt?.payment.order.walletAppliedToman ||
          attempt?.payment.order.referralCheckoutAttributionId)
      ) {
        await lockOrderRowForUpdate(transaction, attempt.payment.orderId);
        attempt = await readAttempt();
      }

      if (!attempt) {
        throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment attempt was not found.');
      }

      if (!isManualReceipt && attempt.authority !== authority) {
        throw new DomainException(
          ErrorCode.PAYMENT_CALLBACK_INVALID,
          'Payment authority does not match.',
        );
      }

      const order = attempt.payment.order;
      const isSocial = isSocialOrderChannel(order.channel);
      if (intake && !isSocial) {
        throw new ConflictException('ثبت مستقیم رسید فقط برای سفارش سوشال مجاز است.');
      }
      const recordCardReceipt = (
        receipt: Parameters<PaymentAccountingService['confirmBank']>[1],
      ) => {
        if (!bankEvidence) return;
        if (intake)
          return this.paymentAccounting?.confirmSocialIntake(
            transaction,
            receipt,
            bankEvidence,
            intake.imageDigest,
          );
        if (bankEvidence.bankReference)
          return this.paymentAccounting?.confirmBank(transaction, receipt, {
            ...bankEvidence,
            bankReference: bankEvidence.bankReference,
          });
      };
      const websiteBalance = order.channel === OrderChannel.WEBSITE && order.manualBalanceRequired;
      if (!isManualReceipt && isSocial) {
        throw new DomainException(
          ErrorCode.PAYMENT_CALLBACK_INVALID,
          'Social orders use bank receipts.',
        );
      }

      if (recovery) {
        const reconciliation = await transaction.paymentReconciliation.findUnique({
          where: { id: recovery.reconciliationId },
        });
        if (
          !reconciliation ||
          reconciliation.duplicateReceipt ||
          reconciliation.paymentAttemptId !== attempt.id ||
          reconciliation.provider !== attempt.provider ||
          reconciliation.providerReference !== referenceId ||
          attempt.providerReference !== referenceId ||
          attempt.amountToman !== recovery.amountToman ||
          reconciliation.amountToman !== recovery.amountToman ||
          !attempt.verifiedAt
        ) {
          throw new ConflictException('شواهد مغایرت در زمان بازیابی تغییر کرده است.');
        }
        if (
          reconciliation.status === PaymentReconciliationStatus.RESOLVED &&
          reconciliation.resolution === PaymentReconciliationResolution.ORDER_RECOVERED &&
          attempt.status === PaymentAttemptStatus.VERIFIED
        ) {
          return { success: true, alreadyVerified: true, orderId: order.id };
        }
        if (
          reconciliation.status !== PaymentReconciliationStatus.OPEN ||
          reconciliation.detectedOrderStatus !== OrderStatus.EXPIRED ||
          reconciliation.resolution !== null ||
          order.paidAt ||
          attempt.payment.paidAt ||
          attempt.initiationRecoveryResolution === 'GATEWAY_EXPIRED'
        ) {
          throw new ConflictException('وضعیت فعلی مغایرت اجازهٔ بازیابی سفارش را نمی‌دهد.');
        }
      }

      if (attempt.status === PaymentAttemptStatus.VERIFIED) {
        if (recovery) throw new ConflictException('این تلاش قبلاً تعیین تکلیف شده است.');
        if (bankEvidence) {
          await this.paymentAccounting?.checkBankReplay(
            attemptId,
            bankEvidence,
            transaction,
            intake?.imageDigest,
          );
        }
        return {
          success: true,
          alreadyVerified: true,
          orderId: order.id,
          referenceId: attempt.providerReference ?? referenceId,
        };
      }

      const expectedStatus = isManualReceipt
        ? PaymentAttemptStatus.AWAITING_REVIEW
        : recovery
          ? PaymentAttemptStatus.RECONCILIATION_REQUIRED
          : PaymentAttemptStatus.REDIRECTED;

      if (
        isManualReceipt &&
        (attempt.provider !== CARD_TO_CARD_PROVIDER ||
          !attempt.receiptData ||
          !attempt.receiptUploadedAt)
      ) {
        throw new ConflictException('Card-to-card receipt metadata is incomplete.');
      }

      const verifiedAfterFailure =
        !isManualReceipt &&
        attempt.provider === PAYMENT_GATEWAY_CODES.IRANDARGAH &&
        attempt.status === PaymentAttemptStatus.FAILED &&
        attempt.initiationRecoveryResolution !== 'GATEWAY_EXPIRED' &&
        !order.campaignQuotaRestricted &&
        !order.walletAppliedToman &&
        !order.referralCheckoutAttributionId;

      if (attempt.status !== expectedStatus && (!verifiedAfterFailure || recovery)) {
        if (isManualReceipt || recovery) {
          throw new ConflictException(`Payment attempt reached ${attempt.status}.`);
        }
        return this.recordPaymentReconciliationInTransaction(
          transaction,
          attempt.id,
          referenceId,
          `Gateway verification completed after payment attempt reached ${attempt.status}.`,
          actualFeeToman,
        );
      }

      if (
        isSocial &&
        isManualReceipt &&
        this.isSettledOrder(order.status) &&
        attempt.receiptAccountId &&
        (attempt.payment.status === PaymentStatus.PAID ||
          attempt.payment.status === PaymentStatus.PARTIALLY_REFUNDED)
      ) {
        if (
          !this.paymentAccounting ||
          !actorUserId ||
          !bankEvidence ||
          attempt.receiptAccountId !== bankEvidence.accountId.toLowerCase()
        ) {
          throw new ConflictException(
            'تأیید دریافت اضافه به مرجع بانکی مطابق حساب مقصد نیاز دارد.',
          );
        }
        const current = await this.confirmedSocialReceipts(transaction, attempt.paymentId);
        if (!isNonNegativeTomanInt(current + attempt.amountToman) || attempt.amountToman <= 0) {
          throw new ConflictException('مبلغ دریافتی از سقف قابل ثبت خارج است.');
        }
        const verifiedAt = new Date();
        await recordCardReceipt({
          attemptId,
          orderId: order.id,
          amountToman: attempt.amountToman,
          effectiveAt: verifiedAt,
          actorId: actorUserId,
        });
        await transaction.paymentAttempt.update({
          where: { id: attemptId, status: PaymentAttemptStatus.AWAITING_REVIEW },
          data: {
            status: PaymentAttemptStatus.VERIFIED,
            verifiedAt,
            providerReference: referenceId,
            receiptVerifiedAt: verifiedAt,
            receiptVerifiedByUserId: actorUserId,
          },
        });
        await enqueueOrderRefund(transaction, {
          orderId: order.id,
          key: `receipt-excess:${attemptId}`,
          retainedToman: Math.max(0, current - attempt.payment.refundAllocatedToman),
          actorUserId,
          note: 'اضافه‌دریافت تأییدشده',
        });
        await this.outbox?.enqueueOrderEvent(transaction, {
          type: NotificationOutboxEventType.PAYMENT_VERIFIED,
          orderId: order.id,
          deduplicationKey: `payment-attempt:${attemptId}:excess-verified`,
        });
        return { success: true, alreadyVerified: false, orderId: order.id, referenceId };
      }

      const restoreExpiredOrder =
        !isManualReceipt &&
        order.status === OrderStatus.EXPIRED &&
        attempt.provider === PAYMENT_GATEWAY_CODES.IRANDARGAH &&
        (recovery
          ? attempt.payment.status === PaymentStatus.RECONCILIATION_REQUIRED
          : (Boolean(attempt.nextGatewayInquiryAt) || attempt.gatewayInquiryCount > 0) &&
            attempt.payment.status === PaymentStatus.CANCELLED) &&
        !attempt.payment.refundedAmountToman &&
        !attempt.payment.refundAllocatedToman &&
        !order.campaignQuotaRestricted &&
        !order.walletAppliedToman &&
        !order.referralCheckoutAttributionId &&
        order.items.length > 0 &&
        order.items.every((item) => !item.supplierIdSnapshot && !item.platingType);

      if (recovery && !restoreExpiredOrder) {
        throw new ConflictException(
          'ترکیب سفارش، تأمین، اعتبار یا وضعیت مالی نیاز به بررسی جداگانه دارد.',
        );
      }

      if (order.status !== OrderStatus.PENDING_PAYMENT && !restoreExpiredOrder) {
        if (isManualReceipt) {
          throw new ConflictException(`Order reached ${order.status}.`);
        }
        return this.recordPaymentReconciliationInTransaction(
          transaction,
          attempt.id,
          referenceId,
          `Gateway verified payment after order reached ${order.status}.`,
          actualFeeToman,
        );
      }

      const expectedPaymentStatus = recovery
        ? PaymentStatus.RECONCILIATION_REQUIRED
        : isManualReceipt
          ? PaymentStatus.AWAITING_REVIEW
          : restoreExpiredOrder
            ? PaymentStatus.CANCELLED
            : PaymentStatus.PENDING;

      if (attempt.payment.status !== expectedPaymentStatus) {
        if (isManualReceipt || recovery) {
          throw new ConflictException(`Payment reached ${attempt.payment.status}.`);
        }
        return this.recordPaymentReconciliationInTransaction(
          transaction,
          attempt.id,
          referenceId,
          `Gateway verified payment while payment aggregate was ${attempt.payment.status}.`,
          actualFeeToman,
        );
      }

      if (
        !websiteBalance &&
        order.campaignQuotaRestricted &&
        (await hasV2OfferCommitment(transaction, order.id))
      ) {
        const released = await transaction.campaignOfferCommitment.findFirst({
          where: { orderId: order.id, state: 'RELEASED' },
          select: { orderId: true },
        });
        if (order.reservationExpiresAt <= new Date() || released) {
          if (isManualReceipt || recovery)
            throw new ConflictException(
              'مهلت رزرو تخفیف گذشته است. نتیجهٔ پرداخت نیاز به بررسی دارد.',
            );
          return this.recordPaymentReconciliationInTransaction(
            transaction,
            attempt.id,
            referenceId,
            'Gateway verified payment after the offer reservation expired or was released.',
            actualFeeToman,
          );
        }
      }

      const priorWebsiteCash = websiteBalance
        ? await orderCashReceived(transaction, attempt.paymentId)
        : 0;
      const remaining =
        attempt.payment.amountToman -
        (websiteBalance
          ? priorWebsiteCash - attempt.payment.refundAllocatedToman
          : isSocial && isManualReceipt
            ? await this.confirmedSocialReceipts(transaction, attempt.paymentId)
            : 0);
      if (
        websiteBalance &&
        (!isManualReceipt ||
          !this.paymentAccounting ||
          !actorUserId ||
          !bankEvidence ||
          !attempt.receiptAccountId ||
          remaining <= 0 ||
          !isNonNegativeTomanInt(priorWebsiteCash + attempt.amountToman))
      ) {
        throw new ConflictException('تأیید مابه‌التفاوت به شاهد بانکی و تأییدکننده نیاز دارد.');
      }
      const socialReceived =
        isSocial && isManualReceipt
          ? attempt.payment.amountToman - remaining + attempt.amountToman
          : undefined;
      const isDeposit = isSocial && isManualReceipt && attempt.amountToman < remaining;
      if (
        (isSocial && isManualReceipt
          ? attempt.amountToman <= 0 || !isNonNegativeTomanInt(socialReceived!)
          : attempt.amountToman !== remaining) ||
        attempt.payment.amountToman !== order.grandTotalToman
      ) {
        if (isManualReceipt || recovery) {
          throw new ConflictException('Payment amount snapshots do not match.');
        }
        return this.recordPaymentReconciliationInTransaction(
          transaction,
          attempt.id,
          referenceId,
          'Verified payment amount snapshots do not match the Payment and Order totals.',
          actualFeeToman,
        );
      }

      if (restoreExpiredOrder) {
        const newerOrder = await transaction.order.findFirst({
          where: {
            userId: order.userId,
            createdAt: { gt: order.createdAt },
            status: { notIn: [OrderStatus.EXPIRED, OrderStatus.CANCELLED] },
          },
          select: { id: true },
        });
        if (newerOrder) {
          if (recovery) throw new ConflictException('برای همین مشتری سفارش جدیدتری وجود دارد.');
          return this.recordPaymentReconciliationInTransaction(
            transaction,
            attempt.id,
            referenceId,
            'Gateway verified payment after expiration and a newer order requires review.',
            actualFeeToman,
          );
        }
      }

      if (recovery) {
        const otherPayment = await transaction.paymentAttempt.findFirst({
          where: {
            id: { not: attempt.id },
            OR: [
              { provider: attempt.provider, providerReference: referenceId },
              { paymentId: attempt.paymentId, verifiedAt: { not: null } },
            ],
          },
          select: { id: true },
        });
        const refund = await transaction.paymentRefund.findFirst({
          where: {
            paymentId: attempt.paymentId,
            status: { in: [PaymentRefundStatus.PENDING, PaymentRefundStatus.CONFIRMED] },
          },
          select: { id: true },
        });
        if (otherPayment || refund) {
          throw new ConflictException(
            'تلاش تأییدشدهٔ دیگر یا سابقهٔ استرداد برای این پرداخت وجود دارد.',
          );
        }
        if (recovery.dryRun) {
          const inventory = await this.planInventory(
            transaction,
            order.warehouseId,
            order.id,
            order.items,
            true,
            true,
          );
          const dedicated = order.items.some(({ stockSource }) => stockSource === 'DEDICATED')
            ? await dedicateLatePayment(transaction, order.id, actorUserId, true)
            : [];
          const stock = new Map(
            inventory.map(({ inventory, quantity, variantId }) => [
              variantId,
              { variantId, required: quantity, available: inventory.onHand - inventory.reserved },
            ]),
          );
          const measured = new Map<
            string,
            { variantId: string; required: number; available: number }
          >();
          for (const row of dedicated) {
            const variantId = row.lot.inventory.variantId;
            const value = measured.get(variantId) ?? { variantId, required: 0, available: 0 };
            value.required += row.quantity;
            measured.set(variantId, value);
          }
          const counted = new Set<string>();
          for (const row of dedicated) {
            if (counted.has(row.lotId)) continue;
            counted.add(row.lotId);
            measured.get(row.lot.inventory.variantId)!.available +=
              row.lot.quantity - row.lot.reserved;
          }
          for (const [variantId, value] of measured) {
            const previous = stock.get(variantId);
            stock.set(variantId, {
              variantId,
              required: value.required + (previous?.required ?? 0),
              available: value.available + (previous?.available ?? 0),
            });
          }
          return {
            success: true,
            dryRun: true,
            orderId: order.id,
            orderNumber: order.orderNumber,
            amountToman: attempt.amountToman,
            currentOrderStatus: order.status,
            currentPaymentStatus: attempt.payment.status,
            verifiedAt: attempt.verifiedAt,
            stock: [...stock.values()],
          };
        }
      }

      if (
        (isSocial || websiteBalance) &&
        isManualReceipt &&
        attempt.receiptAccountId &&
        attempt.receiptAccountId.toLowerCase() !== bankEvidence?.accountId.toLowerCase()
      ) {
        throw new ConflictException('حساب بانکی تأییدشده با مقصد ثبت‌شدهٔ رسید یکسان نیست.');
      }
      if (isDeposit) {
        if (!this.paymentAccounting || !bankEvidence || !actorUserId) {
          throw new BadRequestException(
            'برای تأیید بیعانه، مرجع واقعی بانک و تأییدکننده لازم است.',
          );
        }
        const verifiedAt = new Date();
        await recordCardReceipt({
          attemptId,
          orderId: order.id,
          amountToman: attempt.amountToman,
          actorId: actorUserId,
          effectiveAt: verifiedAt,
        });
        await transaction.paymentAttempt.update({
          where: { id: attemptId, status: PaymentAttemptStatus.AWAITING_REVIEW },
          data: {
            status: PaymentAttemptStatus.VERIFIED,
            providerReference: referenceId,
            verifiedAt,
            receiptVerifiedAt: verifiedAt,
            receiptVerifiedByUserId: actorUserId,
          },
        });
        await transaction.payment.update({
          where: { id: attempt.paymentId, status: PaymentStatus.AWAITING_REVIEW },
          data: { status: PaymentStatus.PENDING, verifiedReceivedToman: socialReceived },
        });
        if (!intake)
          await this.outbox?.enqueueOrderEvent(transaction, {
            type: NotificationOutboxEventType.SOCIAL_ORDER_REGISTERED,
            orderId: order.id,
            deduplicationKey: `payment-attempt:${attemptId}:deposit-verified`,
            payload: {
              depositOnly: true,
              receivedToman: attempt.payment.amountToman - remaining + attempt.amountToman,
              balanceToman: remaining - attempt.amountToman,
            },
          });
        return { success: true, alreadyVerified: false, orderId: order.id, referenceId };
      }

      await assertReferralPayment(transaction, order);
      const paidAt = recovery ? attempt.verifiedAt! : new Date();
      const paidStatus = intake ? OrderStatus.PROCESSING : OrderStatus.PAID;
      const claimed = await transaction.order.updateMany({
        where: {
          id: order.id,
          status: order.status,
        },
        data: {
          status: paidStatus,
          manualBalanceRequired: websiteBalance ? false : undefined,
          paidAt,
        },
      });

      if (claimed.count !== 1) {
        if (isManualReceipt || recovery) {
          throw new ConflictException('Order status changed during receipt confirmation.');
        }
        return this.recordPaymentReconciliationInTransaction(
          transaction,
          attempt.id,
          referenceId,
          'Order status changed during payment verification.',
          actualFeeToman,
        );
      }

      if (!websiteBalance) {
        if (order.campaignQuotaRestricted) await captureCampaignQuota(transaction, order.id);
        await this.walletCheckout?.capture(transaction, order);
      }
      await this.commitInventory(
        transaction,
        order.warehouseId,
        order.id,
        order.items,
        restoreExpiredOrder,
        recovery ? actorUserId : null,
      );

      await transaction.orderStatusHistory.create({
        data: {
          orderId: order.id,
          actorUserId: recovery || intake ? actorUserId : null,
          fromStatus: order.status,
          toStatus: paidStatus,
          reason: intake
            ? 'ثبت رسید تأییدشده و شروع آماده‌سازی سفارش سوشال'
            : isManualReceipt
              ? 'Card-to-card receipt approved'
              : restoreExpiredOrder
                ? 'Late payment verified and available inventory secured'
                : 'Payment verified',
        },
      });

      const attemptFinalized = await transaction.paymentAttempt.updateMany({
        where: {
          id: attempt.id,
          status: attempt.status,
        },
        data: {
          status: PaymentAttemptStatus.VERIFIED,
          providerReference: referenceId,
          verifiedAt: paidAt,
          failureCode: null,
          failureMessage: null,
          receiptVerifiedAt: isManualReceipt ? paidAt : undefined,
          receiptVerifiedByUserId: isManualReceipt ? actorUserId : undefined,
        },
      });

      if (attemptFinalized.count !== 1) {
        throw new ConflictException('Payment attempt state changed during finalization.');
      }

      const paymentFinalized = await transaction.payment.updateMany({
        where: {
          id: attempt.paymentId,
          status: expectedPaymentStatus,
        },
        data: {
          status: PaymentStatus.PAID,
          paidAt,
          verifiedReceivedToman: websiteBalance
            ? priorWebsiteCash + attempt.amountToman
            : socialReceived,
        },
      });

      if (paymentFinalized.count !== 1) {
        throw new ConflictException('Payment state changed during finalization.');
      }

      if (recovery) {
        const resolved = await transaction.paymentReconciliation.updateMany({
          where: {
            id: recovery.reconciliationId,
            status: PaymentReconciliationStatus.OPEN,
            resolution: null,
          },
          data: {
            status: PaymentReconciliationStatus.RESOLVED,
            resolution: PaymentReconciliationResolution.ORDER_RECOVERED,
            resolvedAt: new Date(),
            resolvedByUserId: actorUserId,
            resolutionNote: recovery.resolutionNote,
          },
        });
        if (resolved.count !== 1)
          throw new ConflictException('مغایرت هم‌زمان تعیین تکلیف شده است.');
      }

      const receipt = {
        attemptId: attempt.id,
        orderId: order.id,
        amountToman: attempt.amountToman,
        effectiveAt: paidAt,
        actorId: actorUserId,
      };
      let verifiedFee = actualFeeToman;
      if (isManualReceipt) {
        await recordCardReceipt(receipt);
      } else {
        const proof = await this.paymentAccounting?.confirmGateway(transaction, {
          ...receipt,
          provider: attempt.provider,
          reference: referenceId,
          feeToman: actualFeeToman,
          unallocated: false,
        });
        verifiedFee = proof?.feeToman ?? actualFeeToman;
      }

      if (socialReceived !== undefined && socialReceived > order.grandTotalToman) {
        if (!actorUserId || !bankEvidence || !this.paymentAccounting) {
          throw new ConflictException('ثبت اضافه‌دریافت به شاهد بانکی و تأییدکننده نیاز دارد.');
        }
        await enqueueOrderRefund(transaction, {
          orderId: order.id,
          key: `receipt-excess:${attemptId}`,
          retainedToman: order.grandTotalToman,
          actorUserId,
          note: 'اضافه‌دریافت تأییدشده',
        });
      }

      await createSupplierPayables(transaction, order.id, order.items);

      if (
        order.items.every(
          (item) =>
            item.unitSupplierPriceToman != null ||
            (!isSocial && item.supplierIdSnapshot == null && item.supplierNameSnapshot == null),
        )
      ) {
        await this.orderFinance?.createSnapshot(transaction, {
          orderId: order.id,
          paidAt,
          merchandiseTotalToman: order.merchandiseTotalToman,
          platingTotalToman: order.platingTotalToman,
          discountTotalToman: order.discountTotalToman,
          shippingTotalToman: order.shippingTotalToman,
          taxTotalToman: order.taxTotalToman,
          grandTotalToman: order.grandTotalToman,
          ...(order.walletAppliedToman ? { walletAppliedToman: order.walletAppliedToman } : {}),
          items: order.items,
        });
      }

      if (verifiedFee !== undefined) {
        await this.orderCosts?.recordActualCost(transaction, {
          orderId: order.id,
          type: OrderCostEntryType.PAYMENT_GATEWAY_FEE,
          amountToman: verifiedFee,
          source: attempt.provider,
          externalReference: referenceId,
          idempotencyKey: `payment-attempt:${attempt.id}:gateway-fee`,
          occurredAt: paidAt,
          description: 'Actual payment gateway fee reported during verification',
        });
      }

      if (!intake)
        await this.outbox?.enqueueOrderEvent(transaction, {
          type: NotificationOutboxEventType.PAYMENT_VERIFIED,
          orderId: order.id,
          deduplicationKey: `order:${order.id}:payment-verified`,
          payload: {
            paymentAttemptId: attempt.id,
            provider: attempt.provider,
            providerReference: referenceId,
          },
        });

      if (!isManualReceipt && order.channel === OrderChannel.WEBSITE) {
        await this.adminOrderOutbox?.enqueueOrder(transaction, order.id);
      }

      return {
        success: true,
        alreadyVerified: false,
        orderId: order.id,
        referenceId,
      };
    };
    return intake ? finalize(intake.tx) : this.prisma.$transaction(finalize);
  }

  async updateSocialOrderDiscount(
    orderId: string,
    actorUserId: string,
    dto: UpdateSocialOrderDiscountDto,
  ): Promise<SocialOrderDiscountResultDto> {
    const reason = dto.reason.trim();
    if (reason.length < 3 || reason.includes('\0')) {
      throw new BadRequestException('دلیل اصلاح تخفیف باید دست‌کم سه نویسهٔ معتبر باشد.');
    }

    return this.prisma.$transaction(async (tx) => {
      await lockOrderRowForUpdate(tx, orderId);
      const order = await tx.order.findUnique({
        where: { id: orderId },
        include: {
          payment: true,
          financeSnapshot: { select: { id: true } },
          items: { where: { removedAt: null } },
        },
      });
      if (!order || !isSocialOrderChannel(order.channel)) {
        throw new NotFoundException('سفارش سوشال پیدا نشد.');
      }
      const { payment } = order;
      if (
        !payment ||
        payment.amountToman !== order.grandTotalToman ||
        payment.refundAllocatedToman ||
        payment.refundedAmountToman
      ) {
        throw new ConflictException('وضعیت پرداخت سفارش به بررسی مالی نیاز دارد.');
      }

      const gross = order.grandTotalToman + order.discountTotalToman;
      if (!isNonNegativeTomanInt(dto.discountToman) || dto.discountToman >= gross) {
        throw new BadRequestException('مبلغ تخفیف باید کمتر از جمع پیش از تخفیف باشد.');
      }
      const receivedToman = await orderCashReceived(tx, payment.id);
      const grandTotalToman = gross - dto.discountToman;
      if (grandTotalToman < receivedToman) {
        throw new ConflictException('مبلغ نهایی پس از تخفیف نباید از دریافتی تأییدشده کمتر باشد.');
      }
      const balanceToman = grandTotalToman - receivedToman;

      if (
        dto.discountToman === order.discountTotalToman &&
        dto.expectedGrandTotalToman + dto.expectedDiscountToman === gross
      ) {
        return {
          status: order.status,
          discountToman: dto.discountToman,
          grandTotalToman,
          receivedToman,
          balanceToman,
        };
      }
      if (
        order.status !== OrderStatus.PENDING_PAYMENT ||
        payment.status !== PaymentStatus.PENDING ||
        order.paidAt ||
        order.financeSnapshot
      ) {
        throw new ConflictException('تخفیف فقط برای سفارش سوشال در انتظار تسویه قابل اصلاح است.');
      }
      if (
        order.grandTotalToman !== dto.expectedGrandTotalToman ||
        order.discountTotalToman !== dto.expectedDiscountToman
      ) {
        throw new ConflictException(
          'مبالغ سفارش تغییر کرده‌اند. جزئیات سفارش را دوباره بارگذاری کنید.',
        );
      }
      const openAttempt = await tx.paymentAttempt.findFirst({
        where: {
          paymentId: payment.id,
          status: { in: ['CREATED', 'REDIRECTED', 'AWAITING_REVIEW', 'RECONCILIATION_REQUIRED'] },
        },
        select: { id: true },
      });
      if (openAttempt)
        throw new ConflictException('ابتدا وضعیت رسید یا تلاش پرداخت باز را مشخص کنید.');
      if (
        payment.verifiedReceivedToman !== null &&
        payment.verifiedReceivedToman !== receivedToman
      ) {
        throw new ConflictException('دریافتی تأییدشده با سوابق پرداخت مطابقت ندارد.');
      }

      const paidAt = balanceToman === 0 ? new Date() : null;
      const status = paidAt ? OrderStatus.PROCESSING : OrderStatus.PENDING_PAYMENT;
      const discountTotalToman = dto.discountToman;
      await tx.order.update({
        where: { id: orderId },
        data: { discountTotalToman, grandTotalToman, status, paidAt },
      });
      await tx.payment.update({
        where: { id: payment.id, status: PaymentStatus.PENDING },
        data: {
          amountToman: grandTotalToman,
          status: paidAt ? PaymentStatus.PAID : PaymentStatus.PENDING,
          paidAt,
          verifiedReceivedToman: receivedToman,
        },
      });
      if (paidAt) {
        await this.commitInventory(tx, order.warehouseId, orderId, order.items, false, actorUserId);
        await tx.orderStatusHistory.create({
          data: { orderId, actorUserId, fromStatus: order.status, toStatus: status, reason },
        });
        await createSupplierPayables(tx, orderId, order.items);
        if (order.items.every((item) => item.unitSupplierPriceToman !== null)) {
          await this.orderFinance?.createSnapshot(tx, {
            ...order,
            orderId,
            paidAt,
            discountTotalToman,
            grandTotalToman,
          });
        }
      }

      return attachHumanAuditEvent(
        { status, discountToman: discountTotalToman, grandTotalToman, receivedToman, balanceToman },
        {
          title: `تخفیف سفارش سوشال ${order.orderNumber} اصلاح شد.`,
          operationType: 'UPDATE',
          entityName: order.orderNumber,
          changes: [
            {
              field: 'discountTotalToman',
              label: 'تخفیف کل',
              before: order.discountTotalToman,
              after: discountTotalToman,
            },
            {
              field: 'grandTotalToman',
              label: 'مبلغ نهایی',
              before: order.grandTotalToman,
              after: grandTotalToman,
            },
            { field: 'reason', label: 'دلیل اصلاح', before: null, after: reason },
          ],
        },
      );
    });
  }

  private isSettledOrder(status: OrderStatus) {
    return (
      status === OrderStatus.PAID ||
      status === OrderStatus.PROCESSING ||
      status === OrderStatus.SHIPPED ||
      status === OrderStatus.DELIVERED
    );
  }

  private async confirmedSocialReceipts(tx: Prisma.TransactionClient, paymentId: string) {
    const amounts = await tx.paymentReceiptProof.aggregate({
      where: { attempt: { paymentId, status: PaymentAttemptStatus.VERIFIED } },
      _sum: { amountToman: true },
    });
    return amounts._sum.amountToman ?? 0;
  }

  private validatePaymentReceipt(file?: PaymentReceiptUpload) {
    if (!file?.buffer?.length) {
      throw new BadRequestException('Payment receipt image is required.');
    }
    if (
      !Number.isSafeInteger(file.size) ||
      file.size <= 0 ||
      file.size > MAX_RECEIPT_SIZE_BYTES ||
      file.size !== file.buffer.length
    ) {
      throw new BadRequestException('Receipt image must be smaller than 10 MB.');
    }

    const detectedMimeType = detectReceiptImageMime(file.buffer);

    if (!detectedMimeType || detectedMimeType !== file.mimetype.toLowerCase()) {
      throw new BadRequestException('Only valid JPEG, PNG, or WebP receipts are accepted.');
    }

    const originalName =
      file.originalname
        .replace(/[\u0000-\u001f\u007f/\\]/g, '')
        .trim()
        .slice(0, 255) || `receipt.${detectedMimeType.split('/')[1]}`;

    return {
      buffer: file.buffer,
      size: file.size,
      mimeType: detectedMimeType,
      originalName,
    };
  }

  private recordPaymentReconciliation(
    attemptId: string,
    referenceId: string,
    reason: string,
    feeToman?: number,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      if (this.paymentAccounting) {
        await transaction.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
        const attempt = await transaction.paymentAttempt.findUnique({
          where: { id: attemptId },
          select: { payment: { select: { orderId: true } } },
        });
        if (attempt) await lockOrderRowForUpdate(transaction, attempt.payment.orderId);
      }
      return this.recordPaymentReconciliationInTransaction(
        transaction,
        attemptId,
        referenceId,
        reason,
        feeToman,
      );
    });
  }

  private async recordPaymentReconciliationInTransaction(
    transaction: Prisma.TransactionClient,
    attemptId: string,
    referenceId: string,
    reason: string,
    feeToman?: number,
  ) {
    const attempt = await transaction.paymentAttempt.findUnique({
      where: {
        id: attemptId,
      },
      include: {
        reconciliation: true,
        payment: {
          include: {
            order: {
              select: {
                id: true,
                status: true,
              },
            },
          },
        },
      },
    });

    if (!attempt) {
      throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment attempt was not found.');
    }

    if (attempt.status === PaymentAttemptStatus.VERIFIED) {
      return {
        success: true,
        alreadyVerified: true,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference ?? referenceId,
      };
    }

    if (
      attempt.reconciliation?.status === PaymentReconciliationStatus.RESOLVED ||
      attempt.status === PaymentAttemptStatus.RECONCILED
    ) {
      return {
        success: true,
        reconciled: true,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference ?? referenceId,
      };
    }

    if (
      attempt.reconciliation?.status === PaymentReconciliationStatus.OPEN &&
      attempt.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED
    ) {
      return {
        success: true,
        reconciliationRequired: true,
        reconciliationId: attempt.reconciliation.id,
        orderId: attempt.payment.orderId,
        referenceId: attempt.providerReference ?? referenceId,
      };
    }

    const preserveSettledPayment =
      attempt.payment.status === PaymentStatus.PAID ||
      attempt.payment.status === PaymentStatus.PARTIALLY_REFUNDED ||
      attempt.payment.status === PaymentStatus.REFUNDED;

    const verifiedAt = attempt.verifiedAt ?? new Date();
    const attemptClaimed = await transaction.paymentAttempt.updateMany({
      where: {
        id: attempt.id,
        status: attempt.status,
      },
      data: {
        status: PaymentAttemptStatus.RECONCILIATION_REQUIRED,
        providerReference: referenceId,
        verifiedAt,
        failureCode: null,
        failureMessage: null,
      },
    });

    if (attemptClaimed.count !== 1) {
      const current = await transaction.paymentAttempt.findUnique({
        where: {
          id: attempt.id,
        },
        include: {
          reconciliation: true,
          payment: {
            include: {
              order: {
                select: {
                  id: true,
                  status: true,
                },
              },
            },
          },
        },
      });

      if (current?.status === PaymentAttemptStatus.VERIFIED) {
        return {
          success: true,
          alreadyVerified: true,
          orderId: current.payment.orderId,
          referenceId: current.providerReference ?? referenceId,
        };
      }

      if (
        current?.reconciliation?.status === PaymentReconciliationStatus.OPEN &&
        current.status === PaymentAttemptStatus.RECONCILIATION_REQUIRED
      ) {
        return {
          success: true,
          reconciliationRequired: true,
          reconciliationId: current.reconciliation.id,
          orderId: current.payment.orderId,
          referenceId: current.providerReference ?? referenceId,
        };
      }

      if (
        current?.reconciliation?.status === PaymentReconciliationStatus.RESOLVED ||
        current?.status === PaymentAttemptStatus.RECONCILED
      ) {
        return {
          success: true,
          reconciled: true,
          orderId: current.payment.orderId,
          referenceId: current.providerReference ?? referenceId,
        };
      }

      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'Payment attempt state changed while recording reconciliation.',
      );
    }

    let duplicateReceipt = false;
    try {
      await this.paymentAccounting?.confirmGateway(transaction, {
        attemptId: attempt.id,
        orderId: attempt.payment.orderId,
        amountToman: attempt.amountToman,
        provider: attempt.provider,
        reference: referenceId,
        feeToman,
        effectiveAt: verifiedAt,
        unallocated: true,
      });
    } catch (error) {
      if (!(error instanceof DuplicatePaymentReceiptException)) throw error;
      duplicateReceipt = true;
      reason = error.message;
    }

    if (!preserveSettledPayment && !duplicateReceipt) {
      const paymentClaimed = await transaction.payment.updateMany({
        where: {
          id: attempt.paymentId,
          status: attempt.payment.status,
        },
        data: {
          status: PaymentStatus.RECONCILIATION_REQUIRED,
        },
      });

      if (paymentClaimed.count !== 1) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment state changed while recording reconciliation.',
        );
      }
    }

    const reconciliation = await transaction.paymentReconciliation.upsert({
      where: {
        paymentAttemptId: attempt.id,
      },
      update: {
        providerReference: referenceId,
        ...(duplicateReceipt ? { duplicateReceipt: true } : {}),
        reason,
      },
      create: {
        paymentAttemptId: attempt.id,
        provider: attempt.provider,
        providerReference: referenceId,
        ...(duplicateReceipt ? { duplicateReceipt: true } : {}),
        amountToman: attempt.amountToman,
        detectedOrderStatus: attempt.payment.order.status,
        reason,
      },
    });

    await this.outbox?.enqueueOrderEvent(transaction, {
      type: NotificationOutboxEventType.PAYMENT_RECONCILIATION_REQUIRED,
      orderId: attempt.payment.orderId,
      deduplicationKey: `payment-attempt:${attempt.id}:reconciliation-required`,
      payload: {
        paymentAttemptId: attempt.id,
        provider: attempt.provider,
        providerReference: referenceId,
      },
    });
    await this.adminOrderOutbox?.enqueuePaymentReconciliation(
      transaction,
      attempt.payment.orderId,
      attempt.id,
    );

    return {
      success: true,
      reconciliationRequired: true,
      reconciliationId: reconciliation.id,
      orderId: attempt.payment.orderId,
      referenceId,
    };
  }

  private conflictMessage(error: ConflictException): string {
    const response = error.getResponse();

    if (typeof response === 'string') {
      return response.slice(0, 500);
    }

    if (typeof response === 'object' && response !== null && 'message' in response) {
      const message = (response as { message?: unknown }).message;

      if (typeof message === 'string') {
        return message.slice(0, 500);
      }

      if (Array.isArray(message)) {
        return message.join('; ').slice(0, 500);
      }
    }

    return 'Payment was verified by the gateway but could not be finalized.';
  }

  private async planInventory(
    transaction: Prisma.TransactionClient,
    warehouseId: string,
    orderId: string,
    items: StockOrderItem[],
    restoreExpiredOrder: boolean,
    dryRun = false,
  ) {
    const quantitiesByVariant = await resolveVariantInventoryRequirements(
      transaction,
      supplierStockItems(items),
      {
        requirePurchasable: restoreExpiredOrder,
        lockProducts: !dryRun,
      },
    );

    const releasedInventory = restoreExpiredOrder
      ? await transaction.inventoryMovement.findMany({
          where: { referenceType: 'ORDER', referenceId: orderId },
          select: { inventoryId: true, type: true, onHandDelta: true, reservedDelta: true },
        })
      : [];
    if (restoreExpiredOrder && releasedInventory.some(({ onHandDelta }) => onHandDelta !== 0)) {
      throw new ConflictException(
        'Late payment order has already changed stock and requires review.',
      );
    }

    const consumedReleaseIds = new Set<string>();
    const plan = [];

    for (const [variantId, quantity] of quantitiesByVariant) {
      const inventory = await transaction.inventory.findUnique({
        where: {
          warehouseId_variantId: {
            warehouseId,
            variantId,
          },
        },
      });

      if (!inventory) throw new ConflictException('Order inventory is no longer available.');
      if (restoreExpiredOrder) {
        const movements = releasedInventory.filter(
          ({ inventoryId }) => inventoryId === inventory.id,
        );
        const reservedDelta = movements.reduce(
          (total, movement) => total + movement.reservedDelta,
          0,
        );
        const released = movements.reduce(
          (total, movement) =>
            movement.type === InventoryMovementType.RELEASE
              ? total - movement.reservedDelta
              : total,
          0,
        );
        if (
          reservedDelta !== 0 ||
          released !== quantity ||
          inventory.onHand - inventory.reserved < quantity
        ) {
          throw new ConflictException(
            'Late payment stock release or availability requires review.',
          );
        }
        consumedReleaseIds.add(inventory.id);
      } else if (inventory.reserved < quantity || inventory.onHand < quantity) {
        throw new ConflictException('Reserved inventory is inconsistent.');
      }
      plan.push({ inventory, quantity, variantId });
    }
    if (
      restoreExpiredOrder &&
      releasedInventory.some(({ inventoryId }) => !consumedReleaseIds.has(inventoryId))
    ) {
      throw new ConflictException('Late payment stock configuration changed and requires review.');
    }
    return plan;
  }

  private async commitInventory(
    transaction: Prisma.TransactionClient,
    warehouseId: string,
    orderId: string,
    items: StockOrderItem[],
    restoreExpiredOrder: boolean,
    actorUserId: string | null,
  ): Promise<void> {
    const plan = await this.planInventory(
      transaction,
      warehouseId,
      orderId,
      items,
      restoreExpiredOrder,
    );
    if (items.some(({ stockSource }) => stockSource === 'DEDICATED')) {
      if (restoreExpiredOrder) await dedicateLatePayment(transaction, orderId, actorUserId);
      else
        await settleDedicatedOrder(
          transaction,
          { id: orderId, type: 'DEDICATED_ORDER', actorId: actorUserId },
          'SALE',
        );
    }
    for (const { inventory, quantity } of plan) {
      const nextOnHand = inventory.onHand - quantity;
      const reservationDelta = restoreExpiredOrder ? 0 : -quantity;
      const nextReserved = inventory.reserved + reservationDelta;
      const updated = await transaction.inventory.updateMany({
        where: {
          id: inventory.id,
          onHand: inventory.onHand,
          reserved: inventory.reserved,
        },
        data: {
          onHand: nextOnHand,
          reserved: nextReserved,
        },
      });

      if (updated.count !== 1) {
        throw new ConflictException('Inventory changed; payment finalization must retry.');
      }

      await transaction.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          actorUserId,
          type: InventoryMovementType.SALE,
          onHandDelta: -quantity,
          reservedDelta: reservationDelta,
          onHandAfter: nextOnHand,
          reservedAfter: nextReserved,
          reason: restoreExpiredOrder ? 'Late payment verified' : 'Payment verified',
          referenceType: 'ORDER',
          referenceId: orderId,
        },
      });
    }
  }

  private assertGatewayInitiationResult(
    result: Awaited<ReturnType<PaymentGateway['initiate']>>,
  ): void {
    this.assertGatewayString(result.authority, 'Payment gateway authority', 255);
    this.assertGatewayString(result.paymentUrl, 'Payment gateway payment URL', 2000);

    let paymentUrl: URL;

    try {
      paymentUrl = new URL(result.paymentUrl);
    } catch {
      throw new BadGatewayException('Payment gateway payment URL is invalid.');
    }

    if (paymentUrl.protocol !== 'https:' && paymentUrl.protocol !== 'http:') {
      throw new BadGatewayException('Payment gateway payment URL is invalid.');
    }
  }

  private assertGatewayVerificationResult(referenceId: string, actualFeeToman?: number): void {
    this.assertGatewayString(referenceId, 'Payment gateway reference ID', 255);

    if (actualFeeToman !== undefined && !isNonNegativeTomanInt(actualFeeToman)) {
      throw new BadGatewayException('Payment gateway actual fee is invalid.');
    }
  }

  private assertGatewayFailureResult(code?: string, message?: string): void {
    if (code !== undefined) {
      this.assertGatewayString(code, 'Payment gateway failure code', 120);
    }

    if (message !== undefined) {
      this.assertGatewayString(message, 'Payment gateway failure message', 500);
    }
  }

  private assertGatewayString(value: string, label: string, maxLength: number): void {
    if (
      typeof value !== 'string' ||
      value.length === 0 ||
      value.length > maxLength ||
      value.trim() !== value
    ) {
      throw new BadGatewayException(`${label} is invalid.`);
    }
  }

  private tomanToRial(amountToman: number): string {
    if (!Number.isSafeInteger(amountToman) || amountToman < 0) {
      throw new DomainException(ErrorCode.PAYMENT_FAILED, 'Payment amount is invalid.');
    }

    return (BigInt(amountToman) * 10n).toString();
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }
}
