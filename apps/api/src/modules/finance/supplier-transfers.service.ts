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
import type { AuthenticatedPrincipal } from '../authorization/authorization.types';
import { PERMISSION_CODES } from '../authorization/rbac.constants';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type {
  CorrectSupplierTransferDto,
  CreateSupplierTransferDto,
  CreateSupplierTransferReturnDto,
  ListSupplierTransfersDto,
  SupplierTransferDetailDto,
  SupplierTransferDto,
  SupplierTransferRangeDto,
  SupplierTransferReportRowDto,
  SupplierTransferValuesDto,
} from './dto/supplier-transfer.dto';
import { FinanceJournalService } from './finance-journal.service';

const supplierTransferSource = 'supplier.transfer';
const supplierReturnSource = 'supplier.return';
const counterAccounts = {
  PURCHASE: 'supplier:purchases-clearing',
  INVENTORY: 'supplier:inventory-clearing',
  ADVANCE: 'supplier:advances',
};
const accountSelect = { label: true, bank: { select: { bankName: true } } };
const transferInclude = {
  supplier: { select: { name: true } },
  account: { select: accountSelect },
} satisfies Prisma.SupplierTransferInclude;
const limit = 25;
const tehranToday = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Tehran' });

@Injectable()
export class SupplierTransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
  ) {}

  suppliers() {
    return this.prisma.supplier.findMany({
      where: { deletedAt: null },
      select: { id: true, name: true, isActive: true },
      orderBy: [{ name: 'asc' }, { id: 'asc' }],
    });
  }

  async list(query: ListSupplierTransfersDto) {
    const { from, to } = range(query);
    const search = query.search?.trim();
    const paidDay = { gte: from, lte: to };
    const dateFilter =
      query.activity === 'period'
        ? { OR: [{ paidDay }, { returns: { some: { returnedDay: paidDay } } }] }
        : { paidDay };
    const where: Prisma.SupplierTransferWhereInput = {
      AND: [dateFilter],
      supplierId: query.supplierId,
      ...(query.account && { accountId: query.account === 'unassigned' ? null : query.account }),
      ...(search && {
        OR: [
          { supplier: { name: { contains: search, mode: 'insensitive' } } },
          { note: { contains: search, mode: 'insensitive' } },
          ...(validUuid(search) ? [{ id: search }] : []),
        ],
      }),
    };
    const [total, rows] = await this.prisma.$transaction(
      [
        this.prisma.supplierTransfer.count({ where }),
        this.prisma.supplierTransfer.findMany({
          where,
          include: transferInclude,
          orderBy: [{ paidDay: 'desc' }, { createdAt: 'desc' }, { id: 'desc' }],
          skip: (query.page - 1) * limit,
          take: limit,
        }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { total, limit, rows: rows.map(presentTransfer) };
  }

  async report(query: SupplierTransferRangeDto): Promise<SupplierTransferReportRowDto[]> {
    const { from, to } = range(query);
    const supplier = query.supplierId
      ? Prisma.sql`AND t."supplierId" = ${query.supplierId}::uuid`
      : Prisma.empty;
    return this.prisma.$queryRaw<SupplierTransferReportRowDto[]>`
      WITH movements AS (
        SELECT t."paidDay" AS day, t."supplierId", t."amountToman" AS paid,
               0::bigint AS returned, 1 AS payments
        FROM "supplier_transfers" t
        WHERE t."paidDay" BETWEEN ${from}::date AND ${to}::date ${supplier}
        UNION ALL
        SELECT r."returnedDay", t."supplierId", 0::bigint, r."amountToman", 0
        FROM "supplier_transfer_returns" r
        JOIN "supplier_transfers" t ON t.id = r."transferId"
        WHERE r."returnedDay" BETWEEN ${from}::date AND ${to}::date ${supplier}
      )
      SELECT to_char(m.day, 'YYYY-MM-DD') AS day, m."supplierId", s.name AS "supplierName",
             SUM(m.paid)::text AS "paidToman", SUM(m.returned)::text AS "returnedToman",
             SUM(m.payments)::integer AS "paymentCount"
      FROM movements m JOIN "suppliers" s ON s.id = m."supplierId"
      GROUP BY m.day, m."supplierId", s.name
      ORDER BY m.day, s.name, m."supplierId"
    `;
  }

  async detail(id: string): Promise<SupplierTransferDetailDto> {
    const transfer = await this.prisma.supplierTransfer.findUnique({
      where: { id },
      include: {
        ...transferInclude,
        revisions: { orderBy: { version: 'desc' } },
        returns: {
          include: { account: { select: accountSelect } },
          orderBy: [{ returnedDay: 'desc' }, { id: 'asc' }],
        },
      },
    });
    if (!transfer) throw new NotFoundException('Supplier transfer was not found.');
    return {
      ...presentTransfer(transfer),
      revisions: transfer.revisions.map(({ version, actorId, reason, createdAt, values }) => ({
        version,
        actorId,
        reason,
        createdAt: createdAt.toISOString(),
        values: values as unknown as SupplierTransferValuesDto,
      })),
      returns: transfer.returns.map((row) => ({
        id: row.id,
        returnedDay: isoDay(row.returnedDay),
        amountToman: String(row.amountToman),
        reason: row.reason,
        accountLabel: label(row.account),
        posted: !!row.journalId,
      })),
    };
  }

  async create(dto: CreateSupplierTransferDto, principal: AuthenticatedPrincipal) {
    const values = snapshot(dto);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockTransfer(tx, dto.id);
      const replay = await tx.supplierTransferRevision.findUnique({ where: { id: dto.id } });
      if (replay) {
        checkReplay(replay, dto.id, values, null, 1);
        return tx.supplierTransfer.findUniqueOrThrow({
          where: { id: dto.id },
          include: transferInclude,
        });
      }
      await checkSupplier(tx, values.supplierId);
      await checkAccount(tx, values.accountId, principal);
      const event = await this.postPayment(tx, dto.id, dto.id, values, principal.userId, null);
      return tx.supplierTransfer.create({
        data: {
          id: dto.id,
          ...transferData(values),
          journalId: event?.id,
          revisions: {
            create: { id: dto.id, version: 1, actorId: principal.userId, values: { ...values } },
          },
        },
        include: transferInclude,
      });
    });
    return audit(presentTransfer(result), 'CREATE', 'واریزی تأمین‌کننده ثبت شد.');
  }

  async correct(id: string, dto: CorrectSupplierTransferDto, principal: AuthenticatedPrincipal) {
    const values = snapshot(dto);
    const reason = requiredReason(dto.reason);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockTransfer(tx, id);
      const transfer = await currentTransfer(tx, id);
      const replay = await tx.supplierTransferRevision.findUnique({ where: { id: dto.id } });
      if (replay) {
        checkReplay(replay, id, values, reason, dto.version + 1);
        return transfer;
      }
      if (transfer.version !== dto.version) {
        throw new ConflictException('Reload the transfer before correcting it.');
      }
      if (transfer.supplierId !== values.supplierId) await checkSupplier(tx, values.supplierId);
      if (transfer.accountId !== values.accountId)
        await checkAccount(tx, values.accountId, principal);
      const refunds = await tx.supplierTransferReturn.aggregate({
        where: { transferId: id },
        _sum: { amountToman: true },
        _min: { returnedDay: true },
      });
      const firstRefund = refunds._min.returnedDay;
      if (
        firstRefund &&
        (transfer.supplierId !== values.supplierId ||
          transfer.nature !== values.nature ||
          firstRefund < day(values.paidDay) ||
          (refunds._sum.amountToman ?? 0n) > BigInt(values.amountToman))
      ) {
        throw new ConflictException('The correction conflicts with recorded supplier returns.');
      }

      let journalId = transfer.journalId;
      const financialChange =
        transfer.accountId !== values.accountId ||
        transfer.nature !== values.nature ||
        isoDay(transfer.paidDay) !== values.paidDay ||
        String(transfer.amountToman) !== values.amountToman;
      if (financialChange) {
        if (journalId) {
          const originalDay = await ledgerDay(tx, isoDay(transfer.paidDay));
          if (!originalDay || !(await ledgerDay(tx, values.paidDay))) {
            throw new ConflictException(
              'A posted transfer cannot move before the accounting start.',
            );
          }
          await this.journal.reverse(tx, journalId, {
            sourceNamespace: 'supplier.transfer-correction',
            sourceId: dto.id,
            effectiveAt: originalDay,
            actorId: principal.userId,
            evidenceRef: id,
            reason,
          });
        }
        const event = await this.postPayment(tx, id, dto.id, values, principal.userId, reason);
        journalId = event?.id ?? null;
      }

      return tx.supplierTransfer.update({
        where: { id },
        data: {
          ...transferData(values),
          journalId,
          version: { increment: 1 },
          revisions: {
            create: {
              id: dto.id,
              version: dto.version + 1,
              actorId: principal.userId,
              reason,
              values: { ...values },
            },
          },
        },
        include: transferInclude,
      });
    });
    return audit(presentTransfer(result), 'UPDATE', 'اصلاح واریزی تأمین‌کننده ثبت شد.');
  }

  async receiveReturn(
    id: string,
    dto: CreateSupplierTransferReturnDto,
    principal: AuthenticatedPrincipal,
  ) {
    const reason = requiredReason(dto.reason);
    const returnedDay = actualDay(dto.returnedDay);
    const amountToman = BigInt(dto.amountToman);
    const accountId = dto.accountId ?? null;
    const transfer = await this.prisma.$transaction(async (tx) => {
      await lockTransfer(tx, id);
      const transfer = await currentTransfer(tx, id);
      const replay = await tx.supplierTransferReturn.findUnique({ where: { id: dto.id } });
      if (replay) {
        if (
          replay.transferId !== id ||
          replay.reason !== reason ||
          replay.accountId !== accountId ||
          replay.amountToman !== amountToman ||
          isoDay(replay.returnedDay) !== dto.returnedDay
        ) {
          throw new ConflictException('The return ID is already used with different values.');
        }
        return transfer;
      }
      const returns = await tx.supplierTransferReturn.aggregate({
        where: { transferId: id },
        _sum: { amountToman: true },
      });
      if (returnedDay < transfer.paidDay) {
        throw new BadRequestException('The return date cannot precede the transfer date.');
      }
      if ((returns._sum.amountToman ?? 0n) + amountToman > transfer.amountToman) {
        throw new ConflictException('The return exceeds the remaining refundable amount.');
      }
      await checkAccount(tx, accountId, principal);
      const at = accountId ? await ledgerDay(tx, dto.returnedDay) : null;
      const event =
        at && accountId
          ? await this.journal.post(tx, {
              sourceNamespace: supplierReturnSource,
              sourceId: dto.id,
              kind: 'SUPPLIER_REFUND',
              evidenceRef: id,
              effectiveAt: at,
              paidAt: at,
              actorId: principal.userId,
              reason,
              postings: [
                { accountRef: `finance-account:${accountId}`, side: 'DEBIT', amountToman },
                { accountRef: counterAccounts[transfer.nature], side: 'CREDIT', amountToman },
              ],
            })
          : null;
      await tx.supplierTransferReturn.create({
        data: {
          id: dto.id,
          transferId: id,
          returnedDay,
          amountToman,
          reason,
          accountId,
          actorId: principal.userId,
          journalId: event?.id,
        },
      });
      return transfer;
    });
    return audit(presentTransfer(transfer), 'CREATE', 'دریافت وجه برگشتی تأمین‌کننده ثبت شد.');
  }

  private async postPayment(
    tx: Prisma.TransactionClient,
    id: string,
    revisionId: string,
    values: SupplierTransferValuesDto,
    actorId: string,
    reason: string | null,
  ) {
    if (!values.accountId) return null;
    const effectiveAt = await ledgerDay(tx, values.paidDay);
    if (!effectiveAt) return null;
    const amountToman = BigInt(values.amountToman);
    return this.journal.post(tx, {
      sourceNamespace: supplierTransferSource,
      sourceId: revisionId,
      kind: 'SUPPLIER_PAYMENT',
      effectiveAt,
      paidAt: effectiveAt,
      actorId,
      evidenceRef: id,
      reason,
      postings: [
        { accountRef: counterAccounts[values.nature], side: 'DEBIT', amountToman },
        { accountRef: `finance-account:${values.accountId}`, side: 'CREDIT', amountToman },
      ],
    });
  }
}

