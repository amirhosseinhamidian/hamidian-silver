import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import type {
  CorrectPlatingExpenseDto,
  CreatePlatingExpenseDto,
  ListPlatingExpensesDto,
  PlatingExpenseDetailDto,
  PlatingExpenseDto,
  PlatingExpenseRangeDto,
  PlatingExpenseReportRowDto,
  PlatingExpenseValuesDto,
  VoidPlatingExpenseDto,
} from './dto/plating-expense.dto';
import { FinanceJournalService } from './finance-journal.service';
import {
  actualDay,
  checkAccount,
  day,
  isoDay,
  ledgerDay,
  range,
  requiredReason,
  validUuid,
} from './finance-movement';

const include = {
  account: { select: { label: true, bank: { select: { bankName: true } } } },
} satisfies Prisma.PlatingExpenseInclude;
type Expense = Prisma.PlatingExpenseGetPayload<{ include: typeof include }>;
const source = 'plating.expense';
const counterpart = { SUPPLY: 'plating:supply-clearing', OPERATING: 'plating:operating-expense' };
const limit = 25;

@Injectable()
export class PlatingExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
  ) {}

  async list(query: ListPlatingExpensesDto) {
    const { from, to } = range(query);
    const search = query.search?.trim();
    const where: Prisma.PlatingExpenseWhereInput = {
      paidDay: { gte: from, lte: to },
      ...(query.account && {
        accountId: query.account.toLowerCase() === 'unassigned' ? null : query.account,
      }),
      ...(search && {
        OR: [
          { note: { contains: search, mode: 'insensitive' } },
          { account: { label: { contains: search, mode: 'insensitive' } } },
          { account: { bank: { bankName: { contains: search, mode: 'insensitive' } } } },
          ...(validUuid(search) ? [{ id: search }] : []),
        ],
      }),
    };
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.platingExpense.count({ where }),
        this.prisma.platingExpense.findMany({
          where,
          include,
          orderBy: [{ paidDay: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { rows: rows.map(present), total, limit };
  }

  async report(query: PlatingExpenseRangeDto) {
    const { from, to } = range(query);
    return this.prisma.$queryRaw<PlatingExpenseReportRowDto[]>`
      SELECT to_char("paidDay", 'YYYY-MM-DD') AS day,
             SUM("amountToman")::text AS "amountToman", SUM("productCount")::text AS "productCount",
             COUNT(*) FILTER (WHERE "productCount" IS NULL)::integer AS "missingCount",
             COUNT(*)::integer AS entries
      FROM "plating_expenses"
      WHERE "voidedAt" IS NULL AND "paidDay" BETWEEN ${from}::date AND ${to}::date
      GROUP BY "paidDay" ORDER BY "paidDay"
    `;
  }

  async detail(id: string): Promise<PlatingExpenseDetailDto> {
    const row = await this.prisma.platingExpense.findUnique({
      where: { id },
      include: { ...include, revisions: { orderBy: { version: 'desc' } } },
    });
    if (!row) throw new NotFoundException('Plating expense was not found.');
    return {
      ...present(row),
      revisions: row.revisions.map(({ version, action, actorId, reason, createdAt, values }) => ({
        version,
        action,
        actorId,
        reason,
        createdAt: createdAt.toISOString(),
        values: values as unknown as PlatingExpenseValuesDto,
      })),
    };
  }

  async create(dto: CreatePlatingExpenseDto, principal: AuthenticatedPrincipal) {
    const id = dto.id.toLowerCase();
    const values = snapshot(dto);
    const row = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, id);
      const replay = await tx.platingExpenseRevision.findUnique({ where: { id } });
      if (replay) {
        assertReplay(replay, id, 1, 'CREATE', null, values);
        return current(tx, id);
      }
      await checkAccount(tx, values.accountId, principal);
      const journalId = await this.post(tx, id, id, values, principal.userId, null);
      return tx.platingExpense.create({
        data: {
          id,
          ...columns(values),
          journalId,
          revisions: {
            create: {
              id,
              version: 1,
              action: 'CREATE',
              actorId: principal.userId,
              values: { ...values },
            },
          },
        },
        include,
      });
    });
    return audited(row, 'CREATE', 'هزینهٔ آبکاری ثبت شد.');
  }

  correct(id: string, dto: CorrectPlatingExpenseDto, principal: AuthenticatedPrincipal) {
    return this.change(id, dto, principal, snapshot(dto));
  }

  void(id: string, dto: VoidPlatingExpenseDto, principal: AuthenticatedPrincipal) {
    return this.change(id, dto, principal, null);
  }

  private async change(
    id: string,
    dto: VoidPlatingExpenseDto,
    principal: AuthenticatedPrincipal,
    newValues: PlatingExpenseValuesDto | null,
  ) {
    id = id.toLowerCase();
    const operationId = dto.id.toLowerCase();
    const reason = requiredReason(dto.reason);
    const action = newValues ? 'CORRECT' : 'VOID';
    const row = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, operationId);
      await tx.$queryRaw`SELECT id FROM plating_expenses WHERE id = ${id}::uuid FOR UPDATE`;
      const expense = await current(tx, id);
      const prior = await tx.platingExpenseRevision.findUnique({ where: { id: operationId } });
      if (prior) {
        assertReplay(prior, id, dto.version + 1, action, reason, newValues);
        return expense;
      }
      if (expense.version !== dto.version || expense.voidedAt) {
        throw new ConflictException(
          'Reload the expense before changing it. Voided expenses are read-only.',
        );
      }

      const previous = valuesOf(expense);
      const values = newValues ?? previous;
      if (newValues && previous.accountId !== values.accountId) {
        await checkAccount(tx, values.accountId, principal);
      }
      const changesPosting =
        !newValues ||
        previous.paidDay !== values.paidDay ||
        previous.accountId !== values.accountId ||
        previous.amountToman !== values.amountToman ||
        previous.purpose !== values.purpose;

      let journalId = expense.journalId;
      if (changesPosting) {
        if (journalId) {
          const at = await ledgerDay(tx, previous.paidDay);
          if (!at || (newValues && !(await ledgerDay(tx, values.paidDay)))) {
            throw new ConflictException(
              'A posted expense cannot move before the accounting start.',
            );
          }
          await this.journal.reverse(tx, journalId, {
            sourceNamespace: 'plating.expense-reversal',
            sourceId: operationId,
            effectiveAt: at,
            actorId: principal.userId,
            evidenceRef: id,
            reason,
          });
        }
        journalId = newValues
          ? await this.post(tx, id, operationId, newValues, principal.userId, reason)
          : null;
      }

      return tx.platingExpense.update({
        where: { id },
        data: {
          ...columns(values),
          journalId,
          voidedAt: newValues ? null : new Date(),
          version: { increment: 1 },
          revisions: {
            create: {
              id: operationId,
              version: dto.version + 1,
              action,
              reason,
              actorId: principal.userId,
              values: { ...values },
            },
          },
        },
        include,
      });
    });
    return audited(
      row,
      'UPDATE',
      newValues ? 'هزینهٔ آبکاری اصلاح شد.' : 'هزینهٔ آبکاری ابطال شد.',
    );
  }

  private async post(
    tx: Prisma.TransactionClient,
    id: string,
    operationId: string,
    values: PlatingExpenseValuesDto,
    actorId: string,
    reason: string | null,
  ) {
    if (!values.accountId) return null;
    const at = await ledgerDay(tx, values.paidDay);
    if (!at) return null;
    const amountToman = BigInt(values.amountToman);
    const event = await this.journal.post(tx, {
      sourceNamespace: source,
      sourceId: operationId,
      kind: 'PLATING_EXPENSE',
      evidenceRef: id,
      effectiveAt: at,
      paidAt: at,
      actorId,
      reason,
      postings: [
        { accountRef: counterpart[values.purpose], side: 'DEBIT', amountToman },
        { accountRef: `finance-account:${values.accountId}`, side: 'CREDIT', amountToman },
      ],
    });
    return event.id;
  }
}

