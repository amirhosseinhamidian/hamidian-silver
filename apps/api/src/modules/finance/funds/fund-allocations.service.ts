import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { Prisma } from '../../../generated/prisma/client';
import { PrismaService } from '../../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../../audit/audit-event';
import { FinanceJournalService } from '../finance-journal.service';
import { day, isoDay, ledgerDay, requiredReason, todayAccountingDay } from '../finance-movement';
import { accountingMonth } from '../period-accounting-calendar';
import { PeriodAccountingService } from '../period-accounting.service';
import { allocationRule, FinanceFundsService } from './finance-funds.service';
import type {
  ApproveFundAllocationDto,
  FundAllocationApprovalDto,
  FundAllocationPreviewDto,
  FundAllocationQueryDto,
  SetFundAllocationRuleDto,
} from './fund-allocations.dto';

const approvalRelations = {
  lines: { include: { fund: { select: { name: true } } }, orderBy: { fundId: 'asc' } },
} as const satisfies Prisma.FinanceFundAllocationApprovalInclude;
type Approval = Prisma.FinanceFundAllocationApprovalGetPayload<{
  include: typeof approvalRelations;
}>;
const oneDay = 86_400_000;

@Injectable()
export class FundAllocationsService {
  constructor(
    private readonly db: PrismaService,
    private readonly periods: PeriodAccountingService,
    private readonly journal: FinanceJournalService,
    private readonly funds: FinanceFundsService,
  ) {}

  preview(query: FundAllocationQueryDto) {
    const today = todayAccountingDay();
    const latest = accountingMonth(isoDay(new Date(+accountingMonth(today).start - oneDay)));
    return this.db.$transaction(
      async (tx) => {
        const month = accountingMonth(query.month ?? isoDay(latest.start));
        const ledger = await ledgerDay(tx, today);
        return this.calculate(tx, month, today, ledger, query.liquidityToman);
      },
      { isolationLevel: 'RepeatableRead', timeout: 15000 },
    );
  }

  async approve(dto: ApproveFundAllocationDto, actorId: string) {
    const window = accountingMonth(dto.month);
    const id = dto.id.toLowerCase();
    const evidence = requiredReason(dto.evidence);
    const liquidityToman = BigInt(dto.liquidityToman);
    const result = await this.approvalTransaction(async (tx) => {
      await lockAllocations(tx);
      const previous = await tx.financeFundAllocationApproval.findUnique({
        where: { id },
        include: approvalRelations,
      });
      if (previous) {
        if (
          +previous.month !== +window.start ||
          previous.actorId !== actorId ||
          previous.revision !== dto.revision ||
          previous.liquidityToman !== liquidityToman ||
          previous.evidence !== evidence
        ) {
          throw new ConflictException('این شناسه قبلاً برای تأیید دیگری استفاده شده است.');
        }
        return presentApproval(previous);
      }

      // Lock eligible fund definitions against archive and rule changes before reading the proposal.
      await tx.$queryRaw`
        SELECT id FROM finance_funds
        WHERE "archivedAt" IS NULL
          AND "createdAt" < (${isoDay(window.end)}::date::timestamp AT TIME ZONE 'Asia/Tehran')
        ORDER BY id FOR SHARE
      `;
      const today = todayAccountingDay();
      const at = await ledgerDay(tx, today);
      await tx.$executeRaw`SELECT pg_advisory_xact_lock_shared(1163087686, 35)`;
      const proposal = await this.calculate(tx, window, today, at, dto.liquidityToman);
      if (proposal.approval) throw new ConflictException('تخصیص این ماه قبلاً تأیید شده است.');
      if (proposal.revision !== dto.revision)
        throw new ConflictException(
          'اطلاعات پیشنهاد تغییر کرده است. پیشنهاد را دوباره بررسی کنید.',
        );
      if (proposal.blockers.length || !at || !proposal.profit.amountToman)
        throw new ConflictException('شرایط تأیید سود و نقدینگی برقرار نیست.');

      const lines = proposal.lines.flatMap(
        ({ fundId, allocationMode, allocationValue, amountToman }) =>
          amountToman === null
            ? []
            : [
                {
                  fundId,
                  allocationMode,
                  allocationValue,
                  amountToman: BigInt(amountToman),
                },
              ],
      );
      const event = await this.journal.post(tx, {
        sourceNamespace: 'finance.fund-allocation',
        sourceId: proposal.month,
        kind: 'FUND_MOVEMENT',
        effectiveAt: at,
        actorId,
        evidenceRef: evidence,
        postings: [
          ...lines
            .filter(({ amountToman }) => amountToman > 0n)
            .map(({ fundId, amountToman }) => ({
              accountRef: 'allocation:fund:' + fundId,
              side: 'DEBIT' as const,
              amountToman,
            })),
          {
            accountRef: 'allocation:unassigned-profit',
            side: 'CREDIT',
            amountToman: BigInt(proposal.totalToman),
          },
        ],
      });
      return presentApproval(
        await tx.financeFundAllocationApproval.create({
          data: {
            month: window.start,
            id,
            revision: dto.revision,
            profitToman: proposal.profit.amountToman,
            estimated: proposal.profit.quality === 'ESTIMATED',
            liquidityToman,
            evidence,
            actorId,
            journalId: event.id,
            lines: { createMany: { data: lines } },
          },
          include: approvalRelations,
        }),
      );
    });
    attachHumanAuditEvent(result, {
      title: 'تخصیص ماهانهٔ سود صندوق‌ها تأیید شد.',
      operationType: 'CREATE',
      entityName: result.month,
      changes: [],
    });
    return result;
  }

