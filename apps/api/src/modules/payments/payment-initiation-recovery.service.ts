import { Injectable, Optional } from '@nestjs/common';
import { DomainException } from '../../common/errors/domain-exception';
import { ErrorCode } from '../../common/errors/error-codes';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import { OrderStatus, PaymentAttemptStatus, PaymentStatus } from '../../generated/prisma/enums';
import { releaseQuotaAfterFailedAttempt } from '../campaigns/campaign-quota';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  PaymentInitiationRecoveryResolution,
  type ResolvePaymentInitiationRecoveryDto,
} from './dto/resolve-payment-initiation-recovery.dto';
import {
  expiredSaatYekIranDargahRedirect,
  expiredWalletRedirect,
  PaymentInitiationRecoveryPolicy,
} from './payment-initiation-recovery-policy';
import { WalletCheckoutService } from '../wallet/wallet-checkout.service';

const RECOVERY_MIN_AGE_MS = 2 * 60 * 1000;
const RECOVERY_FAILURE_CODE = 'INITIATION_RECOVERY_ABANDONED';
const RECOVERY_FAILURE_MESSAGE =
  'Manager abandoned an unknown payment initiation after provider review.';
const GATEWAY_EXPIRY_RESOLUTION = 'GATEWAY_EXPIRED';
const GATEWAY_EXPIRY_FAILURE_CODE = 'IRANDARGAH_EXPIRY_RECORDED';
const GATEWAY_EXPIRY_FAILURE_MESSAGE =
  'Manager recorded expired IranDargah payment after provider review.';

