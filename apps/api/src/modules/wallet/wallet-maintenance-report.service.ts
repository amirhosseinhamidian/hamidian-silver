import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { WalletOperationKind } from '../../generated/prisma/enums';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type { WalletDashboardDto, WalletMaintenanceReportDto } from './dto/wallet-maintenance.dto';
import { exactWalletToman } from './wallet-ledger.service';

const pageSize = 25;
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

  async report(page: number, status: 'open' | 'resolved'): Promise<WalletMaintenanceReportDto> {
    const [{ asOf, available, pending, reserved, expired, captured, revoked, awaitingExpiry }] =
      await this.db.$queryRaw<TotalsRow[]>`
        SELECT CURRENT_TIMESTAMP AS "asOf",
          COALESCE(SUM("availableToman") FILTER (WHERE "expiresAt" > CURRENT_TIMESTAMP), 0) AS available,
          COALESCE(SUM("pendingToman") FILTER (WHERE "expiresAt" > CURRENT_TIMESTAMP), 0) AS pending,
          COALESCE(SUM("reservedToman"), 0) AS reserved,
          COALESCE(SUM("expiredToman"), 0) AS expired,
          COALESCE(SUM("capturedToman"), 0) AS captured,
          COALESCE(SUM("revokedToman"), 0) AS revoked,
          COALESCE(SUM("pendingToman"::bigint + "availableToman") FILTER (
            WHERE "expiresAt" <= CURRENT_TIMESTAMP
          ), 0)::bigint AS "awaitingExpiry"
        FROM "wallet_lots"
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
