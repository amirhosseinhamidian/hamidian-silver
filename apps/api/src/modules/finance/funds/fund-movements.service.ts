import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { FinanceFundMovement, Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../../audit/audit-event';
import type { AuthenticatedPrincipal } from '../../authorization/authorization.types';
import { PERMISSION_CODES } from '../../authorization/rbac.constants';
import {
  FinanceDocumentsService,
  validateFinanceDocument,
  type FinanceDocumentUpload,
} from '../finance-documents.service';
import { FinanceJournalService, type PostFinanceJournalEvent } from '../finance-journal.service';
import { actualDay, checkAccount, isoDay, ledgerDay, requiredReason } from '../finance-movement';
import {
  calculateFundMovement,
  fundMovementInput,
  type FundMovementInput,
} from './fund-movement-calculation';
import type {
  FundMovementDto,
  FundMovementLegDto,
  RecordFundMovementDto,
  ReverseFundMovementDto,
} from './fund-movements.dto';
import { parseQuantity, quantityScale } from './fund-valuation';

const pageSize = 25;
const includeReversal = { reversedBy: { select: { id: true } } } as const;
type Tx = Prisma.TransactionClient;

@Injectable()
export class FundMovementsService {
  constructor(
    private readonly db: PrismaService,
    private readonly journal: FinanceJournalService,
    private readonly documents: FinanceDocumentsService,
  ) {}

  async list(fundId: string, page: number) {
    return this.db.$transaction(
      async (tx) => {
        if (!(await tx.financeFund.count({ where: { id: fundId } })))
          throw new NotFoundException('Fund was not found.');
        const where = belongsTo(fundId);
        const rows = await tx.financeFundMovement.findMany({
          where,
          include: includeReversal,
          orderBy: [{ day: 'desc' }, { sequence: 'desc' }],
          take: pageSize,
          skip: (page - 1) * pageSize,
        });
        const total = await tx.financeFundMovement.count({ where });
        return {
          rows: rows.map((row) => presentFundMovement(row, Boolean(row.reversedBy))),
          total,
          limit: pageSize,
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async record(
    fundId: string,
    dto: RecordFundMovementDto,
    actor: AuthenticatedPrincipal,
    files: FinanceDocumentUpload[],
  ) {
    if (files.length && !actor.permissionCodes.includes(PERMISSION_CODES.FINANCE_DOCUMENTS_WRITE)) {
      throw new ForbiddenException('Document write permission is required.');
    }
    const { purchaseValue, actualRate, ...fields } = fundMovementInput(fundId, dto);
    const fileHashes = [
      ...new Set(files.map((file) => validateFinanceDocument(file).contentHash)),
    ].sort();
    const hash = requestHash({
      ...fields,
      purchaseValue: purchaseValue?.toString(),
      actualRate,
      fileHashes,
    });
    const result = await this.db.$transaction(async (tx) => {
      const existing = await replay(tx, fields.id, hash, actor.userId);
      if (existing) return existing;
      const funds = await lockFunds(tx, fields.fundId, fields.targetFundId);
      await ensureDate(tx, funds, fields.day);
      await checkAccount(tx, fields.accountId, actor);
      const at = await financialDate(tx, fields.day);
      const holdings = await tx.financeFundPosition.findMany({ where: { fundId: { in: funds } } });
      const movement = calculateFundMovement({ ...fields, purchaseValue, actualRate }, holdings);
      const postings = journalPostings(fields, movement);
      const journalId =
        at && postings.length
          ? (
              await this.journal.post(
                tx,
                journalSource(fields.id, at, actor.userId, fields.reason, postings),
              )
            ).id
          : null;
      await savePositions(tx, movement.legs);
      const row = await tx.financeFundMovement.create({
        data: {
          ...fields,
          ...movement,
          requestHash: hash,
          actorId: actor.userId,
          journalId,
          legs: movement.legs.map((leg) => ({ ...leg })),
        },
      });
      if (files.length) await this.documents.attachFundDocuments(tx, row.id, actor.userId, files);
      return presentFundMovement(row);
    });
    return audited(result, 'گردش صندوق ثبت شد.');
  }

  async reverse(fundId: string, movementId: string, dto: ReverseFundMovementDto, actorId: string) {
    const id = dto.id.toLowerCase();
    const day = actualDay(dto.day);
    const reason = requiredReason(dto.reason);
    const hash = requestHash({ fundId, movementId, id, day, reason });
    const result = await this.db.$transaction(async (tx) => {
      const existing = await replay(tx, id, hash, actorId);
      if (existing) return existing;
      const original = await findMovement(tx, fundId, movementId);
      if (original.kind === 'REVERSAL')
        throw new ConflictException('A reversal cannot itself be reversed.');
      const funds = await lockFunds(tx, original.fundId, original.targetFundId);
      await ensureDate(tx, funds, day);
      const latest = await tx.financeFundMovement.findFirst({
        where: {
          OR: [{ fundId: { in: funds } }, { targetFundId: { in: funds } }],
          kind: { not: 'REVERSAL' },
          reversedBy: null,
        },
        orderBy: { sequence: 'desc' },
        select: { id: true },
      });
      if (latest?.id !== original.id) {
        throw new ConflictException(
          'Only the latest unreversed movement of the affected funds can be reversed.',
        );
      }
      const at = await financialDate(tx, day);
      const legs = (original.legs as unknown as FundMovementLegDto[]).map((leg) => ({
        ...leg,
        before: leg.after,
        after: leg.before,
        beforeCostToman: leg.afterCostToman,
        afterCostToman: leg.beforeCostToman,
      }));
      let journalId = null;
      if (original.journalId) {
        if (!at) throw new ConflictException('The reversal date must be covered by accounting.');
        journalId = (
          await this.journal.reverse(tx, original.journalId, {
            sourceNamespace: 'fund.movement',
            sourceId: id,
            effectiveAt: at,
            actorId,
            reason,
          })
        ).id;
      }
      await savePositions(tx, legs);
      const row = await tx.financeFundMovement.create({
        data: {
          id,
          fundId: original.fundId,
          targetFundId: original.targetFundId,
          kind: 'REVERSAL',
          day,
          reason,
          actorId,
          requestHash: hash,
          asset: original.asset,
          quantity: original.quantity,
          targetAsset: original.targetAsset,
          targetQuantity: original.targetQuantity,
          feeAsset: original.feeAsset,
          feeQuantity: original.feeQuantity,
          sourceCostToman: original.sourceCostToman,
          targetCostToman: original.targetCostToman,
          feeCostToman: original.feeCostToman,
          transactionRate: original.transactionRate,
          journalId,
          reversalOfId: original.id,
          legs: legs.map((leg) => ({ ...leg })),
        },
      });
      return presentFundMovement(row);
    });
    return audited(result, 'سند جبرانی گردش صندوق ثبت شد.');
  }

  async listDocuments(fundId: string, movementId: string) {
    const row = await findMovement(this.db, fundId, movementId);
    return this.db.financeDocument.findMany({
      where: { fundMovementId: row.id },
      select: { id: true, mimeType: true, sizeBytes: true, createdAt: true },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
  }

  async download(fundId: string, movementId: string, documentId: string) {
    const row = await findMovement(this.db, fundId, movementId);
    return this.documents.downloadFundDocument(row.id, documentId);
  }
}

function belongsTo(fundId: string) {
  return { OR: [{ fundId }, { targetFundId: fundId }] };
}

async function findMovement(tx: Tx, fundId: string, id: string) {
  const row = await tx.financeFundMovement.findFirst({ where: { id, ...belongsTo(fundId) } });
  if (!row) throw new NotFoundException('Fund movement was not found.');
  return row;
}

async function replay(tx: Tx, id: string, hash: string, actorId: string) {
  // The request key is serialized before acquiring fund rows in ascending UUID order.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087691, hashtext(${id}::uuid::text))`;
  const row = await tx.financeFundMovement.findUnique({ where: { id }, include: includeReversal });
  if (!row) return null;
  if (row.actorId !== actorId || row.requestHash !== hash)
    throw new ConflictException('This movement id already belongs to another request.');
  return presentFundMovement(row, Boolean(row.reversedBy));
}

async function lockFunds(tx: Tx, fundId: string, targetFundId: string | null) {
  const ids = targetFundId ? [fundId, targetFundId] : [fundId];
  const locked = await tx.$queryRaw<{ id: string; archivedAt: Date | null }[]>`
    SELECT id, "archivedAt" FROM finance_funds
    WHERE id = ANY(${ids}::uuid[]) ORDER BY id FOR UPDATE
  `;
  if (locked.length !== ids.length) throw new NotFoundException('Fund was not found.');
  if (locked.some(({ archivedAt }) => archivedAt)) throw new ConflictException('Fund is archived.');
  return ids;
}

async function ensureDate(tx: Tx, funds: string[], day: Date) {
  const latest = await tx.financeFundMovement.findFirst({
    where: { OR: [{ fundId: { in: funds } }, { targetFundId: { in: funds } }] },
    orderBy: { day: 'desc' },
    select: { day: true },
  });
  if (latest && latest.day > day)
    throw new ConflictException('The date precedes an existing movement in an affected fund.');
}

async function financialDate(tx: Tx, day: Date) {
  const at = await ledgerDay(tx, isoDay(day));
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 35)`;
  const locked = await tx.financePeriod.findFirst({
    where: { startDay: { lte: day }, endDay: { gt: day }, closedAt: { not: null } },
    select: { startDay: true },
  });
  if (locked) throw new ConflictException('The financial period is closed.');
  return at;
}

async function savePositions(tx: Tx, legs: FundMovementLegDto[]) {
  for (const leg of legs) {
    const { fundId, asset } = leg;
    const current = await tx.financeFundPosition.findUnique({
      where: { fundId_asset: { fundId, asset } },
    });
    if (
      (current?.quantity.toFixed() ?? '0') !== leg.before ||
      (current ? (current.costBasisToman?.toString() ?? null) : '0') !== leg.beforeCostToman
    ) {
      throw new ConflictException('A fund position no longer matches the movement snapshot.');
    }
    const position = {
      quantity: leg.after,
      costBasisToman: leg.afterCostToman === null ? null : BigInt(leg.afterCostToman),
    };
    await tx.financeFundPosition.upsert({
      where: { fundId_asset: { fundId, asset } },
      create: { fundId, asset, ...position },
      update: position,
    });
  }
}

type Postings = PostFinanceJournalEvent['postings'][number][];

function journalPostings(
  input: Omit<FundMovementInput, 'purchaseValue' | 'actualRate'>,
  movement: ReturnType<typeof calculateFundMovement>,
): Postings {
  const { sourceCostToman, targetCostToman, feeCostToman } = movement;
  const fund = (id: string, asset: string) => `asset:fund:${id}:${asset.toLowerCase()}`;
  const from = fund(input.fundId, input.asset);
  const counterparty = input.accountId
    ? 'finance-account:' + input.accountId
    : 'asset:fund-external-custody';
  const postings: Postings = [];
  function line(accountRef: string, side: 'DEBIT' | 'CREDIT', amountToman: bigint) {
    if (amountToman > 0n) postings.push({ accountRef, side, amountToman });
  }
  if (input.kind === 'DEPOSIT' && targetCostToman !== null) {
    line(from, 'DEBIT', targetCostToman);
    line(counterparty, 'CREDIT', targetCostToman);
  }
  if (input.kind === 'WITHDRAW' && sourceCostToman !== null) {
    // Toman is carried at face value. A linked payout is the actual cash movement.
    const payout =
      input.asset === 'TOMAN' ? parseQuantity(input.quantity) / quantityScale : sourceCostToman;
    line(counterparty, 'DEBIT', payout);
    line(from, 'CREDIT', sourceCostToman);
    addVariance(payout - sourceCostToman);
  }
  if (input.targetFundId && sourceCostToman !== null) {
    line(fund(input.targetFundId, input.asset), 'DEBIT', sourceCostToman);
    line(from, 'CREDIT', sourceCostToman);
  }
  if (input.targetAsset && sourceCostToman !== null && targetCostToman !== null) {
    line(fund(input.fundId, input.targetAsset), 'DEBIT', targetCostToman);
    line(from, 'CREDIT', sourceCostToman);
    addVariance(targetCostToman - sourceCostToman);
  }
  if (input.feeAsset && feeCostToman !== null) {
    line('fund:conversion-fee', 'DEBIT', feeCostToman);
    line(fund(input.fundId, input.feeAsset), 'CREDIT', feeCostToman);
  }
  return postings;

  function addVariance(difference: bigint) {
    if (difference > 0n) line('fund:conversion-variance', 'CREDIT', difference);
    if (difference < 0n) line('fund:conversion-variance', 'DEBIT', -difference);
  }
}

function journalSource(
  id: string,
  at: Date,
  actorId: string,
  reason: string | null,
  postings: Postings,
): PostFinanceJournalEvent {
  return {
    sourceNamespace: 'fund.movement',
    sourceId: id,
    kind: 'FUND_MOVEMENT',
    effectiveAt: at,
    actorId,
    reason,
    postings,
  };
}

function requestHash(input: object) {
  return createHash('sha256').update(JSON.stringify(input)).digest('hex');
}

export function presentFundMovement(
  row: FinanceFundMovement & { reversedBy?: { id: string } | null },
  reversed = false,
): FundMovementDto {
  const { requestHash: _hash, sequence: _sequence, reversedBy: _reversedBy, ...record } = row;
  return {
    ...record,
    day: isoDay(row.day),
    quantity: row.quantity.toFixed(),
    targetQuantity: row.targetQuantity?.toFixed() ?? null,
    feeQuantity: row.feeQuantity?.toFixed() ?? null,
    transactionRate: row.transactionRate?.toFixed() ?? null,
    sourceCostToman: row.sourceCostToman?.toString() ?? null,
    targetCostToman: row.targetCostToman?.toString() ?? null,
    feeCostToman: row.feeCostToman?.toString() ?? null,
    legs: row.legs as unknown as FundMovementLegDto[],
    recordedAt: row.recordedAt.toISOString(),
    reversed,
  };
}

function audited(result: FundMovementDto, title: string) {
  return attachHumanAuditEvent(result, {
    title,
    operationType: 'CREATE',
    entityName: result.id,
    changes: [{ field: 'kind', label: 'نوع گردش', before: null, after: result.kind }],
  });
}
