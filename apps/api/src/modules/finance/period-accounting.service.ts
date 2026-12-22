import { BadRequestException, ConflictException, Injectable } from '@nestjs/common';
import { isDeepStrictEqual } from 'node:util';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';
import type {
  AccountingAmountDto,
  FinanceDashboardDto,
  AccountingPeriodAllocationDto,
  AccountingPeriodChangeDto,
  AccountingPeriodCloseDto,
  AccountingPeriodEntryDto,
  AccountingPeriodReportDto,
  AccountingPeriodReviewDto,
  AccountingPeriodReportQueryDto,
} from './dto/period-accounting.dto';
import { dashboardSeries, dashboardWindows } from './finance-dashboard';
import { FinanceJournalService } from './finance-journal.service';
import {
  actualDay,
  isoDay,
  ledgerDay,
  range,
  requiredReason,
  todayAccountingDay,
} from './finance-movement';
import { accountingMonth } from './period-accounting-calendar';
import {
  combineMonthlyPerformance,
  incompleteProfit,
  orderChannels,
  type PeriodWeight,
} from './period-accounting-calculation';
import { accountingActivity, accountingReport } from './period-accounting-report';

type Period = Prisma.FinancePeriodGetPayload<object>;
type Window = ReturnType<typeof accountingMonth>;
type Action = 'REVIEW' | 'ALLOCATE' | 'CLOSE' | 'REOPEN';