  async setRule(fundId: string, dto: SetFundAllocationRuleDto, actorId: string) {
    const rule = allocationRule(dto);
    const reason = requiredReason(dto.reason);
    await this.db.$transaction(async (tx) => {
      await lockAllocations(tx);
      const [fund] = await tx.$queryRaw<{ archivedAt: Date | null }[]>`
        SELECT "archivedAt" FROM finance_funds WHERE id = ${fundId}::uuid FOR UPDATE
      `;
      if (!fund) throw new NotFoundException('صندوق پیدا نشد.');
      if (fund.archivedAt) throw new ConflictException('صندوق بایگانی شده است.');
      const effectiveMonth = accountingMonth(todayAccountingDay()).start;
      const previous = await tx.financeFundAllocationRule.findFirst({
        where: { fundId },
        orderBy: { sequence: 'desc' },
      });
      if (
        previous &&
        previous.actorId === actorId &&
        previous.reason === reason &&
        +previous.effectiveMonth === +effectiveMonth &&
        previous.allocationMode === rule.allocationMode &&
        (previous.allocationValue?.toFixed() ?? null) === (rule.allocationValue?.toFixed() ?? null)
      )
        return;
      await tx.financeFundAllocationRule.create({
        data: { fundId, effectiveMonth, ...rule, actorId, reason },
      });
    });
    const fund = await this.funds.get(fundId);
    attachHumanAuditEvent(fund, {
      title: 'قاعدهٔ تخصیص صندوق ثبت شد.',
      operationType: 'UPDATE',
      entityName: fund.name,
      changes: [],
    });
    return fund;
  }

  private async approvalTransaction<T>(
    action: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    // A competing transaction may have committed after the snapshot was taken while waiting for the lock.
    for (let attempt = 0; ; attempt++) {
      try {
        return await this.db.$transaction(action, {
          isolationLevel: 'Serializable',
          timeout: 15000,
        });
      } catch (error) {
        if (
          !(error instanceof Prisma.PrismaClientKnownRequestError) ||
          (error.code !== 'P2034' && error.code !== 'P2002')
        )
          throw error;
        if (attempt >= 2)
          throw new ConflictException(
            'اطلاعات تخصیص هم‌زمان تغییر کرد. پیشنهاد را دوباره بررسی کنید.',
          );
      }
    }
  }

