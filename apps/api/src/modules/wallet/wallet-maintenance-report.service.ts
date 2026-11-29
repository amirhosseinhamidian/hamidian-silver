import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '../../generated/prisma/client';
import type { WalletOperationKind } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type {
  WalletDashboardDto,
  WalletMaintenanceReportDto,
  WalletOperationsReportDto,
} from './dto/wallet-maintenance.dto';
import { exactWalletToman } from './wallet-ledger.service';

const pageSize = 25;
const operationPageSize = 8;
const tehranDay = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const tehranMonth = new Intl.DateTimeFormat('en-u-ca-persian-nu-latn', {
  timeZone: 'Asia/Tehran',
  year: 'numeric',
  month: '2-digit',
});
const dayMs = 86_400_000;
// Read enough civil days to cover all twelve displayed Persian months near a month boundary.
const trendLookbackDays = 380;

function persianMonth(date: Date) {
  const parts = tehranMonth.formatToParts(date);
  return {
    year: Number(parts.find(({ type }) => type === 'year')?.value),
    month: Number(parts.find(({ type }) => type === 'month')?.value),
  };
}

function monthKey(year: number, month: number) {
  return `${year}-${String(month).padStart(2, '0')}`;
}
type TotalsRow = {
  asOf: Date;
  walletCustomers: bigint;
  spendableToman: bigint;
  expiringCustomers: bigint;
  expiringToman: bigint;
  available: bigint;
  pending: bigint;
  reserved: bigint;
  expired: bigint;
  captured: bigint;
  revoked: bigint;
  awaitingExpiry: bigint;
};

@Injectable()
export class WalletMaintenanceReportService {
  constructor(
    private readonly db: PrismaService,
    private readonly config: ConfigService,
  ) {}

  async dashboard(asOf = new Date()): Promise<WalletDashboardDto> {
    const [summary, daily, activity] = await Promise.all([
      this.db.$queryRaw<
        Array<{ customers: bigint; expiring: bigint; purchase: bigint; referral: bigint }>
      >`
        SELECT COUNT(DISTINCT "userId") FILTER (WHERE "availableToman" > 0 AND "expiresAt" > ${asOf}) AS customers,
          COALESCE(SUM("availableToman") FILTER (WHERE "expiresAt" > ${asOf}
            AND "expiresAt" <= ${new Date(asOf.getTime() + 7 * dayMs)}), 0) AS expiring,
          COALESCE(SUM("grantedToman") FILTER (WHERE source = 'PURCHASE'), 0) AS purchase,
          COALESCE(SUM("grantedToman") FILTER (WHERE source = 'REFERRAL'), 0) AS referral
        FROM "wallet_lots"
        WHERE "createdAt" <= ${asOf}
      `,
      this.db.$queryRaw<Array<{ day: string; issued: bigint; captured: bigint }>>`
        SELECT to_char(operation."recordedAt" AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
          COALESCE(SUM(entry."amountToman") FILTER (WHERE operation.kind = 'GRANT'), 0) AS issued,
          COALESCE(SUM(entry."amountToman") FILTER (WHERE operation.kind = 'CAPTURE'), 0) AS captured
        FROM "wallet_operations" operation JOIN "wallet_ledger_entries" entry
          ON entry."operationId" = operation.id
        WHERE operation.kind IN ('GRANT', 'CAPTURE')
          AND operation."recordedAt" >= ${new Date(asOf.getTime() - trendLookbackDays * dayMs)}
          AND operation."recordedAt" <= ${asOf}
        GROUP BY 1
      `,
      this.db.$queryRaw<
        Array<{ id: string; kind: WalletOperationKind; recordedAt: Date; amount: bigint }>
      >`
        SELECT recent.id, recent.kind, recent."recordedAt", SUM(entry."amountToman") AS amount
        FROM (
          SELECT operation.id, operation.sequence, operation.kind, operation."recordedAt"
          FROM "wallet_operations" operation
          WHERE operation.kind IN ('GRANT', 'ACTIVATE', 'CAPTURE', 'EXPIRE', 'REVOKE_GRANT', 'REVERSE_CAPTURE')
            AND operation."recordedAt" <= ${asOf}
            AND EXISTS (SELECT 1 FROM "wallet_ledger_entries" WHERE "operationId" = operation.id)
          ORDER BY operation.sequence DESC LIMIT 5
        ) recent JOIN "wallet_ledger_entries" entry ON entry."operationId" = recent.id
        GROUP BY recent.id, recent.sequence, recent.kind, recent."recordedAt"
        ORDER BY recent.sequence DESC
      `,
    ]);

    const current = persianMonth(asOf);
    const currentIndex = current.year * 12 + current.month - 1;
    const months = Array.from({ length: 12 }, (_, index) => {
      const month = currentIndex - 11 + index;
      return {
        month: monthKey(Math.floor(month / 12), (month % 12) + 1),
        issuedToman: 0,
        capturedToman: 0,
      };
    });
    const byMonth = new Map(months.map((row) => [row.month, row]));
    for (const day of daily) {
      const { year, month } = persianMonth(new Date(`${day.day}T12:00:00Z`));
      const row = byMonth.get(monthKey(year, month));
      if (row) {
        row.issuedToman = exactWalletToman(BigInt(row.issuedToman) + day.issued);
        row.capturedToman = exactWalletToman(BigInt(row.capturedToman) + day.captured);
      }
    }
    const [{ customers, expiring, purchase, referral }] = summary;
    return {
      asOf: asOf.toISOString(),
      activeCustomers: exactWalletToman(customers),
      expiringInSevenDaysToman: exactWalletToman(expiring),
      purchaseIssuedToman: exactWalletToman(purchase),
      referralIssuedToman: exactWalletToman(referral),
      months,
      activity: activity.map(({ id, kind, recordedAt, amount }) => ({
        id,
        kind,
        recordedAt: recordedAt.toISOString(),
        amountToman: exactWalletToman(amount),
      })),
    };
  }

