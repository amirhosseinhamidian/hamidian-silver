import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { FinanceOpeningAdjustment, Prisma } from '../../generated/prisma/client';
import { FinanceJournalKind, FinanceJournalSide } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  OpeningPeriod,
  OpeningPositionKind,
  OpeningRowKind,
  type AdjustFinanceOpeningDto,
  type FinanceOpeningRowDto,
  type PreviewFinanceOpeningDto,
} from './dto/finance-opening.dto';
import { FinanceAccountsService } from './finance-accounts.service';
import { FinanceJournalService } from './finance-journal.service';

const openingId = 1;
const maxJournalAmount = 9_223_372_036_854_775_807n;
const offsetAccount = 'opening:offset';
const positionLabels: Record<OpeningPositionKind, string> = {
  OWN_INVENTORY: 'موجودی اختصاصی',
  FUND_ASSET: 'دارایی صندوق‌ها',
  CUSTOMER_ADVANCE: 'پیش‌دریافت مشتریان',
  CUSTOMER_REFUND_DUE: 'تعهد استرداد به مشتریان',
  SUPPLIER_PAYABLE: 'بدهی به تأمین‌کنندگان',
  OTHER_LIABILITY: 'سایر تعهدات باز',
};

const liabilityKinds: ReadonlySet<OpeningRowKind> = new Set([
  OpeningRowKind.CUSTOMER_ADVANCE,
  OpeningRowKind.CUSTOMER_REFUND_DUE,
  OpeningRowKind.SUPPLIER_PAYABLE,
  OpeningRowKind.OTHER_LIABILITY,
]);

