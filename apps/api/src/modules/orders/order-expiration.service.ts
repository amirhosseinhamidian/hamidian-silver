import {
  dedicatedStockEnabled,
  settleDedicatedOrder,
  supplierStockItems,
} from '../inventory/dedicated-order-stock';
import { ConflictException, Injectable, Optional } from '@nestjs/common';
import { lockOrderRowForUpdate } from '../../common/order-row-lock';
import type { Prisma } from '../../generated/prisma/client';
import { InventoryMovementType, OrderStatus, PaymentStatus } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  hasOpenCampaignFundingAttempt,
  hasV2OfferCommitment,
  openCampaignFundingAttempts,
  releaseCampaignQuota,
} from '../campaigns/campaign-quota';
import { resolveVariantInventoryRequirements } from '../inventory/variant-inventory-requirements';
import {
  openWalletAttemptStatuses,
  WalletCheckoutService,
} from '../wallet/wallet-checkout.service';

const DEFAULT_BATCH_SIZE = 100;
const MAX_BATCH_SIZE = 500;

export type ExpireDueOrdersResult = {
  scanned: number;
  expired: number;
  skipped: number;
};

@Injectable()
export class OrderExpirationService {
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly walletCheckout?: WalletCheckoutService,
  ) {}

  async expireDueOrders(
    now = new Date(),
    limit = DEFAULT_BATCH_SIZE,
  ): Promise<ExpireDueOrdersResult> {
    const take = Math.min(Math.max(Math.trunc(limit), 1), MAX_BATCH_SIZE);
    const dueOrders = await this.prisma.order.findMany({
      where: {
        status: OrderStatus.PENDING_PAYMENT,
        manualBalanceRequired: false,
        reservationExpiresAt: {
          lte: now,
        },
        NOT: [
          {
            channel: { not: 'WEBSITE' },
            payment: {
              is: { attempts: { some: { status: 'VERIFIED', receiptProof: { isNot: null } } } },
            },
          },
          {
            priceQuote: { is: { offerCommitments: { some: {} } } },
            payment: {
              is: { attempts: { some: { status: { in: [...openCampaignFundingAttempts] } } } },
            },
          },
          ...(this.walletCheckout
            ? [
                {
                  OR: [
                    { walletAppliedToman: { gt: 0 } },
                    { referralCheckoutAttributionId: { not: null } },
                  ],
                  payment: {
                    is: {
                      OR: [
                        {
                          status: {
                            notIn: [
                              PaymentStatus.PENDING,
                              PaymentStatus.CANCELLED,
                              PaymentStatus.REFUNDED,
                            ],
                          },
                        },
                        { attempts: { some: { status: { in: [...openWalletAttemptStatuses] } } } },
                      ],
                    },
                  },
                },
              ]
            : []),
        ],
      },
      orderBy: {
        reservationExpiresAt: 'asc',
      },
      take,
      select: {
        id: true,
      },
    });

    let expired = 0;
    let skipped = 0;

    for (const order of dueOrders) {
      if (await this.expireOrder(order.id, now)) {
        expired += 1;
      } else {
        skipped += 1;
      }
    }

    return {
      scanned: dueOrders.length,
      expired,
      skipped,
    };
  }

  async expireOrder(orderId: string, now = new Date()): Promise<boolean> {
    return this.prisma.$transaction(async (transaction) => {
      await lockOrderRowForUpdate(transaction, orderId);
      const order = await transaction.order.findUnique({
        where: {
          id: orderId,
        },
        select: {
          id: true,
          userId: true,
          walletAppliedToman: true,
          referralCheckoutAttributionId: true,
          warehouseId: true,
          status: true,
          channel: true,
          reservationExpiresAt: true,
          manualBalanceRequired: true,
          campaignQuotaRestricted: true,
          payment: {
            select: {
              status: true,
            },
          },
          items: {
            where: { removedAt: null },
            select: {
              variantId: true,
              quantity: true,
              stockSource: true,
            },
          },
        },
      });

      if (
        !order ||
        order.status !== OrderStatus.PENDING_PAYMENT ||
        order.manualBalanceRequired ||
        order.reservationExpiresAt > now
      ) {
        return false;
      }

      const hasV2Funding =
        order.campaignQuotaRestricted && (await hasV2OfferCommitment(transaction, order.id));

      if (
        order.payment &&
        order.payment.status !== PaymentStatus.PENDING &&
        order.payment.status !== PaymentStatus.CANCELLED &&
        !(
          (order.walletAppliedToman || order.referralCheckoutAttributionId || hasV2Funding) &&
          order.payment.status === PaymentStatus.REFUNDED
        )
      ) {
        return false;
      }

      if (
        (order.walletAppliedToman || order.referralCheckoutAttributionId) &&
        this.walletCheckout
      ) {
        if (await this.walletCheckout.hasOpenPayment(transaction, order.id)) return false;
      }
      if (hasV2Funding) {
        if (await hasOpenCampaignFundingAttempt(transaction, order.id)) return false;
      }

      const claimed = await transaction.order.updateMany({
        where: {
          id: order.id,
          status: OrderStatus.PENDING_PAYMENT,
          reservationExpiresAt: {
            lte: now,
          },
          payment: order.payment
            ? {
                is: {
                  status: order.payment.status,
                  ...(order.channel && order.channel !== 'WEBSITE'
                    ? { attempts: { none: { status: 'VERIFIED', receiptProof: { isNot: null } } } }
                    : {}),
                },
              }
            : {
                is: null,
              },
        },
        data: {
          status: OrderStatus.EXPIRED,
        },
      });

      if (claimed.count !== 1) {
        return false;
      }

      if (order.campaignQuotaRestricted) await releaseCampaignQuota(transaction, order.id);
      await this.walletCheckout?.release(transaction, order);
      const usesDedicated =
        dedicatedStockEnabled() ||
        order.items.some(({ stockSource }) => stockSource === 'DEDICATED');
      const items = usesDedicated
        ? await transaction.orderItem.findMany({
            where: { orderId, removedAt: null },
            select: { variantId: true, quantity: true, stockSource: true },
          })
        : order.items;
      if (items.some(({ stockSource }) => stockSource === 'DEDICATED'))
        await settleDedicatedOrder(
          transaction,
          { id: order.id, type: 'DEDICATED_ORDER', actorId: null },
          'CANCEL',
        );
      await this.releaseReservedInventory(
        transaction,
        order.warehouseId,
        order.id,
        supplierStockItems(items),
      );

      const paymentCancelled = await transaction.payment.updateMany({
        where: {
          orderId: order.id,
          status: PaymentStatus.PENDING,
        },
        data: {
          status: PaymentStatus.CANCELLED,
        },
      });

      if (order.payment?.status === PaymentStatus.PENDING && paymentCancelled.count !== 1) {
        const currentPayment = await transaction.payment.findUnique({
          where: {
            orderId: order.id,
          },
          select: {
            status: true,
          },
        });

        if (
          currentPayment?.status !== PaymentStatus.CANCELLED &&
          currentPayment?.status !== PaymentStatus.RECONCILIATION_REQUIRED
        ) {
          throw new ConflictException(
            'Payment state changed while expiring the order; expiration was rolled back.',
          );
        }
      }

      await transaction.orderStatusHistory.create({
        data: {
          orderId: order.id,
          actorUserId: null,
          fromStatus: OrderStatus.PENDING_PAYMENT,
          toStatus: OrderStatus.EXPIRED,
          reason: 'Inventory reservation expired',
        },
      });

      return true;
    });
  }

  private async releaseReservedInventory(
    transaction: Prisma.TransactionClient,
    warehouseId: string,
    orderId: string,
    items: Array<{ variantId: string | null; quantity: number }>,
  ): Promise<void> {
    const quantitiesByVariant = await resolveVariantInventoryRequirements(transaction, items);

    for (const [variantId, quantity] of quantitiesByVariant) {
      const inventory = await transaction.inventory.findUnique({
        where: {
          warehouseId_variantId: {
            warehouseId,
            variantId,
          },
        },
      });

      if (!inventory || inventory.reserved < quantity) {
        throw new ConflictException('Reserved inventory is inconsistent while expiring the order.');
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
        throw new ConflictException(
          'Inventory changed while expiring the order; retry is required.',
        );
      }

      await transaction.inventoryMovement.create({
        data: {
          inventoryId: inventory.id,
          actorUserId: null,
          type: InventoryMovementType.RELEASE,
          onHandDelta: 0,
          reservedDelta: -quantity,
          onHandAfter: inventory.onHand,
          reservedAfter: nextReserved,
          reason: 'Order inventory reservation expired',
          referenceType: 'ORDER',
          referenceId: orderId,
        },
      });
    }
  }
}
