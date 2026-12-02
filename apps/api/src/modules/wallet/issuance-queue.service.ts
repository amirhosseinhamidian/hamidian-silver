import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import {
  issuanceQueueReasons,
  type IssuanceQueueItemDto,
  type IssuanceQueuePageDto,
  type IssuanceQueueQueryDto,
} from './dto/issuance-queue.dto';
import { exactWalletToman } from './wallet-ledger.service';

const pageSize = 20;
const uuid = /^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i;
const publicReasons: ReadonlySet<string> = new Set(issuanceQueueReasons);
type Item = Omit<IssuanceQueueItemDto, 'reason' | 'lastAttemptAt' | 'nextRetryAt'> & {
  reason: string | null;
  lastAttemptAt: string | null;
  nextRetryAt: string | null;
};

@Injectable()
export class IssuanceQueueService {
  constructor(private readonly db: PrismaService) {}

  async report(query: IssuanceQueueQueryDto, now = new Date()): Promise<IssuanceQueuePageDto> {
    const filter = {
      all: Prisma.sql`TRUE`,
      purchase: Prisma.sql`source = 'PURCHASE'`,
      referral: Prisma.sql`source = 'REFERRAL'`,
      errors: Prisma.sql`stage = 'ATTENTION'`,
    }[query.filter ?? 'all'];
    const q = query.q;
    const search = !q
      ? Prisma.sql`TRUE`
      : uuid.test(q)
        ? Prisma.sql`("referenceId" = ${q}::uuid OR "orderId" = ${q}::uuid)`
        : Prisma.sql`lower("orderNumber") = lower(${q})`;
    const [row] = await this.db.$queryRaw<
      Array<{
        pending: bigint;
        ready: bigint;
        attention: bigint;
        total: bigint;
        page: number;
        items: Item[];
        latestProcessingAt: Date | null;
        latestSource: IssuanceQueueItemDto['source'] | null;
        latestAt: Date | null;
      }>
    >`
      WITH control AS (
        SELECT EXISTS (
          SELECT 1 FROM "growth_credit_issuance_control" WHERE id = 1 AND mode = 'LIVE'
        ) AS live
      ), jobs AS (
        SELECT 'PURCHASE' AS source, job."orderId" AS "referenceId", job."orderId",
          orders."orderNumber", NULL::text AS recipient, job.status::text AS status,
          CASE
            WHEN job."reviewHeldAt" IS NOT NULL THEN 'ATTENTION'
            WHEN job.status = 'DEAD_LETTER' OR job."resultCode" = 'PROCESSING_FAILED' THEN 'ATTENTION'
            WHEN job.status IN ('COMPLETED', 'SKIPPED') THEN 'FINISHED'
            WHEN job.status = 'PROCESSING' AND job."leaseUntil" > ${now} THEN 'IN_PROGRESS'
            WHEN job.status = 'PROCESSING' THEN 'ATTENTION'
            WHEN job."nextAttemptAt" <= ${now} AND (control.live OR job.calculation IS NOT NULL)
              AND (job.calculation IS NOT NULL OR NOT EXISTS (
                SELECT 1 FROM "purchase_reward_jobs" prior
                WHERE prior."userId" = job."userId" AND prior.sequence < job.sequence
                  AND prior.calculation IS NULL AND prior.status IN ('PENDING', 'PROCESSING')
              )) THEN 'DUE'
            ELSE 'WAITING'
          END AS stage,
          CASE WHEN job."reviewHeldAt" IS NOT NULL THEN 'REVIEW_HOLD'
            WHEN job.status = 'PROCESSING' AND job."leaseUntil" <= ${now} THEN 'LEASE_EXPIRED'
            ELSE job."resultCode" END AS reason,
          job.attempts, CASE WHEN job."resultCode" IS DISTINCT FROM 'LEASE_EXHAUSTED'
            THEN job."finishedAt" END AS "lastAttemptAt",
          CASE WHEN job.status IN ('PENDING', 'WAITING') AND job."reviewHeldAt" IS NULL
            THEN job."nextAttemptAt" END AS "nextRetryAt",
          (job.status = 'DEAD_LETTER' AND job."reviewHeldAt" IS NULL) AS "canRetry",
          COALESCE(job."finishedAt", job."paidAt") AS "sortAt"
        FROM "purchase_reward_jobs" job JOIN "orders" orders ON orders.id = job."orderId"
        CROSS JOIN control
        UNION ALL
        SELECT 'REFERRAL', job."attributionId", account."firstOrderId", orders."orderNumber",
          job.recipient::text, job.status::text,
          CASE
            WHEN job."recoveryDueToman" > 0 OR job."resultCode" IN ('PROCESSING_ERROR', 'RISK_PENDING')
              THEN 'ATTENTION'
            WHEN job."nextAttemptAt" <= ${now} AND (control.live OR job."lotId" IS NOT NULL)
              THEN 'DUE'
            WHEN job.status = 'PENDING' OR job."nextAttemptAt" IS NOT NULL THEN 'WAITING'
            ELSE 'FINISHED'
          END,
          CASE WHEN job."recoveryDueToman" > 0 THEN 'RECOVERY_DUE' ELSE job."resultCode" END,
          job.attempts, CASE WHEN job."resultCode" IS DISTINCT FROM 'PROCESSING_ERROR'
            THEN job."processedAt" END,
          job."nextAttemptAt", false, COALESCE(job."processedAt", account."claimedAt")
        FROM "referral_grant_jobs" job
        JOIN "referral_attributions" account ON account.id = job."attributionId"
        LEFT JOIN "orders" orders ON orders.id = account."firstOrderId"
        CROSS JOIN control
      ), filtered AS (
        SELECT * FROM jobs WHERE ${filter} AND ${search}
      ), totals AS (
        SELECT COUNT(*) AS total FROM filtered
      ), bounds AS (
        SELECT total, GREATEST(1, LEAST(${query.page ?? 1}::int,
          ((total + ${pageSize - 1}) / ${pageSize})::int)) AS page FROM totals
      ), rows AS (
        SELECT * FROM filtered
        ORDER BY CASE stage WHEN 'ATTENTION' THEN 1 WHEN 'DUE' THEN 2
          WHEN 'IN_PROGRESS' THEN 3 WHEN 'WAITING' THEN 4 ELSE 5 END,
          "sortAt" DESC, source, "referenceId", recipient
        LIMIT ${pageSize} OFFSET (SELECT (page - 1) * ${pageSize} FROM bounds)
      ), summary AS (
        SELECT COUNT(*) FILTER (WHERE stage = 'WAITING') AS pending,
          COUNT(*) FILTER (WHERE stage = 'DUE') AS ready,
          COUNT(*) FILTER (WHERE stage = 'ATTENTION') AS attention,
          MAX("lastAttemptAt") AS "latestProcessingAt" FROM jobs
      ), latest AS (
        SELECT source, "createdAt" FROM "wallet_lots"
        WHERE "createdAt" <= ${now} ORDER BY "createdAt" DESC, id DESC LIMIT 1
      )
      SELECT summary.*, bounds.*, latest.source AS "latestSource", latest."createdAt" AS "latestAt",
        COALESCE((
          SELECT jsonb_agg(to_jsonb(rows) - 'sortAt'
            ORDER BY CASE rows.stage WHEN 'ATTENTION' THEN 1 WHEN 'DUE' THEN 2
              WHEN 'IN_PROGRESS' THEN 3 WHEN 'WAITING' THEN 4 ELSE 5 END,
              rows."sortAt" DESC, rows.source, rows."referenceId", rows.recipient)
          FROM rows
        ), '[]'::jsonb) AS items
      FROM bounds CROSS JOIN summary LEFT JOIN latest ON TRUE
    `;
    return {
      asOf: now.toISOString(),
      summary: {
        pending: exactWalletToman(row.pending),
        ready: exactWalletToman(row.ready),
        attention: exactWalletToman(row.attention),
        latestProcessingAt: row.latestProcessingAt?.toISOString() ?? null,
        latestIssue:
          row.latestSource && row.latestAt
            ? { source: row.latestSource, occurredAt: row.latestAt.toISOString() }
            : null,
      },
      items: row.items.map(({ reason, lastAttemptAt, nextRetryAt, ...item }) => ({
        ...item,
        reason:
          reason && publicReasons.has(reason)
            ? (reason as IssuanceQueueItemDto['reason'])
            : reason
              ? 'OTHER'
              : null,
        lastAttemptAt: lastAttemptAt === null ? null : new Date(lastAttemptAt).toISOString(),
        nextRetryAt: nextRetryAt === null ? null : new Date(nextRetryAt).toISOString(),
      })),
      total: exactWalletToman(row.total),
      page: row.page,
      pageSize,
    };
  }
}
