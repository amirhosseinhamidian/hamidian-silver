import type { Prisma } from '../../generated/prisma/client';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { socialOrderChannels } from './order-channel';

export const settledOrdersAwaitingFulfillment = {
  status: { in: ['PAID', 'PROCESSING'] },
  payment: { is: { status: 'PAID' } },
} satisfies Prisma.OrderWhereInput;

export const verifiedOrderDeposit = {
  status: 'VERIFIED',
  amountToman: { gt: 0 },
  receiptProof: { is: { unallocated: false } },
} satisfies Prisma.PaymentAttemptWhereInput;

export const socialOrderWithDeposit = {
  status: 'PENDING_PAYMENT',
  channel: { in: [...socialOrderChannels] },
  payment: {
    is: {
      status: { in: ['PENDING', 'AWAITING_REVIEW'] },
      attempts: { some: verifiedOrderDeposit },
    },
  },
} satisfies Prisma.OrderWhereInput;

export const orderOperationsStaff: Prisma.UserWhereInput = {
  isActive: true,
  deletedAt: null,
  roles: {
    some: {
      role: {
        isActive: true,
        deletedAt: null,
        permissions: { some: { permission: { code: PERMISSION_CODES.ORDERS_STATUS_WRITE } } },
      },
    },
  },
};
