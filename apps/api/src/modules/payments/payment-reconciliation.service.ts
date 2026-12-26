import { Injectable, Optional } from '@nestjs/common';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { hasV2OfferCommitment, releaseQuotaAfterFailedAttempt } from '../campaigns/campaign-quota';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import {
  PaymentAttemptStatus,
  PaymentReconciliationResolution,
  PaymentReconciliationStatus,
  PaymentStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { WalletCheckoutService } from '../wallet/wallet-checkout.service';
import type { ListPaymentReconciliationsQueryDto } from './dto/list-payment-reconciliations-query.dto';

@Injectable()
export class PaymentReconciliationService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly walletCheckout?: WalletCheckoutService,
  ) {}

  list({ status, orderId }: ListPaymentReconciliationsQueryDto = {}) {
    return this.prisma.paymentReconciliation.findMany({
      where: {
        ...(status && { status }),
        ...(orderId && { paymentAttempt: { payment: { orderId } } }),
      },
      orderBy: {
        createdAt: 'desc',
      },
      include: {
        paymentAttempt: {
          select: {
            id: true,
            provider: true,
            authority: true,
            providerReference: true,
            amountToman: true,
            status: true,
            verifiedAt: true,
            payment: {
              select: {
                id: true,
                status: true,
                amountToman: true,
                order: {
                  select: {
                    id: true,
                    orderNumber: true,
                    status: true,
                  },
                },
              },
            },
          },
        },
        resolvedBy: {
          select: {
            id: true,
            phone: true,
            firstName: true,
            lastName: true,
          },
        },
      },
    });
  }

  async resolveExternalRefund(
    reconciliationId: string,
    actorUserId: string,
    externalRefundReference: string,
    resolutionNote: string,
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const reconciliation = await transaction.paymentReconciliation.findUnique({
        where: {
          id: reconciliationId,
        },
        include: {
          paymentAttempt: {
            include: {
              payment: { include: { order: { select: { campaignQuotaRestricted: true } } } },
            },
          },
        },
      });

      if (!reconciliation) {
        throw new DomainException(
          ErrorCode.PAYMENT_NOT_FOUND,
          'Payment reconciliation was not found.',
        );
      }

      if (reconciliation.duplicateReceipt) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'این مرجع مربوط به دریافت دیگری است. استرداد از پروندهٔ اصلی پیگیری می‌شود.',
        );
      }

      if (
        reconciliation.provider !== reconciliation.paymentAttempt.provider ||
        reconciliation.providerReference !== reconciliation.paymentAttempt.providerReference ||
        reconciliation.amountToman !== reconciliation.paymentAttempt.amountToman
      ) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment reconciliation snapshot no longer matches the payment attempt.',
        );
      }

      if (reconciliation.status === PaymentReconciliationStatus.RESOLVED) {
        if (reconciliation.resolution === PaymentReconciliationResolution.REFUNDED_EXTERNALLY) {
          if (reconciliation.externalReference === externalRefundReference) {
            return reconciliation;
          }

          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'Payment reconciliation was resolved with a different external refund reference.',
          );
        }

        throw new DomainException(
          ErrorCode.PAYMENT_ALREADY_CONFIRMED,
          'Payment reconciliation is already resolved.',
        );
      }

      const paymentStatus = reconciliation.paymentAttempt.payment.status;
      const preserveSettledPayment =
        paymentStatus === PaymentStatus.PAID ||
        paymentStatus === PaymentStatus.PARTIALLY_REFUNDED ||
        paymentStatus === PaymentStatus.REFUNDED;
      const campaignFunding =
        !preserveSettledPayment &&
        reconciliation.paymentAttempt.payment.order?.campaignQuotaRestricted &&
        (await hasV2OfferCommitment(transaction, reconciliation.paymentAttempt.payment.orderId));
      if ((this.walletCheckout || campaignFunding) && !preserveSettledPayment) {
        await lockOrderRowForUpdate(transaction, reconciliation.paymentAttempt.payment.orderId);
      }

      if (
        reconciliation.paymentAttempt.status !== PaymentAttemptStatus.RECONCILIATION_REQUIRED ||
        (!preserveSettledPayment && paymentStatus !== PaymentStatus.RECONCILIATION_REQUIRED)
      ) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment reconciliation state no longer matches the payment.',
        );
      }

      const resolvedAt = new Date();
      let claimed: { count: number };

      try {
        claimed = await transaction.paymentReconciliation.updateMany({
          where: {
            id: reconciliation.id,
            status: PaymentReconciliationStatus.OPEN,
            resolution: null,
            externalReference: null,
            resolvedAt: null,
          },
          data: {
            status: PaymentReconciliationStatus.RESOLVED,
            resolution: PaymentReconciliationResolution.REFUNDED_EXTERNALLY,
            externalReference: externalRefundReference,
            resolutionNote,
            resolvedByUserId: actorUserId,
            resolvedAt,
          },
        });
      } catch (error) {
        if (
          typeof error === 'object' &&
          error !== null &&
          'code' in error &&
          error.code === 'P2002'
        ) {
          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'External refund reference is already used by another payment reconciliation.',
          );
        }

        throw error;
      }

      if (claimed.count !== 1) {
        const current = await transaction.paymentReconciliation.findUnique({
          where: {
            id: reconciliation.id,
          },
        });

        if (
          current?.status === PaymentReconciliationStatus.RESOLVED &&
          current.resolution === PaymentReconciliationResolution.REFUNDED_EXTERNALLY
        ) {
          if (current.externalReference === externalRefundReference) {
            return current;
          }

          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'Payment reconciliation was resolved with a different external refund reference.',
          );
        }

        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment reconciliation changed while resolving; reload before retrying.',
        );
      }

      if (!preserveSettledPayment) {
        const payment = await transaction.payment.updateMany({
          where: {
            id: reconciliation.paymentAttempt.paymentId,
            status: PaymentStatus.RECONCILIATION_REQUIRED,
          },
          data: {
            status: PaymentStatus.REFUNDED,
          },
        });

        if (payment.count !== 1) {
          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'Payment state changed while resolving reconciliation.',
          );
        }
      }

      const attempt = await transaction.paymentAttempt.updateMany({
        where: {
          id: reconciliation.paymentAttemptId,
          status: PaymentAttemptStatus.RECONCILIATION_REQUIRED,
        },
        data: {
          status: PaymentAttemptStatus.RECONCILED,
          failureCode: null,
          failureMessage: null,
        },
      });

      if (attempt.count !== 1) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment attempt state changed while resolving reconciliation.',
        );
      }

      if (campaignFunding)
        await releaseQuotaAfterFailedAttempt(
          transaction,
          reconciliation.paymentAttempt.payment.orderId,
        );

      if (this.walletCheckout && !preserveSettledPayment) {
        const order = await transaction.order.findUniqueOrThrow({
          where: { id: reconciliation.paymentAttempt.payment.orderId },
          select: { id: true, userId: true, walletAppliedToman: true },
        });
        await this.walletCheckout.releaseAfterFailure(transaction, order);
      }

      return transaction.paymentReconciliation.findUniqueOrThrow({
        where: {
          id: reconciliation.id,
        },
        include: {
          paymentAttempt: {
            select: {
              id: true,
              provider: true,
              providerReference: true,
              amountToman: true,
              status: true,
              payment: {
                select: {
                  status: true,
                  orderId: true,
                },
              },
            },
          },
        },
      });
    });
  }
}
