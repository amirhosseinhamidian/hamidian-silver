import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import type {
  CorrectCurrentExpenseDto,
  CreateCurrentExpenseDto,
  CurrentExpenseDetailDto,
  CurrentExpenseDto,
  CurrentExpenseRangeDto,
  CurrentExpenseReportRowDto,
  CurrentExpenseValuesDto,
  ListCurrentExpensesDto,
} from './dto/current-expense.dto';
import { FinanceJournalService } from './finance-journal.service';
import {
  actualDay,
  checkAccount,
  day,
  isoDay,
  ledgerDay,
  postAccountPayment,
  range,
  requiredReason,
  validUuid,
} from './finance-movement';

const include = {
  category: { select: { name: true } },
  account: { select: { label: true, bank: { select: { bankName: true } } } },
} satisfies Prisma.CurrentExpenseInclude;
type Expense = Prisma.CurrentExpenseGetPayload<{ include: typeof include }>;
const limit = 25;

@Injectable()
export class CurrentExpensesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
  ) {}

  async list(query: ListCurrentExpensesDto) {
    const { from, to } = range(query);
    const search = query.search?.trim();
    const where: Prisma.CurrentExpenseWhereInput = {
      kind: query.kind,
      paidDay: { gte: from, lte: to },
      categoryId: query.categoryId,
      ...(query.account && {
        accountId: query.account.toLowerCase() === 'unassigned' ? null : query.account,
      }),
      ...(search && {
        OR: [
          { description: { contains: search, mode: 'insensitive' } },
          { category: { name: { contains: search, mode: 'insensitive' } } },
          { account: { label: { contains: search, mode: 'insensitive' } } },
          { account: { bank: { bankName: { contains: search, mode: 'insensitive' } } } },
          ...(validUuid(search) ? [{ id: search }] : []),
        ],
      }),
    };
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.currentExpense.count({ where }),
        this.prisma.currentExpense.findMany({
          where,
          include,
          orderBy: [{ paidDay: 'desc' }, { createdAt: 'desc' }, { id: 'asc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { total, limit, rows: rows.map(present) };
  }

  report(query: CurrentExpenseRangeDto) {
    const { from, to } = range(query);
    const category = query.categoryId
      ? Prisma.sql`AND e."categoryId" = ${query.categoryId}::uuid`
      : Prisma.empty;
    return this.prisma.$queryRaw<CurrentExpenseReportRowDto[]>`
      SELECT to_char(e."paidDay", 'YYYY-MM-DD') AS day, e."categoryId",
             c.name AS "categoryName", SUM(e."amountToman")::text AS "amountToman", COUNT(*)::integer AS count
      FROM "current_expenses" e JOIN "expense_categories" c ON e."categoryId" = c.id
      WHERE e.kind = 'OPERATING' AND e."paidDay" BETWEEN ${from}::date AND ${to}::date ${category}
      GROUP BY e."paidDay", e."categoryId", c.name ORDER BY e."paidDay", e."categoryId"
    `;
  }

  async reminders(page: number) {
    const where = { reminderDay: { not: null } } satisfies Prisma.CurrentExpenseWhereInput;
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.currentExpense.count({ where }),
        this.prisma.currentExpense.findMany({
          where,
          orderBy: [{ reminderDay: 'asc' }, { id: 'asc' }],
          select: { id: true, description: true, reminderDay: true },
          skip: (page - 1) * limit,
          take: limit,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total,
      limit,
      rows: rows.flatMap(({ reminderDay, ...item }) =>
        reminderDay ? [{ ...item, reminderDay: isoDay(reminderDay) }] : [],
      ),
    };
  }

  async detail(id: string): Promise<CurrentExpenseDetailDto> {
    const row = await this.prisma.currentExpense.findUnique({
      where: { id },
      include: { ...include, revisions: { orderBy: { version: 'desc' } } },
    });
    if (!row) throw new NotFoundException('Expense was not found.');
    return {
      ...present(row),
      revisions: row.revisions.map(({ version, reason, actorId, createdAt, values }) => ({
        version,
        reason,
        actorId,
        createdAt: createdAt.toISOString(),
        values: values as unknown as CurrentExpenseValuesDto,
      })),
    };
  }

  async create(dto: CreateCurrentExpenseDto, principal: AuthenticatedPrincipal) {
    const id = dto.id.toLowerCase();
    const values = snapshot(dto, dto.kind ?? 'OPERATING');
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, id);
      const prior = await tx.currentExpenseRevision.findUnique({ where: { id } });
      if (prior) {
        assertReplay(prior, id, 1, null, values);
        return current(tx, id);
      }
      await checkCategory(tx, values.categoryId);
      await checkAccount(tx, values.accountId, principal);
      const journalId = await this.post(tx, id, id, values, principal.userId, null);
      return tx.currentExpense.create({
        data: {
          id,
          ...columns(values),
          journalId,
          revisions: {
            create: { id, version: 1, actorId: principal.userId, values: { ...values } },
          },
        },
        include,
      });
    });
    return audit(result, 'CREATE', 'پرداخت هزینه ثبت شد.');
  }

  async correct(id: string, dto: CorrectCurrentExpenseDto, principal: AuthenticatedPrincipal) {
    id = id.toLowerCase();
    const op = dto.id.toLowerCase();
    const reason = requiredReason(dto.reason);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockOperation(tx, op);
      await tx.$queryRaw`SELECT id FROM current_expenses WHERE id = ${id}::uuid FOR UPDATE`;
      const previous = await current(tx, id);
      const values = snapshot(dto, previous.kind);
      const prior = await tx.currentExpenseRevision.findUnique({ where: { id: op } });
      if (prior) {
        assertReplay(prior, id, dto.version + 1, reason, values);
        return previous;
      }
      if (previous.version !== dto.version)
        throw new ConflictException('Reload the expense before correcting it.');
      if (previous.categoryId !== values.categoryId) await checkCategory(tx, values.categoryId);
      if (previous.accountId !== values.accountId)
        await checkAccount(tx, values.accountId, principal);

      let journalId = previous.journalId;
      if (
        previous.accountId !== values.accountId ||
        isoDay(previous.paidDay) !== values.paidDay ||
        String(previous.amountToman) !== values.amountToman ||
        previous.categoryId !== values.categoryId
      ) {
        if (journalId) {
          const at = await ledgerDay(tx, isoDay(previous.paidDay));
          if (!at || !(await ledgerDay(tx, values.paidDay))) {
            throw new ConflictException(
              'A posted expense cannot move before the accounting start.',
            );
          }
          await this.journal.reverse(tx, journalId, {
            sourceNamespace: 'expense.correction',
            sourceId: op,
            effectiveAt: at,
            actorId: principal.userId,
            evidenceRef: id,
            reason,
          });
        }
        journalId = await this.post(tx, id, op, values, principal.userId, reason);
      }
      return tx.currentExpense.update({
        where: { id },
        include,
        data: {
          ...columns(values),
          journalId,
          version: { increment: 1 },
          revisions: {
            create: {
              id: op,
              version: dto.version + 1,
              actorId: principal.userId,
              reason,
              values: { ...values },
            },
          },
        },
      });
    });
    return audit(result, 'UPDATE', 'پرداخت هزینه اصلاح شد.');
  }

  private async post(
    tx: Prisma.TransactionClient,
    id: string,
    op: string,
    values: CurrentExpenseValuesDto,
    actorId: string,
    reason: string | null,
  ) {
    const asset = values.kind === 'FIXED_ASSET';
    const accountRef = asset ? 'asset:fixed-assets' : `expense:category:${values.categoryId}`;
    const event = await postAccountPayment(tx, this.journal, values, accountRef, {
      sourceNamespace: 'expense.payment',
      sourceId: op,
      evidenceRef: id,
      actorId,
      reason,
      kind: asset ? 'FIXED_ASSET_PURCHASE' : 'OPERATING_EXPENSE',
    });
    return event?.id ?? null;
  }
}