  private async calculate(
    tx: Prisma.TransactionClient,
    window: ReturnType<typeof accountingMonth>,
    today: string,
    at: Date | null,
    liquidity?: string,
  ): Promise<FundAllocationPreviewDto> {
    const month = isoDay(window.start);
    const endDay = isoDay(window.last);
    const previousMonth = isoDay(accountingMonth(isoDay(new Date(+window.start - oneDay))).start);
    const approval = await tx.financeFundAllocationApproval.findUnique({
      where: { month: window.start },
      include: approvalRelations,
    });
    if (approval) {
      const stored = presentApproval(approval);
      return {
        month,
        endDay,
        previousMonth,
        profit: {
          amountToman: stored.profitToman,
          quality: stored.estimated ? 'ESTIMATED' : 'KNOWN',
        },
        totalPercent: sumPercent(stored.lines),
        totalToman: String(
          stored.lines.reduce((sum, line) => sum + BigInt(line.amountToman ?? '0'), 0n),
        ),
        blockers: [],
        revision: approval.revision,
        lines: stored.lines,
        approval: stored,
      };
    }

    const report = await this.periods.readReport(tx, { from: month, to: endDay });
    const profit = report.total.afterTax;
    const eligible =
      profit.amountToman !== null && profit.quality !== 'INCOMPLETE'
        ? BigInt(profit.amountToman)
        : null;
    const candidates = await tx.$queryRaw<
      Array<{
        fundId: string;
        fundName: string;
        allocationMode: 'FIXED' | 'PERCENT';
        allocationValue: string;
      }>
    >`
      SELECT f.id AS "fundId", f.name AS "fundName",
        COALESCE(rule."allocationMode", f."allocationMode") AS "allocationMode",
        CASE WHEN rule.sequence IS NULL THEN f."allocationValue" ELSE rule."allocationValue" END AS "allocationValue"
      FROM finance_funds f
      LEFT JOIN LATERAL (
        SELECT sequence, "allocationMode", "allocationValue" FROM finance_fund_allocation_rules
        WHERE "fundId" = f.id AND "effectiveMonth" <= ${window.start}::date
        ORDER BY "effectiveMonth" DESC, sequence DESC LIMIT 1
      ) rule ON TRUE
      WHERE f."archivedAt" IS NULL
        AND f."createdAt" < (${isoDay(window.end)}::date::timestamp AT TIME ZONE 'Asia/Tehran')
        AND COALESCE(rule."allocationMode", f."allocationMode") <> 'MANUAL'
      ORDER BY f.id
    `;
    const lines = candidates.map((line) => {
      const value = new Prisma.Decimal(line.allocationValue);
      const amount =
        eligible !== null && eligible > 0n
          ? line.allocationMode === 'FIXED'
            ? BigInt(value.toFixed())
            : (eligible * basisPoints(value.toFixed())) / 10_000n
          : null;
      return { ...line, allocationValue: value.toFixed(), amountToman: amount?.toString() ?? null };
    });
    const total = lines.reduce((sum, line) => sum + BigInt(line.amountToman ?? '0'), 0n);
    const totalPercent = sumPercent(lines);
    const blockers: FundAllocationPreviewDto['blockers'] = [];
    if (endDay >= today) blockers.push('MONTH_OPEN');
    if (eligible === null) blockers.push('INCOMPLETE');
    else if (eligible <= 0n) blockers.push('NO_PROFIT');
    else if (total === 0n) blockers.push('NO_PROPOSAL');
    if (basisPoints(totalPercent) > 10_000n) blockers.push('PERCENT_LIMIT');
    if (eligible !== null && eligible > 0n && total > eligible) blockers.push('PROFIT_LIMIT');
    if (total > 0n) {
      if (liquidity === undefined) blockers.push('LIQUIDITY_UNKNOWN');
      else if (total > BigInt(liquidity)) blockers.push('LIQUIDITY_LIMIT');
      if (
        !at ||
        (await tx.financePeriod.findFirst({
          where: {
            startDay: { lte: day(today) },
            endDay: { gt: day(today) },
            closedAt: { not: null },
          },
          select: { startDay: true },
        }))
      )
        blockers.push('LEDGER_UNAVAILABLE');
    }
    const latestApproval = await tx.financeFundAllocationApproval.findFirst({
      orderBy: [{ recordedAt: 'desc' }, { month: 'desc' }],
      select: { id: true },
    });
    const revision = createHash('sha256')
      .update(JSON.stringify({ month, profit, lines, latestApproval }))
      .digest('hex');
    return {
      month,
      endDay,
      previousMonth,
      profit,
      totalPercent,
      blockers,
      totalToman: total.toString(),
      revision,
      lines,
      approval: null,
    };
  }
}

function basisPoints(value: string) {
  const [whole, fraction = ''] = value.split('.');
  return BigInt(whole + fraction.padEnd(2, '0'));
}

function sumPercent(
  lines: Pick<FundAllocationPreviewDto['lines'][number], 'allocationMode' | 'allocationValue'>[],
) {
  const points = lines.reduce(
    (sum, line) =>
      line.allocationMode === 'PERCENT' ? sum + basisPoints(line.allocationValue) : sum,
    0n,
  );
  return (points / 100n).toString() + '.' + (points % 100n).toString().padStart(2, '0');
}

function presentApproval(row: Approval): FundAllocationApprovalDto {
  const {
    id,
    month,
    profitToman,
    estimated,
    liquidityToman,
    evidence,
    actorId,
    journalId,
    recordedAt,
  } = row;
  return {
    id,
    month: isoDay(month),
    profitToman: profitToman.toFixed(),
    estimated,
    liquidityToman: liquidityToman.toString(),
    evidence,
    actorId,
    journalId,
    recordedAt: recordedAt.toISOString(),
    lines: row.lines.map((line) => ({
      fundId: line.fundId,
      fundName: line.fund.name,
      allocationMode: line.allocationMode,
      allocationValue: line.allocationValue.toFixed(),
      amountToman: line.amountToman.toString(),
    })),
  };
}

async function lockAllocations(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087686, 43)`;
}