async function currentTransfer(tx: Prisma.TransactionClient, id: string) {
  const transfer = await tx.supplierTransfer.findUnique({
    where: { id },
    include: transferInclude,
  });
  if (!transfer) throw new NotFoundException('Supplier transfer was not found.');
  return transfer;
}

async function lockTransfer(tx: Prisma.TransactionClient, id: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087687, hashtext(${id}::uuid::text))`;
}

async function ledgerDay(tx: Prisma.TransactionClient, value: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
  const [result] = await tx.$queryRaw<{ effectiveAt: Date }[]>`
    SELECT (${value}::date::timestamp AT TIME ZONE 'Asia/Tehran') AS "effectiveAt"
    FROM finance_openings WHERE id = 1
      AND "startAt" <= (${value}::date::timestamp AT TIME ZONE 'Asia/Tehran')
  `;
  return result?.effectiveAt ?? null;
}

async function checkSupplier(tx: Prisma.TransactionClient, id: string) {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT id FROM suppliers WHERE id = ${id}::uuid AND "deletedAt" IS NULL AND "isActive" FOR SHARE
  `;
  if (!rows.length) throw new BadRequestException('Select an active external supplier.');
}

async function checkAccount(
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

function checkReplay(
  replay: { transferId: string; values: unknown; reason: string | null; version: number },
  id: string,
  values: SupplierTransferValuesDto,
  reason: string | null,
  version: number,
) {
  if (
    replay.transferId !== id ||
    replay.version !== version ||
    replay.reason !== reason ||
    !isDeepStrictEqual(replay.values, values)
  ) {
    throw new ConflictException('The transfer operation ID is already used with different values.');
  }
}

function snapshot(dto: CreateSupplierTransferDto): SupplierTransferValuesDto {
  actualDay(dto.paidDay);
  if (dto.purchaseDay) actualDay(dto.purchaseDay);
  return {
    supplierId: dto.supplierId,
    accountId: dto.accountId ?? null,
    paidDay: dto.paidDay,
    amountToman: dto.amountToman,
    purchaseDay: dto.purchaseDay ?? null,
    purchaseToman: dto.purchaseToman ?? null,
    nature: dto.nature ?? 'PURCHASE',
    note: dto.note?.trim() || null,
  };
}

function transferData(values: SupplierTransferValuesDto) {
  return {
    ...values,
    paidDay: day(values.paidDay),
    amountToman: BigInt(values.amountToman),
    purchaseDay: values.purchaseDay ? day(values.purchaseDay) : null,
    purchaseToman: values.purchaseToman ? BigInt(values.purchaseToman) : null,
  };
}

function presentTransfer(
  row: Prisma.SupplierTransferGetPayload<{ include: typeof transferInclude }>,
): SupplierTransferDto {
  return {
    id: row.id,
    supplierId: row.supplierId,
    supplierName: row.supplier.name,
    accountId: row.accountId,
    accountLabel: label(row.account),
    paidDay: isoDay(row.paidDay),
    amountToman: String(row.amountToman),
    purchaseDay: row.purchaseDay && isoDay(row.purchaseDay),
    purchaseToman: row.purchaseToman === null ? null : String(row.purchaseToman),
    nature: row.nature,
    note: row.note,
    posted: !!row.journalId,
    version: row.version,
  };
}

function label(account: { label: string | null; bank: { bankName: string | null } | null } | null) {
  return account?.label ?? account?.bank?.bankName ?? null;
}

function audit<T extends object>(result: T, operationType: 'CREATE' | 'UPDATE', title: string) {
  return attachHumanAuditEvent(result, { title, operationType, entityName: null, changes: [] });
}

function requiredReason(value: string) {
  const reason = value.trim();
  if (!reason) throw new BadRequestException('A reason is required.');
  return reason;
}

function day(value: string) {
  const date = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(date.getTime()) || isoDay(date) !== value) {
    throw new BadRequestException('The date is invalid.');
  }
  return date;
}

function isoDay(date: Date) {
  return date.toISOString().slice(0, 10);
}

function actualDay(value: string) {
  const date = day(value);
  if (value > tehranToday.format(new Date())) {
    throw new BadRequestException('An actual movement cannot be dated in the future.');
  }
  return date;
}

function range(query: SupplierTransferRangeDto) {
  const from = day(query.from);
  const to = day(query.to);
  if (from > to || to.getTime() - from.getTime() > 366 * 86400000) {
    throw new BadRequestException('Select a valid date range of at most 367 days.');
  }
  return { from, to };
}

function validUuid(value: string) {
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
