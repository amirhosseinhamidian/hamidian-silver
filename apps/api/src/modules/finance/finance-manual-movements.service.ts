import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import type {
  CorrectManualMovementDto,
  CreateManualMovementDto,
  ManualAmountDto,
  ManualDetailDto,
  ManualMovementDto,
  VoidManualMovementDto,
} from './dto/finance-cash-flow.dto';
import { bankReference, hasRefundBankReference, lockBankReference } from './finance-bank-reference';
import { FinanceJournalService } from './finance-journal.service';
import {
  actualDay,
  checkAccount,
  isoDay,
  ledgerDay,
  requiredReason,
  todayAccountingDay,
} from './finance-movement';

const include = {
  reference: { select: { reference: true } },
} satisfies Prisma.FinanceManualMovementInclude;
type Movement = Prisma.FinanceManualMovementGetPayload<{ include: typeof include }>;
type Values = Pick<ManualMovementDto, 'paidDay' | 'amountToman' | 'reason'> & {
  similarityReason: string | null;
};
const kinds = {
  TRANSFER: 'INTERNAL_TRANSFER',
  NON_OPERATING_RECEIPT: 'NON_OPERATING_RECEIPT',
  OWNER_WITHDRAWAL: 'OWNER_WITHDRAWAL',
} as const;

@Injectable()
export class FinanceManualMovementsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
  ) {}

  async detail(id: string): Promise<ManualDetailDto> {
    const row = await this.prisma.financeManualMovement.findUnique({
      where: { id },
      include: { ...include, revisions: { orderBy: { version: 'desc' } } },
    });
    if (!row) throw new NotFoundException('Financial movement was not found.');
    return {
      ...present(row),
      revisions: row.revisions.map(({ version, actorId, action, createdAt, values }) => {
        const stored = values as unknown as Values;
        return {
          version,
          actorId,
          action,
          createdAt: createdAt.toISOString(),
          reason: stored.reason,
          amountToman: stored.amountToman,
          paidDay: stored.paidDay,
          similarityReason: stored.similarityReason,
        };
      }),
    };
  }

  async create(dto: CreateManualMovementDto, actor: AuthenticatedPrincipal) {
    const id = dto.id.toLowerCase();
    const fromAccountId = dto.fromAccountId?.toLowerCase() ?? null;
    const toAccountId = dto.toAccountId?.toLowerCase() ?? null;
    const reference = dto.reference?.trim() ? bankReference(dto.reference) : null;
    const values = { ...snapshot(dto), kind: dto.kind, fromAccountId, toAccountId, reference };
    if (
      !(dto.kind === 'TRANSFER' && fromAccountId && toAccountId && fromAccountId !== toAccountId) &&
      !(dto.kind === 'NON_OPERATING_RECEIPT' && !fromAccountId && toAccountId) &&
      !(dto.kind === 'OWNER_WITHDRAWAL' && fromAccountId && !toAccountId)
    ) {
      throw new BadRequestException('Select the correct financial accounts for this movement.');
    }
    const row = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, id);
      if (await replay(tx, id, id, 1, 'CREATE', values)) return current(tx, id);

      enforceDay(values.paidDay, actor);
      const ids = await lockAccounts(tx, fromAccountId, toAccountId);
      for (const accountId of ids) await checkAccount(tx, accountId, actor);
      const referenceAccount = fromAccountId ?? toAccountId;
      if (reference && referenceAccount) await claimReference(tx, referenceAccount, reference);
      await guardSimilarity(tx, ids, values, actor);
      const journalId = await this.post(
        tx,
        id,
        id,
        values.kind,
        fromAccountId,
        toAccountId,
        values,
        actor,
      );
      return tx.financeManualMovement.create({
        data: {
          id,
          kind: dto.kind,
          fromAccountId,
          toAccountId,
          paidDay: actualDay(values.paidDay),
          amountToman: BigInt(values.amountToman),
          reason: values.reason,
          journalId,
          ...(reference &&
            referenceAccount && {
              reference: { create: { accountId: referenceAccount, reference } },
            }),
          revisions: {
            create: { id, version: 1, actorId: actor.userId, action: 'CREATE', values },
          },
        },
        include,
      });
    });
    return audit(row, 'CREATE', 'گردش مستقل ثبت شد.');
  }

  correct(id: string, dto: CorrectManualMovementDto, actor: AuthenticatedPrincipal) {
    return this.change(id, dto, actor, snapshot(dto));
  }

  void(id: string, dto: VoidManualMovementDto, actor: AuthenticatedPrincipal) {
    return this.change(id, dto, actor, null);
  }

  private async change(
    id: string,
    dto: VoidManualMovementDto,
    actor: AuthenticatedPrincipal,
    change: Values | null,
  ) {
    id = id.toLowerCase();
    const operation = dto.id.toLowerCase();
    const reason = requiredReason(dto.reason);
    const action = change ? 'CORRECT' : 'VOID';
    const row = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, operation);
      await tx.$queryRaw`SELECT id FROM finance_manual_movements WHERE id = ${id}::uuid FOR UPDATE`;
      const before = await current(tx, id);
      const priorDay = isoDay(before.paidDay);
      const values = change ?? {
        reason,
        amountToman: String(before.amountToman),
        paidDay: priorDay,
        similarityReason: null,
      };
      if (await replay(tx, operation, id, dto.version + 1, action, values)) return before;
      if (before.version !== dto.version || before.voidedAt)
        throw new ConflictException('Reload before changing a posted movement.');
      enforceDay(priorDay, actor);
      enforceDay(values.paidDay, actor);
      const ids = await lockAccounts(tx, before.fromAccountId, before.toAccountId);
      let journalId = before.journalId;
      const changed =
        values.paidDay !== priorDay || BigInt(values.amountToman) !== before.amountToman;
      if (!change || changed) {
        if (change) await guardSimilarity(tx, ids, values, actor, id);
        const effectiveAt = await ledgerDay(tx, priorDay);
        if (!effectiveAt)
          throw new ConflictException('The movement is outside the accounting period.');
        await this.journal.reverse(tx, journalId, {
          sourceNamespace: 'manual.cash-reversal',
          sourceId: operation,
          effectiveAt,
          reason,
          actorId: actor.userId,
          evidenceRef: id,
        });
        if (change)
          journalId = await this.post(
            tx,
            id,
            operation,
            before.kind,
            before.fromAccountId,
            before.toAccountId,
            values,
            actor,
          );
      }
      return tx.financeManualMovement.update({
        where: { id },
        include,
        data: {
          paidDay: actualDay(values.paidDay),
          amountToman: BigInt(values.amountToman),
          reason: change ? reason : before.reason,
          version: { increment: 1 },
          journalId,
          voidedAt: change ? null : new Date(),
          revisions: {
            create: {
              id: operation,
              version: dto.version + 1,
              actorId: actor.userId,
              action,
              values: { ...values },
            },
          },
        },
      });
    });
    return audit(row, 'UPDATE', change ? 'گردش مستقل اصلاح شد.' : 'گردش مستقل ابطال شد.');
  }

  private async post(
    tx: Prisma.TransactionClient,
    id: string,
    operation: string,
    kind: ManualMovementDto['kind'],
    from: string | null,
    to: string | null,
    values: Values,
    actor: AuthenticatedPrincipal,
  ) {
    const effectiveAt = await ledgerDay(tx, values.paidDay);
    if (!effectiveAt)
      throw new ConflictException('Start accounting before recording movements for this date.');
    const amountToman = BigInt(values.amountToman);
    const recorded = await this.journal.post(tx, {
      sourceNamespace: 'manual.cash',
      sourceId: operation,
      kind: kinds[kind],
      effectiveAt,
      paidAt: effectiveAt,
      actorId: actor.userId,
      reason: values.reason,
      evidenceRef: id,
      postings: [
        {
          accountRef: to ? `finance-account:${to}` : 'equity:owner-withdrawals',
          side: 'DEBIT',
          amountToman,
        },
        {
          accountRef: from ? `finance-account:${from}` : 'receipt:non-operating',
          side: 'CREDIT',
          amountToman,
        },
      ],
    });
    return recorded.id;
  }
}

