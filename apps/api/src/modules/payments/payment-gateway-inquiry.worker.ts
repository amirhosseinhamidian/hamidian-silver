import { Injectable, Logger, ServiceUnavailableException } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '../../generated/prisma/client';
import { PaymentAttemptStatus, PaymentGatewayInquiryOutcome } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PAYMENT_GATEWAY_CODES } from './payment-gateway.constants';
import { nextGatewayInquiryAt } from './payment-gateway-inquiry-policy';
import { PaymentsService } from './payments.service';

const BATCH_SIZE = 5;
const OPEN_ATTEMPT: Prisma.PaymentAttemptWhereInput = {
  provider: PAYMENT_GATEWAY_CODES.IRANDARGAH,
  authority: { not: null },
  OR: [
    { status: PaymentAttemptStatus.REDIRECTED },
    {
      status: PaymentAttemptStatus.FAILED,
      OR: [
        { failureCode: null },
        {
          failureCode: {
            notIn: ['IRANDARGAH_FAILED', 'IRANDARGAH_TIMEOUT', 'IRANDARGAH_CANCELLED'],
          },
        },
      ],
    },
  ],
};

@Injectable()
export class PaymentGatewayInquiryWorker {
  private readonly logger = new Logger(PaymentGatewayInquiryWorker.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: PaymentsService,
  ) {}

  @Cron('15 * * * * *', { name: 'payment-gateway-inquiry', waitForCompletion: true })
  async run(now = new Date()): Promise<void> {
    try {
      await this.processDue(now);
    } catch {
      this.logger.error('Could not process scheduled payment gateway inquiries.');
    }
  }

  async processDue(now: Date): Promise<void> {
    const candidates = await this.prisma.paymentAttempt.findMany({
      where: { ...OPEN_ATTEMPT, nextGatewayInquiryAt: { lte: now } },
      select: { id: true, authority: true, gatewayInquiryCount: true },
      orderBy: [{ nextGatewayInquiryAt: 'asc' }, { id: 'asc' }],
      take: BATCH_SIZE,
    });

    for (const { id, authority, gatewayInquiryCount } of candidates) {
      if (!authority) continue;
      const sequence = gatewayInquiryCount + 1;
      const startedAt = new Date(Math.max(+now, Date.now()));
      const claimed = await this.prisma.$transaction(async (transaction) => {
        const updated = await transaction.paymentAttempt.updateMany({
          where: {
            ...OPEN_ATTEMPT,
            id,
            authority,
            gatewayInquiryCount,
            nextGatewayInquiryAt: { lte: now },
          },
          data: {
            gatewayInquiryCount: sequence,
            nextGatewayInquiryAt: nextGatewayInquiryAt(startedAt, sequence),
          },
        });
        if (updated.count !== 1) return false;
        await transaction.paymentGatewayInquiry.create({
          data: { paymentAttemptId: id, sequence, startedAt },
        });
        return true;
      });
      if (!claimed) continue;

      const outcome = await this.inquire(id, authority);
      const completedAt = new Date(Math.max(+startedAt, Date.now()));
      await this.prisma.$transaction(async (transaction) => {
        await transaction.paymentGatewayInquiry.update({
          where: { paymentAttemptId_sequence: { paymentAttemptId: id, sequence } },
          data: { outcome, completedAt },
        });
        if (
          outcome !== PaymentGatewayInquiryOutcome.ERROR &&
          outcome !== PaymentGatewayInquiryOutcome.UNCONFIRMED
        ) {
          await transaction.paymentAttempt.updateMany({
            where: { id, gatewayInquiryCount: sequence },
            data: { nextGatewayInquiryAt: null },
          });
        }
      });
    }
  }

  private async inquire(id: string, authority: string): Promise<PaymentGatewayInquiryOutcome> {
    try {
      const result = await this.payments.verifyCallback(id, authority);
      if ('reconciliationRequired' in result || 'reconciled' in result) {
        return PaymentGatewayInquiryOutcome.RECONCILIATION_REQUIRED;
      }
      return PaymentGatewayInquiryOutcome.CONFIRMED;
    } catch (error) {
      if (error instanceof ServiceUnavailableException) {
        return PaymentGatewayInquiryOutcome.UNCONFIRMED;
      }
      const attempt = await this.prisma.paymentAttempt.findUnique({
        where: { id },
        select: { status: true, failureCode: true },
      });
      if (
        attempt?.status === PaymentAttemptStatus.FAILED &&
        ['IRANDARGAH_FAILED', 'IRANDARGAH_TIMEOUT', 'IRANDARGAH_CANCELLED'].includes(
          attempt.failureCode ?? '',
        )
      ) {
        return PaymentGatewayInquiryOutcome.UNSUCCESSFUL;
      }
      return PaymentGatewayInquiryOutcome.ERROR;
    }
  }
}
