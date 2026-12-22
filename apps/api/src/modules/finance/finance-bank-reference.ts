import { BadRequestException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';

export async function lockBankReference(
  tx: Prisma.TransactionClient,
  bankId: string,
  reference: string,
) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`payment-bank:${bankId}`}), hashtext(${reference}))`;
}

export function bankReference(value: string) {
  const clean = value
    .trim()
    .replace(/[۰-۹٠-٩]/g, (digit) => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x06f0 : 0x0660)))
    .toUpperCase();
  if (!/^[A-Z0-9][A-Z0-9-]{2,118}[A-Z0-9]$/.test(clean)) {
    throw new BadRequestException('مرجع یکتای گردش بانک معتبر نیست.');
  }
  return clean;
}

export function hasRefundBankReference(
  tx: Prisma.TransactionClient,
  accountId: string,
  reference: string,
) {
  return tx.refundDisbursement.findUnique({
    where: { referenceKey: `${accountId}:${reference}` },
    select: { id: true },
  });
}