function snapshot(dto: ManualAmountDto): Values {
  actualDay(dto.paidDay);
  return {
    paidDay: dto.paidDay,
    amountToman: dto.amountToman,
    reason: requiredReason(dto.reason),
    similarityReason: dto.similarityReason?.trim() ? requiredReason(dto.similarityReason) : null,
  };
}

function enforceDay(value: string, actor: AuthenticatedPrincipal) {
  if (
    value < todayAccountingDay() &&
    !actor.permissionCodes.includes(PERMISSION_CODES.FINANCE_APPROVE)
  ) {
    throw new ForbiddenException('Backdating requires financial approval permission.');
  }
}

async function lockOperation(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087690, hashtext(${id}::uuid::text))`;
}

async function lockAccounts(tx: Prisma.TransactionClient, from: string | null, to: string | null) {
  const ids = [from, to].filter((id): id is string => !!id).sort();
  const rows = await tx.$queryRaw<{ id: string; kind: string }[]>`
    SELECT id, kind FROM finance_accounts WHERE id IN (${Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`))})
    ORDER BY id FOR NO KEY UPDATE
  `;
  if (rows.length !== ids.length || rows.some(({ kind }) => kind === 'GATEWAY')) {
    throw new BadRequestException(
      'Choose bank or cash accounts. Use gateway settlement for clearing accounts.',
    );
  }
  return ids;
}

async function claimReference(tx: Prisma.TransactionClient, accountId: string, reference: string) {
  await lockBankReference(tx, accountId, reference);
  const used = await tx.financeManualReference.findUnique({
    where: { accountId_reference: { accountId, reference } },
  });
  const receipt = await tx.paymentReceiptProof.findUnique({
    where: { issuer_reference: { issuer: `bank:${accountId}`, reference } },
  });
  const settlement = await tx.paymentGatewaySettlement.findUnique({
    where: { bankAccountId_bankRef: { bankAccountId: accountId, bankRef: reference } },
  });
  if (used || receipt || settlement || (await hasRefundBankReference(tx, accountId, reference)))
    throw new ConflictException('این مرجع قطعی قبلاً ثبت شده است.');
}

async function guardSimilarity(
  tx: Prisma.TransactionClient,
  ids: string[],
  values: Values,
  actor: AuthenticatedPrincipal,
  exclude?: string,
) {
  const accounts = Prisma.join(ids.map((id) => Prisma.sql`${id}::uuid`));
  const excluded = exclude ? Prisma.sql`AND id <> ${exclude}::uuid` : Prisma.empty;
  const amount = BigInt(values.amountToman);
  const [row] = await tx.$queryRaw<{ similar: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM finance_manual_movements WHERE "voidedAt" IS NULL AND "paidDay" = ${values.paidDay}::date
        AND "amountToman" = ${amount} AND ("fromAccountId" IN (${accounts}) OR "toAccountId" IN (${accounts})) ${excluded}
      UNION ALL SELECT 1 FROM payment_receipt_proofs WHERE "accountId" IN (${accounts}) AND "amountToman" = ${amount}
        AND "effectiveAt" >= (${values.paidDay}::date::timestamp AT TIME ZONE 'Asia/Tehran')
        AND "effectiveAt" < ((${values.paidDay}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
      UNION ALL SELECT 1 FROM payment_gateway_settlements WHERE "bankAccountId" IN (${accounts}) AND "netToman" = ${amount}
        AND "settledAt" >= (${values.paidDay}::date::timestamp AT TIME ZONE 'Asia/Tehran')
        AND "settledAt" < ((${values.paidDay}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')
      UNION ALL SELECT 1 FROM supplier_transfers WHERE "accountId" IN (${accounts}) AND "amountToman" = ${amount} AND "paidDay" = ${values.paidDay}::date
      UNION ALL SELECT 1 FROM supplier_transfer_returns WHERE "accountId" IN (${accounts}) AND "amountToman" = ${amount} AND "returnedDay" = ${values.paidDay}::date
      UNION ALL SELECT 1 FROM plating_expenses WHERE "accountId" IN (${accounts}) AND "amountToman" = ${amount} AND "paidDay" = ${values.paidDay}::date AND "voidedAt" IS NULL
      UNION ALL SELECT 1 FROM current_expenses WHERE "accountId" IN (${accounts}) AND "amountToman" = ${amount} AND "paidDay" = ${values.paidDay}::date
    ) AS similar
  `;
  if (
    row.similar &&
    (!values.similarityReason || !actor.permissionCodes.includes(PERMISSION_CODES.FINANCE_APPROVE))
  ) {
    throw new ConflictException({
      message: 'گردش مشابه پیدا شد. برای ادامه دلیل و مجوز تأیید لازم است.',
      code: 'SIMILAR_FINANCE_MOVEMENT',
    });
  }
}

async function replay(
  tx: Prisma.TransactionClient,
  op: string,
  id: string,
  version: number,
  action: string,
  values: object,
) {
  const row = await tx.financeManualRevision.findUnique({ where: { id: op } });
  if (!row) return false;
  if (
    row.movementId !== id ||
    row.version !== version ||
    row.action !== action ||
    !isDeepStrictEqual(row.values, values)
  ) {
    throw new ConflictException('This operation ID was already used.');
  }
  return true;
}

async function current(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.financeManualMovement.findUnique({ where: { id }, include });
  if (!row) throw new NotFoundException('Financial movement was not found.');
  return row;
}

function present(row: Movement): ManualMovementDto {
  return {
    id: row.id,
    kind: row.kind,
    reason: row.reason,
    amountToman: String(row.amountToman),
    paidDay: isoDay(row.paidDay),
    version: row.version,
    fromAccountId: row.fromAccountId,
    toAccountId: row.toAccountId,
    reference: row.reference?.reference ?? null,
    voidedAt: row.voidedAt?.toISOString() ?? null,
  };
}

function audit(row: Movement, operationType: 'CREATE' | 'UPDATE', title: string) {
  return attachHumanAuditEvent(present(row), {
    title,
    operationType,
    entityName: null,
    changes: [],
  });
}
