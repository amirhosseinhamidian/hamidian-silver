import { Prisma } from '../../generated/prisma/client';
import type { FinanceReportsRangeDto } from './dto/finance-reports-v2.dto';
import { cashFlow } from './finance-cash-flow.query';
import { isoDay, range } from './finance-movement';

export function reportDates(query: FinanceReportsRangeDto) {
  const { from, to } = range(query);
  return {
    start: Prisma.sql`(${isoDay(from)}::date::timestamp AT TIME ZONE 'Asia/Tehran')`,
    stop: Prisma.sql`((${isoDay(to)}::date + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`,
  };
}

export function channelFilter(query: FinanceReportsRangeDto) {
  return query.channel
    ? Prisma.sql`AND o.channel = ${query.channel}::"OrderChannel"`
    : Prisma.empty;
}

export function reportCash(query: FinanceReportsRangeDto) {
  return Prisma.sql`
    ${cashFlow(query, [])},
    report_cash AS (
      SELECT c.* FROM cash c LEFT JOIN orders o ON o.id = c."orderId"
      WHERE c.status = 'CONFIRMED' ${channelFilter(query)}
    )
  `;
}

export function reportDocuments(query: FinanceReportsRangeDto, paymentReceipts: boolean) {
  const { start, stop } = reportDates(query);
  return Prisma.sql`
    ${reportCash(query)},
    cash_subjects AS (
      SELECT c.id, c.source, c.title, c.day, c."journalId"
      FROM report_cash c
      WHERE c.source IN ('SUPPLIER', 'PLATING', 'EXPENSE', 'REFUND_PAYOUT')
        OR (${paymentReceipts} AND c.source = 'RECEIPT' AND c.method = 'CARD')
    ),
    subjects AS (
      SELECT * FROM cash_subjects
      UNION ALL
      SELECT e.id::text, 'JOURNAL', e."sourceNamespace",
        to_char(e."effectiveAt" AT TIME ZONE 'Asia/Tehran', 'YYYY-MM-DD'), e.id
      FROM finance_journal_events e LEFT JOIN orders o ON o.id = e."orderId"
      WHERE e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop} ${channelFilter(query)}
        AND EXISTS (SELECT 1 FROM finance_documents d WHERE d."eventId" = e.id)
        AND NOT EXISTS (SELECT 1 FROM cash_subjects c WHERE c."journalId" = e.id)
    ),
    files AS (
      SELECT s.id AS subject, s.source, d.id::text, 'finance' AS storage,
        CASE
          WHEN d."eventId" IS NOT NULL THEN 'journal'
          WHEN d."supplierTransferId" IS NOT NULL THEN 'supplier'
          WHEN d."currentExpenseId" IS NOT NULL THEN 'expense'
          WHEN d."platingExpenseId" IS NOT NULL THEN 'plating'
          ELSE 'refund-payout'
        END AS owner,
        COALESCE(d."eventId"::text, s.id) AS "ownerId", d."mimeType", d.category::text, d."sizeBytes"
      FROM subjects s JOIN finance_documents d ON
        (s."journalId" = d."eventId")
        OR (s.source = 'SUPPLIER' AND s.id::uuid = d."supplierTransferId")
        OR (s.source = 'EXPENSE' AND s.id::uuid = d."currentExpenseId")
        OR (s.source = 'PLATING' AND s.id::uuid = d."platingExpenseId")
        OR (s.source = 'REFUND_PAYOUT' AND s.id::uuid = d."refundDisbursementId")
      UNION ALL
      SELECT s.id, s.source, p.id::text, 'payment', 'payment', p.id::text, p."receiptMimeType",
        'RECEIPT', p."receiptSizeBytes"
      FROM subjects s JOIN payment_attempts p ON p.id = s.id::uuid
      WHERE ${paymentReceipts} AND s.source = 'RECEIPT' AND p."receiptData" IS NOT NULL
    ),
    owners AS (
      SELECT s.*, EXISTS (SELECT 1 FROM files f WHERE f.subject = s.id AND f.source = s.source) AS present
      FROM subjects s
    )
  `;
}
