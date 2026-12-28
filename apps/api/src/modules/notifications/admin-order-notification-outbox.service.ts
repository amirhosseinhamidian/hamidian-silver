import { Injectable } from '@nestjs/common';

import type { Prisma } from '../../generated/prisma/client';
import { AdminMessageChannel } from '../../generated/prisma/enums';
import { ROLE_CODES } from '../authorization/rbac.constants';

export const PAYMENT_RECONCILIATION_EVENT_PREFIX = 'payment-reconciliation:';

export const orderAlertRecipientUser = {
  isActive: true,
  deletedAt: null,
  roles: {
    some: {
      role: {
        code: { in: [ROLE_CODES.MANAGER, ROLE_CODES.ADMIN] },
        isActive: true,
        deletedAt: null,
      },
    },
  },
} satisfies Prisma.UserWhereInput;

@Injectable()
export class AdminOrderNotificationOutboxService {
  enqueueOrder(transaction: Prisma.TransactionClient, orderId: string): Promise<void> {
    return this.enqueue(transaction, orderId);
  }

  enqueuePaymentReconciliation(
    transaction: Prisma.TransactionClient,
    orderId: string,
    attemptId: string,
  ): Promise<void> {
    return this.enqueue(transaction, orderId, `${PAYMENT_RECONCILIATION_EVENT_PREFIX}${attemptId}`);
  }

  private async enqueue(
    transaction: Prisma.TransactionClient,
    orderId: string,
    eventKey?: string,
  ): Promise<void> {
    const recipients = await transaction.adminMessageRecipient.findMany({
      where: {
        OR: [{ telegramChatId: { not: null } }, { baleChatId: { not: null } }],
        user: orderAlertRecipientUser,
      },
      select: { userId: true, telegramChatId: true, baleChatId: true },
    });

    const deliveries = recipients.flatMap((recipient) => [
      ...(recipient.telegramChatId
        ? [
            {
              orderId,
              recipientUserId: recipient.userId,
              channel: AdminMessageChannel.TELEGRAM,
              chatIdSnapshot: recipient.telegramChatId,
              ...(eventKey ? { eventKey } : {}),
            },
          ]
        : []),
      ...(recipient.baleChatId
        ? [
            {
              orderId,
              recipientUserId: recipient.userId,
              channel: AdminMessageChannel.BALE,
              chatIdSnapshot: recipient.baleChatId,
              ...(eventKey ? { eventKey } : {}),
            },
          ]
        : []),
    ]);

    if (deliveries.length) {
      await transaction.adminOrderNotificationDelivery.createMany({
        data: deliveries,
        skipDuplicates: true,
      });
    }
  }
}
