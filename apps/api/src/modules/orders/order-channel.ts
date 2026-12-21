import type { Prisma } from '../../generated/prisma/client';
import { OrderChannel } from '../../generated/prisma/enums';

export const socialOrderChannels = [
  OrderChannel.INSTAGRAM,
  OrderChannel.TELEGRAM,
  OrderChannel.WHATSAPP,
  OrderChannel.BALE,
] as const;

export function isSocialOrderChannel(channel: OrderChannel | undefined): boolean {
  return socialOrderChannels.some((candidate) => candidate === channel);
}

export const orderChannelFilters = [
  OrderChannel.WEBSITE,
  'SOCIAL',
  ...socialOrderChannels,
] as const;

export function customerOrderOwnership(userId: string): Prisma.OrderWhereInput {
  return {
    userId,
    OR: [
      { channel: OrderChannel.WEBSITE },
      { user: { phoneVerifiedAt: { not: null }, isActive: true, deletedAt: null } },
    ],
  };
}