@Injectable()
export class FinanceOpeningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: FinanceAccountsService,
    private readonly journal: FinanceJournalService,
  ) {}

  async status(day?: string) {
    const record = await this.prisma.$transaction(async (tx) => {
      await useUtcTimestamps(tx);
      return tx.financeOpening.findUnique({
        where: { id: openingId },
        include: { adjustments: { orderBy: { sequence: 'asc' } } },
      });
    });
    let period: OpeningPeriod | null = null;
    if (day) {
      period = !record
        ? OpeningPeriod.UNCONFIGURED
        : day < record.startDay
          ? OpeningPeriod.HISTORICAL
          : OpeningPeriod.ACCOUNTING;
    }
    if (!record) return { opening: null, period };
    const { id: _id, rows, adjustments, ...opening } = record;
    return {
      opening: {
        ...opening,
        rows: readRows(rows),
        adjustments: adjustments.map(presentAdjustment),
      },
      period,
    };
  }

  preview(dto: PreviewFinanceOpeningDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      await useUtcTimestamps(tx);
      await lockOpening(tx);
      await assertUnconfigured(tx);

      const roster = await this.accounts.list(tx);
      const inputs = new Map(dto.accounts.map((entry) => [entry.accountId.toLowerCase(), entry]));
      if (
        inputs.size !== dto.accounts.length ||
        [...inputs.keys()].some((id) => !roster.some((account) => account.id === id))
      ) {
        throw new BadRequestException('شناسهٔ حساب تکراری یا نامعتبر است.');
      }

      const rows: FinanceOpeningRowDto[] = roster.map((account) => {
        const input = inputs.get(account.id);
        return {
          id: `account:${account.id}`,
          kind: OpeningRowKind[account.kind],
          label: account.label,
          sourceRef: account.id,
          ...verifiedAmount(input?.amountToman, input?.evidenceRef, true),
        };
      });

      const references = new Set<string>();
      const kinds = new Set<OpeningPositionKind>();
      for (const input of dto.positions) {
        const sourceRef = required(input.sourceRef, 'شناسهٔ منبع');
        const key = `${input.kind}:${sourceRef}`;
        if (references.has(key))
          throw new BadRequestException('شناسهٔ منبع در یک گروه تکراری است.');
        references.add(key);
        kinds.add(input.kind);
        rows.push({
          id: `position:${randomUUID()}`,
          kind: OpeningRowKind[input.kind],
          label: required(input.label, 'عنوان قلم'),
          sourceRef,
          ...verifiedAmount(input.amountToman, input.evidenceRef, false),
        });
      }
      for (const kind of Object.values(OpeningPositionKind)) {
        if (kinds.has(kind)) continue;
        rows.push({
          id: `position:${kind.toLowerCase()}`,
          kind: OpeningRowKind[kind],
          label: positionLabels[kind],
          sourceRef: '',
          amountToman: null,
          evidenceRef: null,
        });
      }

      const [{ epochMillis }] = await tx.$queryRaw<[{ epochMillis: bigint }]>`
        SELECT (EXTRACT(EPOCH FROM
          (${dto.startDay}::date::timestamp AT TIME ZONE 'Asia/Tehran')
        ) * 1000)::bigint AS "epochMillis"
      `;
      const startAt = new Date(Number(epochMillis));
      const snapshot = { token: randomUUID(), startDay: dto.startDay, startAt };
      const data = { ...snapshot, rows: rows.map((row) => ({ ...row })) };
      await tx.financeOpeningPreview.upsert({
        where: { actorId },
        create: { actorId, ...data },
        update: data,
      });
      return { ...snapshot, rows };
    });
  }

  confirm(token: string, actorId: string) {
    return this.prisma.$transaction(
      async (tx) => {
        await useUtcTimestamps(tx);
        await lockOpening(tx);
        await assertUnconfigured(tx);
        const preview = await tx.financeOpeningPreview.findUnique({ where: { actorId } });
        if (!preview || preview.token !== token.toLowerCase()) {
          throw new ConflictException('پیش‌نمایش معتبر نیست. دوباره پیش‌نمایش بگیرید.');
        }

        const rows = readRows(preview.rows);
        // Prevent new accounts and lifecycle changes between validation and commit.
        await tx.$executeRaw`LOCK TABLE "finance_accounts" IN SHARE MODE`;
        const current = await this.accounts.list(tx);
        const accountsById = new Map(current.map((account) => [account.id, account]));
        const previewAccounts = rows.filter((row) => row.id.startsWith('account:'));
        if (
          previewAccounts.length !== current.length ||
          previewAccounts.some((row) => {
            const account = accountsById.get(row.sourceRef);
            return !account || account.label !== row.label || account.kind !== row.kind;
          })
        ) {
          throw new ConflictException(
            'فهرست حساب‌های مالی تغییر کرده است. دوباره پیش‌نمایش بگیرید.',
          );
        }

        const { startDay, startAt } = preview;
        const opening = await tx.financeOpening.create({
          data: {
            id: openingId,
            startDay,
            startAt,
            actorId,
            rows: preview.rows as Prisma.InputJsonArray,
          },
        });
        for (const row of rows) {
          if (row.amountToman === null) continue;
          await this.postChange(tx, row, BigInt(row.amountToman), {
            sourceNamespace: 'finance.opening',
            sourceId: row.id,
            effectiveAt: startAt,
            actorId,
            evidenceRef: row.evidenceRef!,
          });
        }
        await tx.financeOpeningPreview.deleteMany();
        return {
          startDay,
          startAt,
          actorId,
          confirmedAt: opening.confirmedAt,
          rows,
          adjustments: [],
        };
      },
      { timeout: 30_000 },
    );
  }

  adjust(dto: AdjustFinanceOpeningDto, actorId: string) {
    return this.prisma.$transaction(async (tx) => {
      await useUtcTimestamps(tx);
      await lockOpening(tx);
      const opening = await tx.financeOpening.findUnique({ where: { id: openingId } });
      if (!opening) throw new ConflictException('ابتدا افتتاحیه را ثبت کنید.');
      const row = readRows(opening.rows).find((item) => item.id === dto.rowId);
      if (!row) throw new NotFoundException('قلم افتتاحیه پیدا نشد.');

      const { amountToman, evidenceRef } = verifiedAmount(
        dto.amountToman,
        dto.evidenceRef,
        row.id.startsWith('account:'),
      );
      const amount = BigInt(amountToman!);
      const evidence = evidenceRef!;
      const reason = required(dto.reason, 'دلیل تعدیل');
      const id = dto.requestId.toLowerCase();
      const existing = await tx.financeOpeningAdjustment.findUnique({ where: { id } });
      if (existing) {
        if (
          existing.rowId !== row.id ||
          existing.amountToman !== amount ||
          existing.evidenceRef !== evidence ||
          existing.reason !== reason ||
          existing.actorId !== actorId
        ) {
          throw new ConflictException('این شناسهٔ تعدیل قبلاً با اطلاعات دیگری ثبت شده است.');
        }
        return presentAdjustment(existing);
      }

      const previous = await tx.financeOpeningAdjustment.findFirst({
        where: { openingId, rowId: row.id },
        orderBy: { sequence: 'desc' },
      });
      const previousAmountToman =
        previous?.amountToman ?? (row.amountToman === null ? null : BigInt(row.amountToman));
      const effectiveAt = new Date(Math.max(Date.now(), opening.startAt.valueOf()));
      const adjustment = await tx.financeOpeningAdjustment.create({
        data: {
          id,
          openingId,
          rowId: row.id,
          previousAmountToman,
          amountToman: amount,
          evidenceRef: evidence,
          reason,
          actorId,
          effectiveAt,
        },
      });
      // With an unknown prior value, there are no postings to offset. The stored prior value stays null.
      await this.postChange(tx, row, amount - (previousAmountToman ?? 0n), {
        sourceNamespace: 'finance.opening-adjustment',
        sourceId: id,
        effectiveAt,
        actorId,
        evidenceRef: evidence,
        reason,
      });
      return presentAdjustment(adjustment);
    });
  }

  private async postChange(
    tx: Prisma.TransactionClient,
    row: FinanceOpeningRowDto,
    delta: bigint,
    source: {
      sourceNamespace: string;
      sourceId: string;
      effectiveAt: Date;
      actorId: string;
      evidenceRef: string;
      reason?: string;
    },
  ) {
    const signedDebit = liabilityKinds.has(row.kind) ? -delta : delta;
    const side = signedDebit < 0n ? FinanceJournalSide.CREDIT : FinanceJournalSide.DEBIT;
    const offsetSide =
      side === FinanceJournalSide.DEBIT ? FinanceJournalSide.CREDIT : FinanceJournalSide.DEBIT;
    const accountRef = row.id.startsWith('account:')
      ? `finance-account:${row.sourceRef}`
      : `opening:${row.kind.toLowerCase()}:${row.id.slice('position:'.length)}`;
    let remaining = signedDebit < 0n ? -signedDebit : signedDebit;
    for (let occurrence = 1; remaining > 0n; occurrence++) {
      const amountToman = remaining > maxJournalAmount ? maxJournalAmount : remaining;
      await this.journal.post(tx, {
        ...source,
        occurrence,
        kind: FinanceJournalKind.OPENING_BALANCE,
        postings: [
          { accountRef, side, amountToman },
          { accountRef: offsetAccount, side: offsetSide, amountToman },
        ],
      });
      remaining -= amountToman;
    }
  }
}