@Injectable()
export class PeriodAccountingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly journal: FinanceJournalService,
  ) {}

  async month(value: string) {
    const window = accountingMonth(value);
    return this.prisma.$transaction(
      async (tx) => {
        const state = await tx.financePeriod.findUnique({ where: { startDay: window.start } });
        return {
          month: isoDay(window.start),
          endDay: isoDay(window.last),
          version: state?.version ?? 0,
          closedAt: state?.closedAt?.toISOString() ?? null,
          costReviewed: state?.costReviewed ?? false,
          taxReviewed: state?.taxReviewed ?? false,
          report: await periodReport(tx, window, state),
        };
      },
      { isolationLevel: 'RepeatableRead' },
    );
  }

  async report(query: AccountingPeriodReportQueryDto) {
    return this.prisma.$transaction((tx) => this.readReport(tx, query), {
      isolationLevel: 'RepeatableRead',
      timeout: 15000,
    });
  }

  async readReport(tx: Prisma.TransactionClient, query: AccountingPeriodReportQueryDto) {
    const { from, to } = range(query);
    return rangeReport(tx, from, to, monthlyReports(tx));
  }

  async dashboard(query: AccountingPeriodReportQueryDto): Promise<FinanceDashboardDto> {
    const { from, to } = range(query);
    if (query.to > todayAccountingDay())
      throw new BadRequestException('The reporting range cannot end in the future.');
    const { interval, windows } = dashboardWindows(from, to);
    return this.prisma.$transaction(
      async (tx) => {
        const readMonth = monthlyReports(tx);
        const report = await rangeReport(tx, from, to, readMonth);
        async function monthlyProfit(start: Date, end: Date): Promise<AccountingAmountDto> {
          const window = accountingMonth(isoDay(start));
          if (+start !== +window.start || +end !== +window.last) return incompleteProfit;
          return (await readMonth(window)).total.beforeTax;
        }
        const { trend, activity } = await dashboardSeries(tx, from, to, windows, monthlyProfit);
        return {
          report,
          beforeTax: report.total.beforeTax,
          interval,
          trend,
          activity,
          hasData:
            activity.length > 0 ||
            trend.some((point) => point.salesToman !== null) ||
            report.allocations.length > 0 ||
            report.openOrderCount > 0 ||
            trend.some((point) => point.beforeTax.amountToman !== null),
        };
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    );
  }

  async history(value: string) {
    const { start, end } = accountingMonth(value);
    const [revisions, rows, totalEntries] = await this.prisma.$transaction(
      [
        this.prisma.financePeriodRevision.findMany({
          where: { startDay: start },
          orderBy: { version: 'desc' },
          take: 25,
          select: { action: true, reason: true, actorId: true, createdAt: true },
        }),
        this.prisma.financePeriodEntry.findMany({
          where: { effectiveDay: { gte: start, lt: end } },
          orderBy: [{ effectiveDay: 'desc' }, { id: 'asc' }],
          take: 25,
        }),
        this.prisma.financePeriodEntry.count({ where: { effectiveDay: { gte: start, lt: end } } }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      revisions: revisions.map((row) => ({ ...row, createdAt: row.createdAt.toISOString() })),
      entries: rows.map(({ createdAt: _createdAt, actorId: _actorId, ...row }) => ({
        ...row,
        effectiveDay: isoDay(row.effectiveDay),
        originalPeriodDay: row.originalPeriodDay ? isoDay(row.originalPeriodDay) : null,
        amountToman: String(row.amountToman),
      })),
      totalEntries,
    };
  }

  review(dto: AccountingPeriodReviewDto, actorId: string) {
    const review = { costReviewed: dto.costReviewed, taxReviewed: dto.taxReviewed };
    return this.change('REVIEW', dto, actorId, review, async () => ({
      ...review,
      reviewedAt: new Date(),
    }));
  }

  allocation(dto: AccountingPeriodAllocationDto, actorId: string) {
    const weights = allocationWeights(dto);
    const evidence = requiredReason(dto.evidence);
    const input = { source: dto.source, method: dto.method, weights, evidence };
    return this.change('ALLOCATE', dto, actorId, input, async (tx, state) => {
      await ensureSource(tx, dto.source);
      await tx.financePeriodAllocation.upsert({
        where: { startDay_source: { startDay: state.startDay, source: dto.source } },
        create: { startDay: state.startDay, ...input, actorId },
        update: { ...input, actorId },
      });
      return {};
    });
  }

  close(dto: AccountingPeriodCloseDto, actorId: string) {
    return this.change(
      'CLOSE',
      dto,
      actorId,
      { acknowledgeIncomplete: dto.acknowledgeIncomplete },
      async (tx, state, window) => {
        if (isoDay(window.end) > todayAccountingDay()) {
          throw new ConflictException('Only a completed accounting month can be closed.');
        }
        const snapshot = await periodReport(tx, window, state);
        if (snapshot.checks.some((check) => check.code === 'OPENING' && check.count > 0)) {
          throw new ConflictException('The opening balance must cover the start of this month.');
        }
        if (!dto.acknowledgeIncomplete && snapshot.checks.some(({ count }) => count > 0)) {
          throw new ConflictException('Review the outstanding checklist before closing.');
        }
        return { closedAt: new Date(), snapshot: snapshot as unknown as Prisma.InputJsonValue };
      },
    );
  }

  reopen(dto: AccountingPeriodChangeDto, actorId: string) {
    return this.change('REOPEN', dto, actorId, null, async () => ({
      closedAt: null,
      snapshot: Prisma.DbNull,
      reviewedAt: null,
      taxReviewed: false,
      costReviewed: false,
    }));
  }

  async entry(dto: AccountingPeriodEntryDto, actorId: string) {
    const id = dto.id.toLowerCase();
    const effectiveDay = actualDay(dto.effectiveDay);
    const original = dto.originalPeriodDay ? accountingMonth(dto.originalPeriodDay) : null;
    const evidence = requiredReason(dto.evidence);
    const reason = requiredReason(dto.reason);
    const amountToman = BigInt(dto.amountToman);
    const supplierId = dto.supplierId?.toLowerCase() ?? null;
    const journalKind = dto.kind === 'INCOME_TAX' || dto.kind === 'DEPRECIATION';
    if ((supplierId != null) === (journalKind || dto.kind === 'TAX_ESTIMATE')) {
      throw new BadRequestException(
        'A supplier is required only for purchase costs and their adjustments.',
      );
    }
    if (amountToman < 0n && !(journalKind || dto.kind === 'PURCHASE_COST')) {
      throw new BadRequestException('This entry requires a positive amount.');
    }
    if (amountToman < 0n && journalKind && !original) {
      throw new BadRequestException(
        'Enter the original period for a negative accounting correction.',
      );
    }
    const data = {
      effectiveDay,
      kind: dto.kind,
      amountToman,
      supplierId,
      originalPeriodDay: original?.start ?? null,
      evidence,
      reason,
      actorId,
    };
    const result = await this.prisma.$transaction(async (tx) => {
      if (journalKind) await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 12)`;
      await lockPeriods(tx);
      const previous = await tx.financePeriodEntry.findUnique({ where: { id } });
      if (previous) {
        const { id: _id, journalId, createdAt: _createdAt, ...stored } = previous;
        if (!isDeepStrictEqual(data, stored))
          throw new ConflictException('Entry ID has already been used.');
        return { id, journalId };
      }
      await assertOpen(tx, effectiveDay);
      if (supplierId) await ensureSource(tx, 'SUPPLIER:' + supplierId);
      if (original) {
        const state = await tx.financePeriod.findUnique({ where: { startDay: original.start } });
        if (!state?.closedAt || +original.end > +effectiveDay) {
          throw new ConflictException(
            'A late adjustment must refer to a closed month before its effective day.',
          );
        }
      }
      const duplicate = await tx.financePeriodEntry.findUnique({
        where: { kind_evidence: { kind: dto.kind, evidence } },
      });
      if (duplicate)
        throw new ConflictException('This evidence has already been recorded for this entry kind.');
      let journalId: string | null = null;
      if (journalKind) {
        const date = await ledgerDay(tx, dto.effectiveDay);
        if (!date)
          throw new ConflictException(
            'Confirmed tax and depreciation require a valid opening balance.',
          );
        const incomeTax = dto.kind === 'INCOME_TAX';
        const debit = incomeTax ? 'expense:income-tax' : 'expense:depreciation';
        const credit = incomeTax ? 'liability:income-tax' : 'asset:accumulated-depreciation';
        const reversing = amountToman < 0n;
        const amount = reversing ? -amountToman : amountToman;
        const event = await this.journal.post(tx, {
          sourceNamespace: 'finance.period-entry',
          sourceId: id,
          kind: 'OPERATING_EXPENSE',
          effectiveAt: date,
          actorId,
          reason,
          evidenceRef: evidence,
          postings: [
            { side: 'DEBIT', amountToman: amount, accountRef: reversing ? credit : debit },
            { side: 'CREDIT', amountToman: amount, accountRef: reversing ? debit : credit },
          ],
        });
        journalId = event.id;
      }
      return tx.financePeriodEntry.create({
        data: { id, ...data, journalId },
        select: { id: true, journalId: true },
      });
    });
    return attachHumanAuditEvent(result, {
      title: 'ثبت مستند دورهٔ مالی',
      operationType: 'CREATE',
      entityName: dto.effectiveDay,
      changes: [],
    });
  }

  private async change(
    action: Action,
    dto: AccountingPeriodChangeDto,
    actorId: string,
    review: Prisma.InputJsonValue | null,
    mutate: (
      tx: Prisma.TransactionClient,
      period: Period,
      window: Window,
    ) => Promise<Prisma.FinancePeriodUpdateInput>,
  ) {
    const window = accountingMonth(dto.month);
    const id = dto.id.toLowerCase();
    const reason = requiredReason(dto.reason);
    const result = await this.prisma.$transaction(async (tx) => {
      await lockPeriods(tx);
      const previous = await tx.financePeriodRevision.findUnique({ where: { id } });
      if (previous) {
        if (
          +previous.startDay !== +window.start ||
          previous.action !== action ||
          previous.version !== dto.version + 1 ||
          previous.actorId !== actorId ||
          previous.reason !== reason ||
          !isDeepStrictEqual(previous.review, review)
        )
          throw new ConflictException('Period action ID has already been used.');
        return { month: isoDay(window.start), version: previous.version };
      }
      const state = await tx.financePeriod.upsert({
        where: { startDay: window.start },
        create: { startDay: window.start, endDay: window.end },
        update: {},
      });
      if (state.version !== dto.version)
        throw new ConflictException('The accounting month has changed. Reload and retry.');
      if (Boolean(state.closedAt) !== (action === 'REOPEN')) {
        throw new ConflictException(
          state.closedAt
            ? 'The accounting period is closed.'
            : 'The accounting period is already open.',
        );
      }
      const patch = await mutate(tx, state, window);
      const version = state.version + 1;
      await tx.financePeriod.update({
        where: { startDay: state.startDay },
        data: { ...patch, version },
      });
      await tx.financePeriodRevision.create({
        data: {
          id,
          actorId,
          version,
          reason,
          action,
          startDay: window.start,
          ...(review != null && { review }),
        },
      });
      return { month: isoDay(window.start), version };
    });
    return attachHumanAuditEvent(result, {
      title: 'تغییر وضعیت یا بررسی دورهٔ مالی',
      operationType: 'UPDATE',
      entityName: result.month,
      changes: [],
    });
  }
}

async function lockPeriods(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087686, 35)`;
}

async function assertOpen(tx: Prisma.TransactionClient, date: Date) {
  const result = await tx.financePeriod.findFirst({
    where: { startDay: { lte: date }, endDay: { gt: date }, closedAt: { not: null } },
    select: { startDay: true },
  });
  if (result) throw new ConflictException('The accounting period is closed.');
}

function monthlyReports(tx: Prisma.TransactionClient) {
  const summaries = new Map<number, AccountingPeriodReportDto>();
  return async (window: Window) => {
    const cached = summaries.get(+window.start);
    if (cached) return cached;
    const state = await tx.financePeriod.findUnique({ where: { startDay: window.start } });
    const report = await periodReport(tx, window, state);
    summaries.set(+window.start, report);
    return report;
  };
}

async function rangeReport(
  tx: Prisma.TransactionClient,
  from: Date,
  to: Date,
  readMonth: ReturnType<typeof monthlyReports>,
): Promise<AccountingPeriodReportDto> {
  const query = { from: isoDay(from), to: isoDay(to) };
  const first = accountingMonth(query.from);
  if (+first.start !== +from || +accountingMonth(query.to).last !== +to)
    return accountingReport(tx, from, to, { costReviewed: false, taxReviewed: false }, []);
  if (+first.last === +to) return readMonth(first);

  // Each complete month retains its own approved allocations, quality and closed snapshot.
  const months = [];
  for (let window = first; window.start <= to; window = accountingMonth(isoDay(window.end))) {
    months.push(await readMonth(window));
  }
  return {
    ...query,
    ...combineMonthlyPerformance(months),
    ...(await accountingActivity(tx, query)),
  };
}

async function periodReport(tx: Prisma.TransactionClient, window: Window, state: Period | null) {
  if (state?.closedAt && state.snapshot)
    return state.snapshot as unknown as AccountingPeriodReportDto;
  const rows = await tx.financePeriodAllocation.findMany({ where: { startDay: window.start } });
  const rules: PeriodWeight[] = rows.map(({ source, method, weights }) => ({
    source,
    basis: method,
    weights: Object.fromEntries(
      Object.entries(weights as Record<string, number>).map(([key, value]) => [key, BigInt(value)]),
    ),
  }));
  return accountingReport(
    tx,
    window.start,
    window.last,
    {
      costReviewed: state?.costReviewed ?? false,
      taxReviewed: state?.taxReviewed ?? false,
      reviewedAt: state?.reviewedAt ?? null,
    },
    rules,
  );
}

function allocationWeights(dto: AccountingPeriodAllocationDto) {
  const entries = Object.entries(dto.weights);
  if (dto.method === 'NET_SALES') {
    if (entries.length)
      throw new BadRequestException('Net sales weights are calculated from the period.');
    return {};
  }
  if (
    !entries.length ||
    (dto.method === 'DIRECT' && entries.length !== 1) ||
    entries.some(
      ([channel, weight]) =>
        !orderChannels.some((known) => known === channel) ||
        typeof weight !== 'number' ||
        !Number.isInteger(weight) ||
        weight <= 0 ||
        weight > 1_000_000_000,
    )
  )
    throw new BadRequestException('Enter positive whole weights for known sales channels.');
  return Object.fromEntries(entries) as Record<string, number>;
}

async function ensureSource(tx: Prisma.TransactionClient, source: string) {
  const [kind, id] = source.split(':');
  const record =
    kind === 'SUPPLIER'
      ? await tx.supplier.findUnique({ where: { id }, select: { id: true } })
      : kind === 'CATEGORY'
        ? await tx.expenseCategory.findUnique({ where: { id }, select: { id: true } })
        : true;
  if (!record) throw new BadRequestException('The supplier or expense category was not found.');
}