  async operations(
    days: 7 | 30,
    page: number,
    asOf = new Date(),
  ): Promise<WalletOperationsReportDto> {
    const window = Prisma.sql`operation.kind IN ('GRANT', 'ACTIVATE', 'CAPTURE', 'EXPIRE', 'REVOKE_GRANT', 'REVERSE_CAPTURE')
      AND operation."recordedAt" >= ((((${asOf}::timestamptz AT TIME ZONE 'Asia/Tehran')::date - ${days - 1}::int)::timestamp) AT TIME ZONE 'Asia/Tehran')
      AND operation."recordedAt" <= ${asOf}`;
    const [groups, history, [expiry]] = await Promise.all([
      this.db.$queryRaw<
        Array<{ day: string; kind: WalletOperationKind; count: bigint; amount: bigint }>
      >`
        SELECT to_char(operation."recordedAt" AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD') AS day,
          operation.kind, COUNT(DISTINCT operation.id) AS count, SUM(entry."amountToman") AS amount
        FROM "wallet_operations" operation JOIN "wallet_ledger_entries" entry
          ON entry."operationId" = operation.id
        WHERE ${window}
        GROUP BY 1, 2
      `,
      this.db.$queryRaw<
        Array<{
          id: string;
          kind: WalletOperationKind;
          recordedAt: Date;
          amount: bigint;
          recordedByAdmin: boolean;
        }>
      >`
        SELECT recent.id, recent.kind, recent."recordedAt", recent."recordedByAdmin", SUM(entry."amountToman") AS amount
        FROM (
          SELECT operation.id, operation.sequence, operation.kind, operation."recordedAt", operation."actorUserId" IS NOT NULL AS "recordedByAdmin"
          FROM "wallet_operations" operation
          WHERE ${window}
            AND EXISTS (SELECT 1 FROM "wallet_ledger_entries" WHERE "operationId" = operation.id)
          ORDER BY operation."recordedAt" DESC, operation.sequence DESC
          LIMIT ${operationPageSize + 1} OFFSET ${(page - 1) * operationPageSize}
        ) recent JOIN "wallet_ledger_entries" entry ON entry."operationId" = recent.id
        GROUP BY recent.id, recent.sequence, recent.kind, recent."recordedAt", recent."recordedByAdmin"
        ORDER BY recent."recordedAt" DESC, recent.sequence DESC
      `,
      this.db.$queryRaw<Array<{ customers: bigint; amount: bigint }>>`
        SELECT COUNT(DISTINCT "userId") AS customers, COALESCE(SUM("availableToman"), 0) AS amount
        FROM "wallet_lots"
        WHERE "availableToman" > 0 AND "createdAt" <= ${asOf} AND "expiresAt" > ${asOf}
          AND "expiresAt" <= ${new Date(asOf.getTime() + 7 * dayMs)}
      `,
    ]);

    const finalDay = new Date(`${tehranDay.format(asOf)}T00:00:00Z`).getTime();
    const daily = Array.from({ length: days }, (_, index) => ({
      day: new Date(finalDay - (days - 1 - index) * dayMs).toISOString().slice(0, 10),
      issued: 0,
      activated: 0,
      returned: 0,
    }));
    const series = { GRANT: 'issued', ACTIVATE: 'activated', REVERSE_CAPTURE: 'returned' } as const;
    const byDay = new Map(daily.map((day) => [day.day, day]));
    const totals = new Map<WalletOperationKind, { count: bigint; amount: bigint }>();
    for (const { day, kind, count, amount } of groups) {
      const total = totals.get(kind) ?? { count: 0n, amount: 0n };
      totals.set(kind, { count: total.count + count, amount: total.amount + amount });
      const row = byDay.get(day);
      if (row && (kind === 'GRANT' || kind === 'ACTIVATE' || kind === 'REVERSE_CAPTURE')) {
        row[series[kind]] = exactWalletToman(count);
      }
    }
    return {
      asOf: asOf.toISOString(),
      expiringCustomers: exactWalletToman(expiry.customers),
      expiringToman: exactWalletToman(expiry.amount),
      totals: [...totals].map(([kind, { count, amount }]) => ({
        kind,
        count: exactWalletToman(count),
        amountToman: exactWalletToman(amount),
      })),
      daily,
      items: history
        .slice(0, operationPageSize)
        .map(({ id, kind, recordedAt, amount, recordedByAdmin }) => ({
          id,
          kind,
          recordedAt: recordedAt.toISOString(),
          amountToman: exactWalletToman(amount),
          recordedByAdmin,
        })),
      page,
      hasMore: history.length > operationPageSize,
    };
  }