@Injectable()
export class PaymentInitiationRecoveryService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly recoveryPolicy: PaymentInitiationRecoveryPolicy,
    @Optional() private readonly walletCheckout?: WalletCheckoutService,
  ) {}

  listCandidates(now = new Date()) {
    const cutoff = new Date(now.getTime() - RECOVERY_MIN_AGE_MS);
    const candidateStatuses = [
      { status: PaymentAttemptStatus.CREATED },
      ...(this.walletCheckout ? [expiredWalletRedirect(now)] : []),
      expiredSaatYekIranDargahRedirect(now),
    ];

    return this.prisma.paymentAttempt.findMany({
      where: {
        createdAt: {
          lte: cutoff,
        },
        OR: candidateStatuses,
      },
      take: 100,
      orderBy: {
        createdAt: 'asc',
      },
      select: {
        id: true,
        provider: true,
        status: true,
        amountToman: true,
        createdAt: true,
        updatedAt: true,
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
                grandTotalToman: true,
                reservationExpiresAt: true,
              },
            },
          },
        },
      },
    });
  }

  async resolve(
    attemptId: string,
    actorUserId: string,
    dto: ResolvePaymentInitiationRecoveryDto,
    now = new Date(),
  ) {
    return this.prisma.$transaction(async (transaction) => {
      const locator = await transaction.paymentAttempt.findUnique({
        where: {
          id: attemptId,
        },
        select: {
          payment: {
            select: {
              orderId: true,
            },
          },
        },
      });

      if (!locator) {
        throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment attempt was not found.');
      }

      await lockOrderRowForUpdate(transaction, locator.payment.orderId);

      const attempt = await transaction.paymentAttempt.findUnique({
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

      const isExpiredWalletRedirect =
        attempt.status === PaymentAttemptStatus.REDIRECTED &&
        attempt.payment.order.walletAppliedToman > 0 &&
        attempt.payment.order.reservationExpiresAt <= now &&
        dto.resolution === PaymentInitiationRecoveryResolution.ABANDONED;
      const expiredSaatYekRedirect = expiredSaatYekIranDargahRedirect(now);
      const isExpiredSaatYekRedirect =
        attempt.status === PaymentAttemptStatus.REDIRECTED &&
        attempt.payment.order.walletAppliedToman === 0 &&
        dto.resolution === PaymentInitiationRecoveryResolution.ABANDONED &&
        Boolean(
          await transaction.paymentAttempt.findFirst({
            where: { id: attemptId, ...expiredSaatYekRedirect },
            select: { id: true },
          }),
        );
      if (
        attempt.status !== PaymentAttemptStatus.CREATED &&
        !isExpiredWalletRedirect &&
        !isExpiredSaatYekRedirect
      ) {
        return this.resolveExisting(attempt, dto);
      }
      if (isExpiredWalletRedirect && (dto.note?.trim().length ?? 0) < 3) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'ثبت نتیجهٔ استعلام درگاه برای آزادسازی اعتبار لازم است.',
        );
      }
      let recoveryNote = dto.note ?? null;
      if (isExpiredSaatYekRedirect) {
        recoveryNote = dto.note?.trim() ?? '';
        if (recoveryNote.length < 3) {
          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'شناسه تراکنش و نتیجهٔ انقضا را از گزارش ایران‌درگاه ثبت کنید.',
          );
        }
        if (
          attempt.amountToman !== attempt.payment.amountToman ||
          attempt.payment.amountToman !== attempt.payment.order.grandTotalToman
        ) {
          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'مبلغ تلاش، پرداخت و سفارش یکسان نیست.',
          );
        }
      }

      const cutoff = new Date(now.getTime() - RECOVERY_MIN_AGE_MS);

      if (attempt.createdAt > cutoff) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment attempt is too recent for manual initiation recovery.',
        );
      }

      if (
        attempt.payment.status !== PaymentStatus.PENDING &&
        attempt.payment.status !== PaymentStatus.CANCELLED
      ) {
        throw new DomainException(
          ErrorCode.PAYMENT_FAILED,
          'Payment state no longer permits initiation recovery.',
        );
      }

      const resolutionData =
        dto.resolution === PaymentInitiationRecoveryResolution.REDIRECTED
          ? this.redirectResolutionData(attempt, dto, now)
          : this.abandonedResolutionData(dto, isExpiredSaatYekRedirect);
      const data = {
        ...resolutionData,
        initiationRecoveryResolution: isExpiredSaatYekRedirect
          ? GATEWAY_EXPIRY_RESOLUTION
          : dto.resolution,
        initiationRecoveryNote: recoveryNote,
        initiationRecoveryResolvedByUserId: actorUserId,
        initiationRecoveryResolvedAt: now,
      };

      let resolved: { count: number };

      try {
        resolved = await transaction.paymentAttempt.updateMany({
          where: {
            id: attempt.id,
            status: attempt.status,
            createdAt: {
              lte: cutoff,
            },
            ...(isExpiredSaatYekRedirect ? expiredSaatYekRedirect : {}),
          },
          data,
        });
      } catch (error) {
        if (this.isUniqueConstraintError(error)) {
          throw new DomainException(
            ErrorCode.PAYMENT_FAILED,
            'Recovered gateway authority is already attached to another payment attempt.',
          );
        }

        throw error;
      }

      if (resolved.count !== 1) {
        const current = await transaction.paymentAttempt.findUnique({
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

        if (!current) {
          throw new DomainException(ErrorCode.PAYMENT_NOT_FOUND, 'Payment attempt was not found.');
        }

        return this.resolveExisting(current, dto);
      }

      // These orders are already expired with cancelled payments. Record the attempt outcome only.
      if (
        !isExpiredSaatYekRedirect &&
        dto.resolution === PaymentInitiationRecoveryResolution.ABANDONED
      ) {
        if (attempt.payment.order.campaignQuotaRestricted) {
          await releaseQuotaAfterFailedAttempt(transaction, attempt.payment.orderId);
        }
        await this.walletCheckout?.releaseAfterFailure(transaction, attempt.payment.order);
      }

      return transaction.paymentAttempt.findUniqueOrThrow({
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
    });
  }

  private redirectResolutionData(
    attempt: {
      id: string;
      provider: string;
      amountToman: number;
      payment: {
        status: PaymentStatus;
        amountToman: number;
        order: {
          status: OrderStatus;
          grandTotalToman: number;
          reservationExpiresAt: Date;
        };
      };
    },
    dto: ResolvePaymentInitiationRecoveryDto,
    now: Date,
  ) {
    if (!dto.authority || !dto.paymentUrl) {
      throw new DomainException(
        ErrorCode.PAYMENT_CALLBACK_INVALID,
        'Recovered authority and payment URL are required for a redirected resolution.',
      );
    }

    if (
      attempt.payment.status !== PaymentStatus.PENDING ||
      attempt.payment.order.status !== OrderStatus.PENDING_PAYMENT ||
      attempt.payment.order.reservationExpiresAt <= now
    ) {
      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'Order is no longer payable; the initiation cannot be restored to a redirect.',
      );
    }

    if (
      attempt.amountToman !== attempt.payment.amountToman ||
      attempt.payment.amountToman !== attempt.payment.order.grandTotalToman
    ) {
      throw new DomainException(
        ErrorCode.PAYMENT_FAILED,
        'Payment amount snapshots are inconsistent; the initiation cannot be restored.',
      );
    }

    const paymentUrl = this.recoveryPolicy.requireCanonicalRedirect({
      provider: attempt.provider,
      attemptId: attempt.id,
      authority: dto.authority,
      paymentUrl: dto.paymentUrl,
    });

    return {
      status: PaymentAttemptStatus.REDIRECTED,
      authority: dto.authority,
      paymentUrl,
      failureCode: null,
      failureMessage: null,
    };
  }

  private abandonedResolutionData(
    dto: ResolvePaymentInitiationRecoveryDto,
    isExpiredSaatYekRedirect: boolean,
  ) {
    if (dto.authority || dto.paymentUrl) {
      throw new DomainException(
        ErrorCode.PAYMENT_CALLBACK_INVALID,
        'Authority and payment URL are only valid for a redirected recovery.',
      );
    }

    return {
      status: PaymentAttemptStatus.FAILED,
      failureCode: isExpiredSaatYekRedirect ? GATEWAY_EXPIRY_FAILURE_CODE : RECOVERY_FAILURE_CODE,
      failureMessage: isExpiredSaatYekRedirect
        ? GATEWAY_EXPIRY_FAILURE_MESSAGE
        : RECOVERY_FAILURE_MESSAGE,
    };
  }

  private resolveExisting(
    attempt: {
      status: PaymentAttemptStatus;
      authority: string | null;
      paymentUrl: string | null;
      failureCode: string | null;
      initiationRecoveryResolution: string | null;
    },
    dto: ResolvePaymentInitiationRecoveryDto,
  ) {
    if (
      dto.resolution === PaymentInitiationRecoveryResolution.REDIRECTED &&
      attempt.initiationRecoveryResolution === PaymentInitiationRecoveryResolution.REDIRECTED &&
      attempt.status !== PaymentAttemptStatus.CREATED &&
      attempt.authority === dto.authority &&
      attempt.paymentUrl === dto.paymentUrl
    ) {
      return attempt;
    }

    if (
      dto.resolution === PaymentInitiationRecoveryResolution.ABANDONED &&
      attempt.status === PaymentAttemptStatus.FAILED &&
      ((attempt.initiationRecoveryResolution === PaymentInitiationRecoveryResolution.ABANDONED &&
        attempt.failureCode === RECOVERY_FAILURE_CODE) ||
        attempt.initiationRecoveryResolution === GATEWAY_EXPIRY_RESOLUTION)
    ) {
      return attempt;
    }

    throw new DomainException(
      ErrorCode.PAYMENT_FAILED,
      'Payment attempt state changed while resolving initiation recovery.',
    );
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';
  }
}