async function lockOperation(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087689, hashtext(${id}::uuid::text))`;
}

async function current(tx: Prisma.TransactionClient, id: string) {
  const row = await tx.currentExpense.findUnique({ where: { id }, include });
  if (!row) throw new NotFoundException('Expense was not found.');
  return row;
}

async function checkCategory(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM expense_categories WHERE id = ${id}::uuid AND "isActive" FOR SHARE
  `;
  if (!rows.length) throw new BadRequestException('Select an active expense category.');
}

function assertReplay(
  prior: { expenseId: string; version: number; reason: string | null; values: unknown },
  id: string,
  version: number,
  reason: string | null,
  values: CurrentExpenseValuesDto,
) {
  if (
    prior.expenseId !== id ||
    prior.version !== version ||
    prior.reason !== reason ||
    !isDeepStrictEqual(prior.values, values)
  ) {
    throw new ConflictException('The operation ID was already used with different values.');
  }
}

function snapshot(
  dto: CreateCurrentExpenseDto | CorrectCurrentExpenseDto,
  kind: CurrentExpenseValuesDto['kind'],
): CurrentExpenseValuesDto {
  const paidDay = actualDay(dto.paidDay);
  if (dto.expenseDay) actualDay(dto.expenseDay);
  if (dto.reminderDay && (kind !== 'OPERATING' || day(dto.reminderDay) <= paidDay)) {
    throw new BadRequestException('A recurring expense reminder must follow payment.');
  }
  const description = dto.description.trim();
  const externalSource = dto.externalSource?.trim() || null;
  if (!description || description.includes('\0') || externalSource?.includes('\0')) {
    throw new BadRequestException('A valid expense description is required.');
  }
  if (dto.accountId && externalSource)
    throw new BadRequestException('Select a listed account or describe an external source.');
  return {
    kind,
    categoryId: dto.categoryId.toLowerCase(),
    accountId: dto.accountId?.toLowerCase() ?? null,
    externalSource,
    paidDay: dto.paidDay,
    expenseDay: dto.expenseDay ?? null,
    reminderDay: dto.reminderDay ?? null,
    amountToman: dto.amountToman,
    description,
  };
}

function columns(values: CurrentExpenseValuesDto) {
  return {
    ...values,
    amountToman: BigInt(values.amountToman),
    paidDay: day(values.paidDay),
    expenseDay: values.expenseDay ? day(values.expenseDay) : null,
    reminderDay: values.reminderDay ? day(values.reminderDay) : null,
  };
}

function present(row: Expense): CurrentExpenseDto {
  return {
    id: row.id,
    kind: row.kind,
    categoryId: row.categoryId,
    categoryName: row.category.name,
    description: row.description,
    amountToman: String(row.amountToman),
    paidDay: isoDay(row.paidDay),
    expenseDay: row.expenseDay && isoDay(row.expenseDay),
    reminderDay: row.reminderDay && isoDay(row.reminderDay),
    accountId: row.accountId,
    accountLabel: row.account?.label ?? row.account?.bank?.bankName ?? null,
    externalSource: row.externalSource,
    posted: !!row.journalId,
    version: row.version,
  };
}

function audit(row: Expense, operationType: 'CREATE' | 'UPDATE', title: string) {
  return attachHumanAuditEvent(present(row), {
    title,
    operationType,
    entityName: null,
    changes: [],
  });
}