  async report(page: number, status: 'open' | 'resolved'): Promise<WalletMaintenanceReportDto> {
    const [
      {
        asOf,
        walletCustomers,
        spendableToman,
        expiringCustomers,
        expiringToman,
        available,
        pending,
        reserved,
        expired,
        captured,
        revoked,
        awaitingExpiry,
      },
    ] = await this.db.$queryRaw<TotalsRow[]>`
        SELECT CURRENT_TIMESTAMP AS "asOf",
          COUNT(DISTINCT "userId") AS "walletCustomers",
          COALESCE(SUM("spendableToman") FILTER (WHERE "expiresAt" > CURRENT_TIMESTAMP), 0) AS "spendableToman",
          COUNT(DISTINCT "userId") FILTER (WHERE "spendableToman" > 0 AND "expiresAt" > CURRENT_TIMESTAMP
            AND "expiresAt" <= CURRENT_TIMESTAMP + INTERVAL '168 hours') AS "expiringCustomers",
          COALESCE(SUM("spendableToman") FILTER (WHERE "expiresAt" > CURRENT_TIMESTAMP
            AND "expiresAt" <= CURRENT_TIMESTAMP + INTERVAL '168 hours'), 0) AS "expiringToman",
          COALESCE(SUM("availableToman") FILTER (WHERE "expiresAt" > CURRENT_TIMESTAMP), 0) AS available,
          COALESCE(SUM("pendingToman") FILTER (WHERE "expiresAt" IS NULL OR "expiresAt" > CURRENT_TIMESTAMP), 0) AS pending,
          COALESCE(SUM("reservedToman"), 0) AS reserved,
          COALESCE(SUM("expiredToman"), 0) AS expired,
          COALESCE(SUM("capturedToman"), 0) AS captured,
          COALESCE(SUM("revokedToman"), 0) AS revoked,
          COALESCE(SUM("pendingToman"::bigint + "availableToman") FILTER (
            WHERE "expiresAt" <= CURRENT_TIMESTAMP
          ), 0)::bigint AS "awaitingExpiry"
        FROM (
          SELECT lot.*, CASE WHEN COALESCE(job."recoveryDueToman", 0) = 0 AND job."nextAttemptAt" IS NULL
            THEN lot."availableToman" ELSE 0 END AS "spendableToman"
          FROM "wallet_lots" lot LEFT JOIN "referral_grant_jobs" job ON job."lotId" = lot.id
        ) balances
      `;
    const issues = await this.db.walletReconciliationIssue.findMany({
      where: { resolvedAt: status === 'open' ? null : { not: null } },
      orderBy: [{ detectedAt: 'desc' }, { subject: 'desc' }, { subjectId: 'desc' }],
      skip: (page - 1) * pageSize,
      take: pageSize + 1,
    });
    const items = issues.slice(0, pageSize);
    const orders = await this.db.order.findMany({
      where: { id: { in: items.map(({ orderId }) => orderId) } },
      select: { id: true, orderNumber: true },
    });
    const orderNumbers = new Map(orders.map(({ id, orderNumber }) => [id, orderNumber]));
    return {
      asOf: asOf.toISOString(),
      enabled: this.config.get<boolean>('WALLET_MAINTENANCE_ENABLED', false) === true,
      walletCustomers: exactWalletToman(walletCustomers),
      spendableToman: exactWalletToman(spendableToman),
      expiringCustomers: exactWalletToman(expiringCustomers),
      expiringToman: exactWalletToman(expiringToman),
      totals: {
        availableToman: exactWalletToman(available),
        pendingToman: exactWalletToman(pending),
        reservedToman: exactWalletToman(reserved),
        expiredToman: exactWalletToman(expired),
        capturedToman: exactWalletToman(captured),
        revokedToman: exactWalletToman(revoked),
        awaitingExpiryToman: exactWalletToman(awaitingExpiry),
      },
      issues: items.map(({ detectedAt, resolvedAt, ...issue }) => ({
        ...issue,
        orderNumber: orderNumbers.get(issue.orderId) ?? null,
        detectedAt: detectedAt.toISOString(),
        resolvedAt: resolvedAt?.toISOString() ?? null,
      })),
      page,
      hasMore: issues.length > pageSize,
    };
  }
}
