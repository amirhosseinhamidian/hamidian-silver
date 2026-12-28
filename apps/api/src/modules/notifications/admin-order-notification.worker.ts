import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Cron, CronExpression } from '@nestjs/schedule';

import { NotificationOutboxStatus, PaymentStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { PublicMediaUrlService } from '../catalog/public-media-url.service';
import { isSocialOrderChannel } from '../orders/order-channel';
import { formatAdminOrderMessage } from './admin-order-message.formatter';
import { AdminMessageSender } from './admin-message.sender';
import { PAYMENT_RECONCILIATION_EVENT_PREFIX } from './admin-order-notification-outbox.service';

const MAX_ATTEMPTS = 8;
const DEFAULT_BATCH_SIZE = 50;
const DEFAULT_STALE_MINUTES = 10;

const TEXT_FALLBACK_ERROR_PREFIX = '[telegram-text-fallback] ';

const TELEGRAM_IMAGE_FETCH_ERROR =
  /^TELEGRAM(?: relay)? rejected the message: (?:TELEGRAM_REJECTED: )?Bad Request: failed to get HTTP URL content\.?$/i;

@Injectable()
export class AdminOrderNotificationWorker {
  private readonly logger = new Logger(AdminOrderNotificationWorker.name);
  private readonly adminOrigin: string;
  private readonly batchSize: number;
  private readonly staleMs: number;

  private running = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly sender: AdminMessageSender,
    private readonly publicMediaUrl: PublicMediaUrlService,
    config: ConfigService,
  ) {
    this.adminOrigin = config.get<string>('ADMIN_APP_ORIGIN', 'http://localhost:3002');

    this.batchSize = config.get<number>('ADMIN_MESSAGING_OUTBOX_BATCH_SIZE', DEFAULT_BATCH_SIZE);

    this.staleMs =
      config.get<number>('ADMIN_MESSAGING_OUTBOX_STALE_MINUTES', DEFAULT_STALE_MINUTES) * 60_000;
  }

  @Cron(CronExpression.EVERY_MINUTE, { name: 'admin-order-notification-dispatch' })
  async dispatchPending(): Promise<void> {
    if (this.running) return;

    this.running = true;

    try {
      const now = new Date();
      const staleBefore = new Date(now.getTime() - this.staleMs);

      const deliveries = await this.prisma.adminOrderNotificationDelivery.findMany({
        where: {
          OR: [
            {
              status: NotificationOutboxStatus.PENDING,
              nextAttemptAt: { lte: now },
            },
            {
              status: NotificationOutboxStatus.FAILED,
              attempts: { lt: MAX_ATTEMPTS },
              nextAttemptAt: { lte: now },
            },
            {
              status: NotificationOutboxStatus.PROCESSING,
              claimedAt: { lte: staleBefore },
            },
          ],
        },
        orderBy: [{ nextAttemptAt: 'asc' }, { createdAt: 'asc' }],
        take: Math.min(this.batchSize, 200),
      });

      for (const delivery of deliveries) {
        if (
          delivery.status === NotificationOutboxStatus.PROCESSING &&
          delivery.attempts >= MAX_ATTEMPTS
        ) {
          await this.prisma.adminOrderNotificationDelivery.updateMany({
            where: {
              id: delivery.id,
              status: NotificationOutboxStatus.PROCESSING,
              claimedAt: delivery.claimedAt,
            },
            data: {
              status: NotificationOutboxStatus.FAILED,
              claimedAt: null,
              lastError: 'Worker lease expired after the maximum delivery attempts.',
            },
          });

          continue;
        }

        await this.dispatch(
          delivery.id,
          delivery.orderId,
          delivery.channel,
          delivery.chatIdSnapshot,
          delivery.attempts,
          delivery.lastError,
          delivery.eventKey,
        );
      }
    } catch (error) {
      this.logger.error(`Admin order notification batch failed: ${this.errorMessage(error)}`);
    } finally {
      this.running = false;
    }
  }

  private async dispatch(
    deliveryId: string,
    orderId: string,
    channel: Parameters<AdminMessageSender['send']>[0],
    chatId: string,
    previousAttempts: number,
    previousError: string | null,
    eventKey: string,
  ): Promise<void> {
    const claimedAt = new Date();
    const staleBefore = new Date(claimedAt.getTime() - this.staleMs);

    const claimed = await this.prisma.adminOrderNotificationDelivery.updateMany({
      where: {
        id: deliveryId,
        OR: [
          {
            status: NotificationOutboxStatus.PENDING,
            nextAttemptAt: { lte: claimedAt },
          },
          {
            status: NotificationOutboxStatus.FAILED,
            attempts: { lt: MAX_ATTEMPTS },
            nextAttemptAt: { lte: claimedAt },
          },
          {
            status: NotificationOutboxStatus.PROCESSING,
            attempts: { lt: MAX_ATTEMPTS },
            claimedAt: { lte: staleBefore },
          },
        ],
      },
      data: {
        status: NotificationOutboxStatus.PROCESSING,
        attempts: { increment: 1 },
        claimedAt,
      },
    });

    if (claimed.count !== 1) return;

    try {
      let sent = true;
      if (eventKey?.startsWith(PAYMENT_RECONCILIATION_EVENT_PREFIX)) {
        const order = await this.prisma.order.findUniqueOrThrow({
          where: { id: orderId },
          select: { orderNumber: true },
        });
        const url = new URL('/reconciliations', this.adminOrigin);
        await this.sender.send(
          channel,
          chatId,
          `⚠️ پرداخت تأییدشدهٔ سفارش ${order.orderNumber} برای بررسی مالی ثبت شد.\n${url}`,
          {},
        );
      } else {
        sent = await this.sendOrderNotification(
          orderId,
          channel,
          chatId,
          previousAttempts,
          previousError,
        );
      }

      await this.prisma.adminOrderNotificationDelivery.updateMany({
        where: {
          id: deliveryId,
          status: NotificationOutboxStatus.PROCESSING,
          claimedAt,
        },
        data: {
          status: sent ? NotificationOutboxStatus.SENT : NotificationOutboxStatus.SKIPPED,
          processedAt: new Date(),
          claimedAt: null,
          lastError: null,
        },
      });
    } catch (error) {
      const attemptCount = previousAttempts + 1;
      const textFallback = this.shouldUseTextFallback(channel, attemptCount, previousError);
      const errorMessage = this.errorMessage(error);

      await this.prisma.adminOrderNotificationDelivery.updateMany({
        where: {
          id: deliveryId,
          status: NotificationOutboxStatus.PROCESSING,
          claimedAt,
        },
        data: {
          status: NotificationOutboxStatus.FAILED,
          nextAttemptAt: new Date(Date.now() + this.retryDelayMs(attemptCount)),
          claimedAt: null,
          lastError: `${textFallback ? TEXT_FALLBACK_ERROR_PREFIX : ''}${errorMessage}`.slice(
            0,
            1000,
          ),
        },
      });

      this.logger.warn(`Admin order notification ${deliveryId} failed: ${errorMessage}`);
    }
  }

  private async sendOrderNotification(
    orderId: string,
    channel: Parameters<AdminMessageSender['send']>[0],
    chatId: string,
    previousAttempts: number,
    previousError: string | null,
  ): Promise<boolean> {
    const order = await this.prisma.order.findUniqueOrThrow({
      where: { id: orderId },
      select: {
        id: true,
        channel: true,
        orderNumber: true,
        createdAt: true,
        merchandiseTotalToman: true,
        platingTotalToman: true,
        discountTotalToman: true,
        shippingTotalToman: true,
        taxTotalToman: true,
        grandTotalToman: true,

        payment: {
          select: {
            status: true,
          },
        },

        customerNote: true,
        shippingCarrierNameSnapshot: true,

        user: {
          select: {
            phone: true,
            firstName: true,
            lastName: true,
          },
        },

        shippingAddress: true,

        items: {
          where: { removedAt: null },
          orderBy: { createdAt: 'asc' },
          select: {
            productNameSnapshot: true,
            variantNameSnapshot: true,
            skuSnapshot: true,
            sizeLabelSnapshot: true,
            platingType: true,
            quantity: true,
            lineTotalToman: true,

            variant: {
              select: {
                product: {
                  select: {
                    media: {
                      where: {
                        media: {
                          deletedAt: null,
                        },
                      },
                      orderBy: [{ isPrimary: 'desc' }, { sortOrder: 'asc' }],
                      take: 1,
                      select: {
                        media: {
                          select: {
                            storageKey: true,
                          },
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    });

    if (isSocialOrderChannel(order.channel)) return false;

    if (
      order.payment?.status !== PaymentStatus.PAID &&
      order.payment?.status !== PaymentStatus.AWAITING_REVIEW
    ) {
      throw new Error(
        `Admin order notification is not ready at ${order.payment?.status ?? 'NO_PAYMENT'}.`,
      );
    }

    // Continue without an image after repeated Telegram image-fetch errors.
    const textFallback = this.shouldUseTextFallback(channel, previousAttempts + 1, previousError);

    // Select the first ordered product with an available primary image.
    // The variant relation can be null for historical order items.
    const primaryStorageKey = order.items.find(
      (item) => item.variant?.product.media[0]?.media.storageKey,
    )?.variant?.product.media[0]?.media.storageKey;

    const imageUrl = primaryStorageKey ? this.publicMediaUrl.resolve(primaryStorageKey) : null;

    const sendOptions = imageUrl && !textFallback ? { imageUrl } : {};

    await this.sender.send(
      channel,
      chatId,
      formatAdminOrderMessage(order, this.adminOrigin),
      sendOptions,
    );
    return true;
  }

  private shouldUseTextFallback(
    channel: Parameters<AdminMessageSender['send']>[0],
    attempt: number,
    previousError: string | null,
  ): boolean {
    if (channel !== 'TELEGRAM' || attempt < 4 || !previousError) {
      return false;
    }

    return (
      previousError.startsWith(TEXT_FALLBACK_ERROR_PREFIX) ||
      TELEGRAM_IMAGE_FETCH_ERROR.test(previousError)
    );
  }

  private retryDelayMs(attempts: number): number {
    return Math.min(2 ** Math.max(0, attempts - 1) * 60_000, 6 * 60 * 60_000);
  }

  private errorMessage(error: unknown): string {
    return error instanceof Error ? error.message : String(error);
  }
}