async function current(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.platingExpense.findUnique({ where: { id }, include });
  if (!row) throw new NotFoundException('Plating expense was not found.');
  return row;
}

async function lockOperation(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087688, hashtext(${id}::uuid::text))`;
}

function assertReplay(
  row: {
    expenseId: string;
    version: number;
    action: string;
    reason: string | null;
    values: unknown;
  },
  id: string,
  version: number,
  action: string,
  reason: string | null,
  values: PlatingExpenseValuesDto | null,
) {
  if (
    row.expenseId !== id ||
    row.version !== version ||
    row.action !== action ||
    row.reason !== reason ||
    (values && !isDeepStrictEqual(row.values, values))
  ) {
    throw new ConflictException('The operation ID was already used with different values.');
  }
}

function snapshot(dto: CreatePlatingExpenseDto): PlatingExpenseValuesDto {
  actualDay(dto.paidDay);
  if (dto.serviceDay) actualDay(dto.serviceDay);
  return {
    accountId: dto.accountId?.toLowerCase() ?? null,
    paidDay: dto.paidDay,
    serviceDay: dto.serviceDay ?? null,
    amountToman: dto.amountToman,
    productCount: dto.productCount ?? null,
    purpose: dto.purpose ?? 'SUPPLY',
    note: dto.note?.trim() || null,
  };
}

function columns(values: PlatingExpenseValuesDto) {
  return {
    ...values,
    paidDay: day(values.paidDay),
    serviceDay: values.serviceDay ? day(values.serviceDay) : null,
    amountToman: BigInt(values.amountToman),
  };
}

function valuesOf(row: Expense): PlatingExpenseValuesDto {
  return {
    accountId: row.accountId,
    paidDay: isoDay(row.paidDay),
    serviceDay: row.serviceDay && isoDay(row.serviceDay),
    amountToman: String(row.amountToman),
    productCount: row.productCount,
    purpose: row.purpose,
    note: row.note,
  };
}

function present(row: Expense): PlatingExpenseDto {
  return {
    ...valuesOf(row),
    id: row.id,
    accountLabel: row.account?.label ?? row.account?.bank?.bankName ?? null,
    posted: !!row.journalId,
    version: row.version,
    voidedAt: row.voidedAt?.toISOString() ?? null,
  };
}

function audited(row: Expense, operationType: 'CREATE' | 'UPDATE', title: string) {
  return attachHumanAuditEvent(present(row), {
    title,
    operationType,
    entityName: null,
    changes: [],
  });
}
