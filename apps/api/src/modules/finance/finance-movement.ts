import { BadRequestException, ForbiddenException } from '@nestjs/common';
import type { Prisma } from '../../generated/prisma/client';
import type { FinanceJournalService, PostFinanceJournalEvent } from './finance-journal.service';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES } from '../authorization/rbac.constants';

const tehranToday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' });

export async function ledgerDay(tx: Prisma.TransactionClient, value: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
  const [result] = await tx.$queryRaw<{ effectiveAt: Date }[]>`
    SELECT (${value}::date::timestamp AT TIME ZONE 'Asia/Tehran') AS "effectiveAt"
    FROM finance_openings WHERE id = 1
      AND "startAt" <= (${value}::date::timestamp AT TIME ZONE 'Asia/Tehran')
  `;
  return result?.effectiveAt ?? null;
}

export async function checkAccount(
  tx: Prisma.TransactionClient,
  id: string | null,
  principal: AuthenticatedPrincipal,
) {
  if (!id) return;
  if (!principal.permissionCodes.includes(PERMISSION_CODES.FINANCE_ACCOUNTS_SELECT)) {
    throw new ForbiddenException('Account selection permission is required.');
  }
  await tx.$queryRaw`SELECT id FROM finance_accounts WHERE id = ${id}::uuid FOR SHARE`;
  const account = await tx.financeAccount.findFirst({
    where: { id, isActive: true, OR: [{ bankId: null }, { bank: { archivedAt: null } }] },
    select: { id: true },
  });
  if (!account) throw new BadRequestException('Select an active financial account.');
}

export function requiredReason(value: string) {
  const reason = value.trim();
  if (!reason || reason.includes('\0'))
    throw new BadRequestException('A valid reason is required.');
  return reason;
}

export function day(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || isoDay(date) !== value) {
    throw new BadRequestException('The date is invalid.');
  }
  return date;
}

export function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

export function todayAccountingDay() {
  return tehranToday.format(new Date());
}

export function actualDay(value: string) {
  const date = day(value);
  if (value > todayAccountingDay()) {
    throw new BadRequestException('An actual movement cannot be dated in the future.');
  }
  return date;
}

export function range(query: { from: string; to: string }) {
  const from = day(query.from);
  const to = day(query.to);
  if (from > to || to.getTime() - from.getTime() > 366 * 86400000) {
    throw new BadRequestException('Select a valid date range of at most 367 days.');
  }
  return { from, to };
}

export function validUuid(value: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

// The source keeps its own civil payment date and the ledger keeps the matching Tehran instant.
export async function postAccountPayment(
  tx: Prisma.TransactionClient,
  journal: FinanceJournalService,
  payment: { accountId: string | null; paidDay: string; amountToman: string },
  debitAccount: string,
  source: Omit<PostFinanceJournalEvent, 'effectiveAt' | 'paidAt' | 'postings'>,
) {
  if (!payment.accountId) return null;
  const at = await ledgerDay(tx, payment.paidDay);
  if (!at) return null;
  const amountToman = BigInt(payment.amountToman);
  return journal.post(tx, {
    ...source,
    effectiveAt: at,
    paidAt: at,
    postings: [
      { accountRef: debitAccount, side: 'DEBIT', amountToman },
      { accountRef: `finance-account:${payment.accountId}`, side: 'CREDIT', amountToman },
    ],
  });
}
