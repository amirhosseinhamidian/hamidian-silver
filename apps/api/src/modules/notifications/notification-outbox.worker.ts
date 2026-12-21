import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';
import type { Prisma } from '../../generated/prisma/client';
import {
  NotificationOutboxEventType,
  NotificationOutboxStatus,
  StockNotificationStatus,
} from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { isSmsDeliveryUnknownError } from '../auth/sms-delivery-unknown.error';
import {
  SMS_SENDER,
  type SendSmsMessage,
  type SendSmsTemplateMessage,
  type SmsSender,
} from '../auth/sms-sender.port';
import { WalletCreditNotificationsService } from './wallet-credit-notifications.service';

const DEFAULT_BATCH_SIZE = 50;
const MAX_BATCH_SIZE = 200;
const DEFAULT_STALE_MINUTES = 10;
const MAX_ATTEMPTS = 8;
const STALE_DISPATCH_ERROR =
  'SMS dispatch outcome is unknown because the worker lease expired before confirmation.';

@Injectable()
export class NotificationOutboxWorker {
  private readonly logger = new Logger(NotificationOutboxWorker.name);
  private readonly batchSize: number;
  private readonly staleMs: number;
  private readonly paymentVerifiedTemplate: string;
  private readonly paymentReceiptSubmittedTemplate: string;
  private readonly paymentReceiptRejectedTemplate: string;
  private readonly shipmentTrackingTemplate: string;
  private readonly orderProcessingTemplate: string;
  private readonly orderShippedTemplate: string;
  private readonly orderDeliveredTemplate: string;
  private readonly orderCancelledTemplate: string;
  private readonly stockAvailableTemplate: string;
  private readonly stockNotificationsEnabled: boolean;
  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    @Inject(SMS_SENDER) private readonly smsSender: SmsSender,
    config: ConfigService,
    @Optional() private readonly walletNotifications?: WalletCreditNotificationsService,
  ) {
    this.batchSize = Math.min(
      this.readPositiveInteger(
        config.get<unknown>('NOTIFICATION_OUTBOX_BATCH_SIZE'),
        DEFAULT_BATCH_SIZE,
      ),
      MAX_BATCH_SIZE,
    );
    this.staleMs =
      this.readPositiveInteger(
        config.get<unknown>('NOTIFICATION_OUTBOX_STALE_MINUTES'),
        DEFAULT_STALE_MINUTES,
      ) *
      60 *
      1000;
    this.paymentVerifiedTemplate = config.get<string>('KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE', '');
    this.paymentReceiptSubmittedTemplate = config.get<string>(
      'KAVENEGAR_PAYMENT_RECEIPT_SUBMITTED_TEMPLATE',
      '',
    );
    this.paymentReceiptRejectedTemplate = config.get<string>(
      'KAVENEGAR_PAYMENT_RECEIPT_REJECTED_TEMPLATE',
      '',
    );
    this.shipmentTrackingTemplate = config.get<string>('KAVENEGAR_SHIPMENT_TRACKING_TEMPLATE', '');
    this.orderProcessingTemplate = config.get<string>('KAVENEGAR_ORDER_PROCESSING_TEMPLATE', '');
    this.orderShippedTemplate = config.get<string>('KAVENEGAR_ORDER_SHIPPED_TEMPLATE', '');
    this.orderDeliveredTemplate = config.get<string>('KAVENEGAR_ORDER_DELIVERED_TEMPLATE', '');
    this.orderCancelledTemplate = config.get<string>('KAVENEGAR_ORDER_CANCELLED_TEMPLATE', '');
    this.stockAvailableTemplate = config.get<string>('KAVENEGAR_STOCK_AVAILABLE_TEMPLATE', '');
    this.stockNotificationsEnabled =
      config.get<boolean>('STOCK_NOTIFICATIONS_ENABLED', false) === true;
  }

  @Cron(CronExpression.EVERY_MINUTE, {
    name: 'notification-outbox-dispatch',
  })
  async dispatchPending(): Promise<void> {
    if (this.running) {
      return;
    }

    this.running = true;

    try {
      try {
        await this.walletNotifications?.enqueueExpiryReminders(this.batchSize);
      } catch {
        this.logger.error('Wallet expiry reminder scheduling failed.');
      }

      const now = new Date();
      const staleBefore = new Date(now.getTime() - this.staleMs);
      const events = await this.prisma.notificationOutboxEvent.findMany({
        where: {
          ...(this.stockNotificationsEnabled
            ? {}
            : { type: { not: NotificationOutboxEventType.STOCK_AVAILABLE } }),
          OR: [
            {
              status: NotificationOutboxStatus.PENDING,
              nextAttemptAt: {
                lte: now,
              },
            },
            {
              status: NotificationOutboxStatus.FAILED,
              attempts: {
                lt: MAX_ATTEMPTS,
              },
              nextAttemptAt: {
                lte: now,
              },
            },
            {
              status: NotificationOutboxStatus.PROCESSING,
              claimedAt: {
                lte: staleBefore,
              },
            },
            {
              status: NotificationOutboxStatus.DISPATCHING,
              claimedAt: {
                lte: staleBefore,
              },
            },
          ],
        },
        orderBy: [
          {
            nextAttemptAt: 'asc',
          },
          {
            createdAt: 'asc',
          },
        ],
        take: this.batchSize,
      });

      for (const event of events) {
        if (
          event.type === NotificationOutboxEventType.STOCK_AVAILABLE &&
          !this.stockNotificationsEnabled
        ) {
          continue;
        }

        if (event.status === NotificationOutboxStatus.DISPATCHING) {
          await this.quarantineStaleDispatch(event.id, event.claimedAt, staleBefore);
          continue;
        }

        if (
          event.status === NotificationOutboxStatus.PROCESSING &&
          event.attempts >= MAX_ATTEMPTS
        ) {
          await this.releaseExhaustedProcessing(event.id, event.claimedAt, staleBefore);
          continue;
        }

        const claimedAt = new Date();
        const claimed = await this.prisma.notificationOutboxEvent.updateMany({
          where: {
            id: event.id,
            OR: [
              {
                status: NotificationOutboxStatus.PENDING,
                nextAttemptAt: {
                  lte: claimedAt,
                },
              },
              {
                status: NotificationOutboxStatus.FAILED,
                attempts: {
                  lt: MAX_ATTEMPTS,
                },
                nextAttemptAt: {
                  lte: claimedAt,
                },
              },
              {
                status: NotificationOutboxStatus.PROCESSING,
                attempts: {
                  lt: MAX_ATTEMPTS,
                },
                claimedAt: {
                  lte: new Date(claimedAt.getTime() - this.staleMs),
                },
              },
            ],
          },
          data: {
            status: NotificationOutboxStatus.PROCESSING,
            claimedAt,
            attempts: {
              increment: 1,
            },
          },
        });

        if (claimed.count !== 1) {
          continue;
        }

        const isWalletCredit =
          event.type === NotificationOutboxEventType.WALLET_CREDIT_ACTIVATED ||
          event.type === NotificationOutboxEventType.WALLET_CREDIT_EXPIRING;
        const isStockNotice =
          event.type === NotificationOutboxEventType.STOCK_AVAILABLE &&
          event.aggregateType === 'STOCK_SUBSCRIPTION';
        let message: SendSmsMessage | SendSmsTemplateMessage | null;
        try {
          if (isWalletCredit) {
            if (!this.walletNotifications || !this.smsSender.sendTemplate) {
              throw new Error('WALLET_SMS_PROVIDER_UNAVAILABLE');
            }
            message = await this.walletNotifications.prepareDispatch(event, claimedAt);
            if (message === null) continue;
          } else if (isStockNotice) {
            message = await this.prepareStockDispatch(event, claimedAt);
            if (message === null) continue;
          } else {
            message = await this.buildMessage(
              event.type,
              event.aggregateType,
              event.aggregateId,
              event.payload,
            );
          }
        } catch (error) {
          await this.failBeforeDispatch(event.id, claimedAt, event.attempts + 1, error);
          continue;
        }

        if (message === null) {
          await this.prisma.notificationOutboxEvent.updateMany({
            where: {
              id: event.id,
              status: NotificationOutboxStatus.PROCESSING,
              claimedAt,
            },
            data: {
              status: NotificationOutboxStatus.SENT,
              processedAt: new Date(),
              claimedAt: null,
              lastError: null,
            },
          });
          continue;
        }

        if (
          ('template' in message && !this.smsSender.sendTemplate) ||
          ('text' in message && !this.smsSender.sendMessage)
        ) {
          await this.failBeforeDispatch(
            event.id,
            claimedAt,
            event.attempts + 1,
            new Error('Configured SMS sender does not support this notification type.'),
          );
          continue;
        }

        if (!isWalletCredit && !isStockNotice) {
          const dispatching = await this.prisma.notificationOutboxEvent.updateMany({
            where: { id: event.id, status: NotificationOutboxStatus.PROCESSING, claimedAt },
            data: { status: NotificationOutboxStatus.DISPATCHING },
          });
          if (dispatching.count !== 1) continue;
        }

        try {
          if ('template' in message) {
            await this.smsSender.sendTemplate!(message);
          } else {
            await this.smsSender.sendMessage!(message);
          }
        } catch (error) {
          await this.settleDispatchFailure(event.id, claimedAt, event.attempts + 1, error);
          continue;
        }

        // A failure to record a provider acknowledgement leaves the dispatch for reconciliation.
        const settle = (tx: Prisma.TransactionClient) =>
          tx.notificationOutboxEvent.updateMany({
            where: {
              id: event.id,
              status: NotificationOutboxStatus.DISPATCHING,
              claimedAt,
            },
            data: {
              status: NotificationOutboxStatus.SENT,
              processedAt: new Date(),
              claimedAt: null,
              lastError: null,
            },
          });

        if (isStockNotice) {
          await this.prisma.$transaction(async (tx) => {
            const sent = await settle(tx);
            if (sent.count === 1) {
              await tx.stockNotificationSubscription.updateMany({
                where: { id: event.aggregateId, status: StockNotificationStatus.QUEUED },
                data: { status: StockNotificationStatus.NOTIFIED, notifiedAt: new Date() },
              });
            }
          });
        } else {
          await settle(this.prisma);
        }
      }
    } catch (error) {
      this.logger.error(`Notification outbox batch failed: ${this.errorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async releaseExhaustedProcessing(
    eventId: string,
    claimedAt: Date | null,
    staleBefore: Date,
  ): Promise<void> {
    if (!claimedAt || claimedAt > staleBefore) {
      return;
    }

    await this.prisma.notificationOutboxEvent.updateMany({
      where: {
        id: eventId,
        status: NotificationOutboxStatus.PROCESSING,
        claimedAt,
        attempts: {
          gte: MAX_ATTEMPTS,
        },
      },
      data: {
        status: NotificationOutboxStatus.FAILED,
        claimedAt: null,
        lastError:
          'Notification processing lease expired after the maximum attempts before SMS dispatch.',
      },
    });
  }

  private async quarantineStaleDispatch(
    eventId: string,
    claimedAt: Date | null,
    staleBefore: Date,
  ): Promise<void> {
    if (!claimedAt || claimedAt > staleBefore) {
      return;
    }

    await this.prisma.notificationOutboxEvent.updateMany({
      where: {
        id: eventId,
        status: NotificationOutboxStatus.DISPATCHING,
        claimedAt,
      },
      data: {
        status: NotificationOutboxStatus.UNKNOWN,
        claimedAt: null,
        lastError: STALE_DISPATCH_ERROR,
      },
    });
  }

  private async failBeforeDispatch(
    eventId: string,
    claimedAt: Date,
    attempts: number,
    error: unknown,
  ): Promise<void> {
    const retryAt = new Date(Date.now() + this.retryDelayMs(attempts));

    await this.prisma.notificationOutboxEvent.updateMany({
      where: {
        id: eventId,
        status: NotificationOutboxStatus.PROCESSING,
        claimedAt,
      },
      data: {
        status: NotificationOutboxStatus.FAILED,
        nextAttemptAt: retryAt,
        claimedAt: null,
        lastError: this.errorMessage(error).slice(0, 1000),
      },
    });

    this.logger.warn(`Notification outbox event ${eventId} failed: ${this.errorMessage(error)}`);
  }

  private async settleDispatchFailure(
    eventId: string,
    claimedAt: Date,
    attempts: number,
    error: unknown,
  ): Promise<void> {
    if (isSmsDeliveryUnknownError(error)) {
      await this.prisma.notificationOutboxEvent.updateMany({
        where: {
          id: eventId,
          status: NotificationOutboxStatus.DISPATCHING,
          claimedAt,
        },
        data: {
          status: NotificationOutboxStatus.UNKNOWN,
          claimedAt: null,
          lastError: this.errorMessage(error).slice(0, 1000),
        },
      });

      this.logger.warn(
        `Notification outbox event ${eventId} has an unknown delivery outcome: ${this.errorMessage(error)}`,
      );
      return;
    }

    const retryAt = new Date(Date.now() + this.retryDelayMs(attempts));

    await this.prisma.notificationOutboxEvent.updateMany({
      where: {
        id: eventId,
        status: NotificationOutboxStatus.DISPATCHING,
        claimedAt,
      },
      data: {
        status: NotificationOutboxStatus.FAILED,
        nextAttemptAt: retryAt,
        claimedAt: null,
        lastError: this.errorMessage(error).slice(0, 1000),
      },
    });

    this.logger.warn(`Notification outbox event ${eventId} failed: ${this.errorMessage(error)}`);
  }

  private async prepareStockDispatch(
    event: { id: string; aggregateId: string },
    claimedAt: Date,
  ): Promise<SendSmsTemplateMessage | null> {
    return this.prisma.$transaction(async (tx) => {
      const target = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT product."id"
        FROM "stock_notification_subscriptions" AS subscription
        JOIN "products" AS product ON product."id" = subscription."productId"
        WHERE subscription."id" = ${event.aggregateId}::uuid
          AND subscription."status" = 'QUEUED'
          AND product."status" = 'ACTIVE' AND product."deletedAt" IS NULL
          AND EXISTS (
            SELECT 1 FROM "product_variants" AS variant
            WHERE variant."productId" = product."id"
              AND variant."isActive" AND variant."deletedAt" IS NULL
              AND (subscription."variantId" IS NULL OR subscription."variantId" = variant."id")
          )
        FOR SHARE OF product
      `;
      const where = { id: event.id, status: NotificationOutboxStatus.PROCESSING, claimedAt };
      if (target.length === 0) {
        const skipped = await tx.notificationOutboxEvent.updateMany({
          where,
          data: {
            status: NotificationOutboxStatus.SKIPPED,
            claimedAt: null,
            processedAt: new Date(),
            lastError: 'STOCK_NOTICE_TARGET_UNAVAILABLE',
          },
        });
        if (skipped.count === 1) {
          await tx.stockNotificationSubscription.updateMany({
            where: { id: event.aggregateId, status: StockNotificationStatus.QUEUED },
            data: { status: StockNotificationStatus.CANCELLED },
          });
        }
        return null;
      }

      const subscription = await tx.stockNotificationSubscription.findFirst({
        where: {
          id: event.aggregateId,
          status: StockNotificationStatus.QUEUED,
        },
        select: {
          user: {
            select: {
              phone: true,
            },
          },
          product: {
            select: {
              name: true,
            },
          },
          variant: {
            select: {
              name: true,
              size: {
                select: {
                  label: true,
                },
              },
            },
          },
        },
      });

      if (!subscription) {
        throw new Error('Stock notification subscription was not found.');
      }

      const variantLabel =
        subscription.variant?.size?.label?.trim() || subscription.variant?.name?.trim();
      const targetLabel = variantLabel
        ? `${subscription.product.name} (${variantLabel})`
        : subscription.product.name;

      const message = this.stockAvailableMessage(subscription.user.phone, targetLabel);
      if (!this.smsSender.sendTemplate) {
        throw new Error('Configured SMS sender does not support this notification type.');
      }
      const claimed = await tx.notificationOutboxEvent.updateMany({
        where,
        data: { status: NotificationOutboxStatus.DISPATCHING },
      });
      return claimed.count === 1 ? message : null;
    });
  }

  private async buildMessage(
    type: NotificationOutboxEventType,
    aggregateType: string,
    aggregateId: string,
    payload: unknown,
  ): Promise<SendSmsMessage | SendSmsTemplateMessage | null> {
    if (aggregateType !== 'ORDER') {
      throw new Error(`Unsupported notification aggregate type: ${aggregateType}`);
    }

    const order = await this.prisma.order.findUnique({
      where: {
        id: aggregateId,
      },
      select: {
        orderNumber: true,
        user: {
          select: {
            phone: true,
          },
        },
        shipment: {
          select: {
            trackingCode: true,
          },
        },
      },
    });

    if (!order) {
      throw new Error('Notification order was not found.');
    }

    switch (type) {
      case NotificationOutboxEventType.SOCIAL_ORDER_REGISTERED: {
        const registration = `سفارش ${order.orderNumber} در گالری حمیدیان ثبت شد.`;
        const details = payload as {
          receivedToman?: number;
          balanceToman?: number;
          depositOnly?: boolean;
        } | null;
        const balance = details?.balanceToman;
        if (!details?.receivedToman || balance === undefined) {
          return { phone: order.user.phone, text: registration };
        }
        const prefix = details.depositOnly ? `سفارش ${order.orderNumber}.` : registration;
        const payment =
          balance > 0
            ? ` بیعانه تأیید شد. مانده ${new Intl.NumberFormat('fa-IR').format(balance)} تومان است.`
            : ' پرداخت به‌طور کامل تأیید شد.';
        return { phone: order.user.phone, text: prefix + payment };
      }
      case NotificationOutboxEventType.PAYMENT_VERIFIED:
        return this.templateMessage(
          order.user.phone,
          this.paymentVerifiedTemplate,
          'KAVENEGAR_PAYMENT_VERIFIED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.PAYMENT_RECEIPT_SUBMITTED:
        return this.templateMessage(
          order.user.phone,
          this.paymentReceiptSubmittedTemplate,
          'KAVENEGAR_PAYMENT_RECEIPT_SUBMITTED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.PAYMENT_RECEIPT_REJECTED:
        return this.templateMessage(
          order.user.phone,
          this.paymentReceiptRejectedTemplate,
          'KAVENEGAR_PAYMENT_RECEIPT_REJECTED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.SHIPMENT_TRACKING_AVAILABLE:
        if (!order.shipment?.trackingCode) {
          throw new Error('Shipment tracking code is not available yet.');
        }

        return this.templateMessage(
          order.user.phone,
          this.shipmentTrackingTemplate,
          'KAVENEGAR_SHIPMENT_TRACKING_TEMPLATE',
          order.orderNumber,
          order.shipment.trackingCode,
        );
      case NotificationOutboxEventType.ORDER_SHIPPED:
        return this.templateMessage(
          order.user.phone,
          this.orderShippedTemplate,
          'KAVENEGAR_ORDER_SHIPPED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.ORDER_PROCESSING:
        return this.templateMessage(
          order.user.phone,
          this.orderProcessingTemplate,
          'KAVENEGAR_ORDER_PROCESSING_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.ORDER_DELIVERED:
        return this.templateMessage(
          order.user.phone,
          this.orderDeliveredTemplate,
          'KAVENEGAR_ORDER_DELIVERED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.ORDER_CANCELLED:
        return this.templateMessage(
          order.user.phone,
          this.orderCancelledTemplate,
          'KAVENEGAR_ORDER_CANCELLED_TEMPLATE',
          order.orderNumber,
        );
      case NotificationOutboxEventType.PAYMENT_RECONCILIATION_REQUIRED:
        return null;
      case NotificationOutboxEventType.STOCK_AVAILABLE:
        throw new Error('Stock notification event has an invalid aggregate type.');
      case NotificationOutboxEventType.WALLET_CREDIT_ACTIVATED:
      case NotificationOutboxEventType.WALLET_CREDIT_EXPIRING:
        throw new Error('Wallet notification requires the wallet dispatch path.');
    }
  }

  private retryDelayMs(attempt: number): number {
    const exponent = Math.max(0, Math.min(attempt - 1, 6));
    return Math.min(60 * 60 * 1000, 60 * 1000 * 2 ** exponent);
  }

  private templateMessage(
    phone: string,
    template: string,
    environmentKey: string,
    token: string,
    token2?: string,
  ): SendSmsTemplateMessage {
    const normalizedTemplate = template.trim();
    if (!normalizedTemplate) {
      throw new Error(`${environmentKey} is required for order notifications.`);
    }

    return {
      phone,
      template: normalizedTemplate,
      token: this.templateToken(token, 'order number'),
      ...(token2 ? { token2: this.templateToken(token2, 'tracking code') } : {}),
    };
  }

  private stockAvailableMessage(phone: string, targetLabel: string): SendSmsTemplateMessage {
    const template = this.stockAvailableTemplate.trim();
    if (!template) {
      throw new Error('KAVENEGAR_STOCK_AVAILABLE_TEMPLATE is required for stock notifications.');
    }

    // VerifyLookup tokens reject regular whitespace and underscores. A Persian half-space keeps
    // multi-word product names readable while preserving the token contract used by Kavenegar.
    const normalizedLabel = targetLabel.trim().replace(/[\s_]+/gu, '\u200c');
    const token =
      normalizedLabel.length > 100 ? `${normalizedLabel.slice(0, 99)}…` : normalizedLabel;

    return {
      phone,
      template,
      token: this.templateToken(token, 'product name'),
    };
  }

  private templateToken(value: string, label: string): string {
    const token = value.trim();
    if (!token || token.length > 100 || /[\s_]/u.test(token)) {
      throw new Error(`Kavenegar ${label} token must be 1-100 characters without spaces or _.`);
    }
    return token;
  }

  private readPositiveInteger(value: unknown, fallback: number): number {
    const parsed =
      typeof value === 'number'
        ? value
        : typeof value === 'string' && /^\d+$/.test(value)
          ? Number(value)
          : Number.NaN;

    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : 'Unknown error';
  }
}