async function useUtcTimestamps(tx: Prisma.TransactionClient) {
  // Prisma's PostgreSQL adapter normalizes timestamp text as UTC. Make the session agree.
  await tx.$executeRaw`SET LOCAL TIME ZONE 'UTC'`;
}

async function lockOpening(tx: Prisma.TransactionClient) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(1163087686, 12)`;
}

async function assertUnconfigured(tx: Prisma.TransactionClient) {
  if (await tx.financeOpening.findUnique({ where: { id: openingId }, select: { id: true } })) {
    throw new ConflictException('تاریخ شروع حسابداری قبلاً ثبت شده است.');
  }
}

function readRows(rows: Prisma.JsonValue) {
  return rows as unknown as FinanceOpeningRowDto[];
}

function required(value: string, label: string) {
  const clean = value.trim();
  if (!clean || clean.includes('\0')) throw new BadRequestException(`${label} معتبر نیست.`);
  return clean;
}

function verifiedAmount(
  amount: string | null | undefined,
  evidence: string | undefined,
  signed: boolean,
) {
  if (amount == null)
    return {
      amountToman: null,
      evidenceRef: evidence == null ? null : required(evidence, 'مرجع مستند'),
    };
  const numeric = BigInt(amount);
  if (numeric > maxJournalAmount || numeric < (signed ? -maxJournalAmount : 0n)) {
    throw new BadRequestException('مبلغ این قلم خارج از محدودهٔ مجاز است.');
  }
  return { amountToman: numeric.toString(), evidenceRef: required(evidence ?? '', 'مرجع مستند') };
}

function presentAdjustment({
  openingId: _opening,
  sequence: _sequence,
  previousAmountToman,
  amountToman,
  ...record
}: FinanceOpeningAdjustment) {
  return {
    ...record,
    previousAmountToman: previousAmountToman?.toString() ?? null,
    amountToman: amountToman.toString(),
  };
}
