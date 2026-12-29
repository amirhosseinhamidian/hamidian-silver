import { Prisma } from '../../generated/prisma/client';
import type { FinanceCashRangeDto } from './dto/finance-cash-flow.dto';
import { range } from './finance-movement';

export function cashFlow(query: FinanceCashRangeDto, recoveryIds: readonly string[]) {
  const { from, to } = range(query);
  const a = Prisma.sql`${from}::date`;
  const b = Prisma.sql`${to}::date`;
  const start = Prisma.sql`(${a}::timestamp AT TIME ZONE 'Asia/Tehran')`;
  const stop = Prisma.sql`((${b} + 1)::timestamp AT TIME ZONE 'Asia/Tehran')`;
  const dateOf = (value: Prisma.Sql) => Prisma.sql`(${value} AT TIME ZONE 'Asia/Tehran')::date`;
  const lower = query.account?.toLowerCase();
  const account = lower && lower !== 'unassigned' ? Prisma.sql`${lower}::uuid` : null;
  const accountFilter = account
    ? Prisma.sql`m."fromId" = ${account} OR m."toId" = ${account}`
    : lower === 'unassigned'
      ? Prisma.sql`m."fromId" IS NULL AND m."toId" IS NULL`
      : Prisma.sql`TRUE`;
  const incoming = account
    ? Prisma.sql`CASE WHEN m."toId" = ${account} THEN m.credit ELSE 0 END`
    : Prisma.sql`m."externalIn"`;
  const outgoing = account
    ? Prisma.sql`CASE WHEN m."fromId" = ${account} THEN m.debit ELSE 0 END`
    : Prisma.sql`m."externalOut"`;

  return Prisma.sql`
    WITH movements (
      id, source, title, day, "recordedAt", method, status, direction, "fromId", "toId", "orderId",
      "journalId", reference, amount, debit, credit, "externalIn", "externalOut", fee
    ) AS (
      SELECT r."attemptId", 'RECEIPT', 'دریافت سفارش', ${dateOf(Prisma.sql`r."effectiveAt"`)}, p."verifiedAt",
        CASE WHEN p.provider = 'card_to_card' THEN 'CARD' ELSE 'GATEWAY' END, 'CONFIRMED', 'IN', NULL::uuid,
        r."accountId", o."orderId", j.id,
        CASE WHEN r.issuer = 'social-intake:image' THEN NULL ELSE r.reference END, r."amountToman"::bigint,
        0::bigint, r."amountToman"::bigint, r."amountToman"::bigint, 0::bigint, 0::bigint
      FROM payment_receipt_proofs r JOIN payment_attempts p ON p.id = r."attemptId"
      JOIN payments o ON o.id = p."paymentId"
      LEFT JOIN finance_journal_events j ON j."sourceNamespace" = 'payment.receipt'
        AND j."sourceId" = r."attemptId"::text AND j.occurrence = 1
      WHERE r."effectiveAt" >= ${start} AND r."effectiveAt" < ${stop}

      UNION ALL
      SELECT p.id, 'RECEIPT', 'دریافت سفارش (سابقه)', ${dateOf(Prisma.sql`p."verifiedAt"`)}, p."verifiedAt",
        CASE WHEN p.provider = 'card_to_card' THEN 'CARD' ELSE 'GATEWAY' END, 'CONFIRMED', 'IN',
        NULL, p."receiptAccountId", o."orderId", NULL, p."providerReference", p."amountToman",
        0, p."amountToman", p."amountToman", 0, 0
      FROM payment_attempts p JOIN payments o ON o.id = p."paymentId"
      WHERE p."verifiedAt" >= ${start} AND p."verifiedAt" < ${stop} AND p.status IN ('VERIFIED', 'RECONCILED')
        AND NOT EXISTS (SELECT 1 FROM payment_receipt_proofs r WHERE r."attemptId" = p.id)
        AND NOT EXISTS (SELECT 1 FROM payment_reconciliations r WHERE r."paymentAttemptId" = p.id AND r."duplicateReceipt")

      UNION ALL
      SELECT s.id, 'SETTLEMENT', 'تسویه درگاه', ${dateOf(Prisma.sql`s."settledAt"`)}, s."recordedAt",
        'GATEWAY', 'CONFIRMED', 'INTERNAL', g.id, s."bankAccountId", NULL, j.id, s."bankRef", s."netToman",
        s."grossToman" - s."priorFeeToman", s."netToman", 0, s."feeToman" - s."priorFeeToman", s."feeToman"
      FROM payment_gateway_settlements s
      LEFT JOIN finance_accounts g ON g."gatewayCode" = s.provider
      LEFT JOIN finance_journal_events j ON j."sourceNamespace" = 'payment.gateway-settlement'
        AND j."sourceId" = s.id::text AND j.kind = 'GATEWAY_SETTLEMENT' AND j.occurrence = 1
      WHERE s."settledAt" >= ${start} AND s."settledAt" < ${stop}

      UNION ALL
      SELECT e.id, 'FEE', 'کارمزد درگاه', ${dateOf(Prisma.sql`e."effectiveAt"`)}, e."recordedAt",
        'GATEWAY', 'CONFIRMED', 'OUT', a.id, NULL, e."orderId", e.id, NULL,
        e."totalToman", e."totalToman", 0, 0, e."totalToman", e."totalToman"
      FROM finance_journal_events e
      JOIN finance_journal_postings p ON p."eventId" = e.id AND p.side = 'CREDIT'
      LEFT JOIN finance_accounts a ON p."accountRef" = 'finance-account:' || a.id::text
      WHERE e."sourceNamespace" = 'payment.gateway-fee' AND e.kind = 'OPERATING_EXPENSE'
        AND e."reversalOfId" IS NULL
        AND NOT EXISTS (SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = e.id)
        AND e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop}

      UNION ALL
      SELECT t.id, 'SUPPLIER', 'واریزی ' || s.name, t."paidDay", t."createdAt", NULL,
        'CONFIRMED', 'OUT', t."accountId", NULL, NULL, t."journalId", NULL,
        t."amountToman", t."amountToman", 0, 0, t."amountToman", 0
      FROM supplier_transfers t JOIN suppliers s ON s.id = t."supplierId"
      WHERE t."paidDay" BETWEEN ${a} AND ${b}

      UNION ALL
      SELECT r.id, 'SUPPLIER_RETURN', 'برگشت وجه ' || s.name, r."returnedDay", r."createdAt", NULL,
        'CONFIRMED', 'IN', NULL, r."accountId", NULL, r."journalId", NULL, r."amountToman",
        0, r."amountToman", r."amountToman", 0, 0
      FROM supplier_transfer_returns r JOIN supplier_transfers t ON t.id = r."transferId"
      JOIN suppliers s ON s.id = t."supplierId"
      WHERE r."returnedDay" BETWEEN ${a} AND ${b}

      UNION ALL
      SELECT e.id, 'PLATING', 'هزینه آبکاری', e."paidDay", e."createdAt", NULL,
        CASE WHEN e."voidedAt" IS NULL THEN 'CONFIRMED' ELSE 'VOID' END, 'OUT',
        e."accountId", NULL, NULL, e."journalId", NULL, e."amountToman",
        e."amountToman", 0, 0, e."amountToman", 0
      FROM plating_expenses e WHERE e."paidDay" BETWEEN ${a} AND ${b}

      UNION ALL
      SELECT e.id, 'EXPENSE', e.description, e."paidDay", e."createdAt", NULL,
        'CONFIRMED', 'OUT', e."accountId", NULL, NULL, e."journalId", NULL,
        e."amountToman", e."amountToman", 0, 0, e."amountToman", 0
      FROM current_expenses e WHERE e."paidDay" BETWEEN ${a} AND ${b}

      UNION ALL
      SELECT r.id, 'REFUND', 'بازپرداخت به مشتری', ${dateOf(Prisma.sql`r."confirmedAt"`)}, r."confirmedAt",
        NULL, 'CONFIRMED', 'OUT', NULL, NULL, p."orderId", NULL, r."externalReference",
        r."amountToman", r."amountToman", 0, 0, r."amountToman", 0
      FROM payment_refunds r JOIN payments p ON p.id = r."paymentId"
      WHERE r.status = 'CONFIRMED' AND r."disbursedToman" = 0 AND r."confirmedAt" >= ${start} AND r."confirmedAt" < ${stop}

      UNION ALL
      SELECT d.id, 'REFUND_PAYOUT', 'بازپرداخت به مشتری', d."paidDay", d."createdAt",
        NULL, 'CONFIRMED', 'OUT', d."accountId", NULL, p."orderId", d."journalId", d.reference,
        d."amountToman", d."amountToman", 0, 0, d."amountToman", 0
      FROM refund_disbursements d JOIN payment_refunds r ON r.id = d."refundId"
      JOIN payments p ON p.id = r."paymentId"
      WHERE d."paidDay" BETWEEN ${a} AND ${b}

      UNION ALL
      SELECT r.id, 'RECONCILIATION_REFUND', 'استرداد بیرونی مغایرت', ${dateOf(Prisma.sql`r."resolvedAt"`)}, r."resolvedAt",
        NULL, 'CONFIRMED', 'OUT', NULL, NULL, p."orderId", NULL, r."externalReference",
        r."amountToman", r."amountToman", 0, 0, r."amountToman", 0
      FROM payment_reconciliations r JOIN payment_attempts a ON a.id = r."paymentAttemptId"
      JOIN payments p ON p.id = a."paymentId"
      WHERE r.resolution = 'REFUNDED_EXTERNALLY' AND r."duplicateReceipt" = false
        AND r."resolvedAt" >= ${start} AND r."resolvedAt" < ${stop}
        AND NOT EXISTS (
          SELECT 1 FROM payment_refunds f WHERE f."paymentId" = p.id AND f.status = 'CONFIRMED'
            AND f."externalReference" = r."externalReference"
        )

      UNION ALL
      SELECT p.id, CASE WHEN r.id IS NOT NULL THEN 'RECONCILIATION'
                        WHEN p.status = 'AWAITING_REVIEW' THEN 'AWAITING_RECEIPT' ELSE 'RECOVERY' END,
        'پرداخت نیازمند بررسی', ${dateOf(Prisma.sql`COALESCE(r."createdAt", p."receiptUploadedAt", p."createdAt")`)},
        COALESCE(r."createdAt", p."receiptUploadedAt", p."createdAt"),
        CASE WHEN p.provider = 'card_to_card' THEN 'CARD' ELSE 'GATEWAY' END,
        'REVIEW', 'IN', NULL, p."receiptAccountId", o."orderId", NULL, NULL, p."amountToman", 0, 0, 0, 0, 0
      FROM payment_attempts p JOIN payments o ON o.id = p."paymentId"
      LEFT JOIN payment_reconciliations r ON r."paymentAttemptId" = p.id AND r.status = 'OPEN'
      WHERE (r.id IS NOT NULL OR p.status = 'AWAITING_REVIEW'
        OR p.id = ANY(string_to_array(${recoveryIds.join(',')}, ',')::uuid[]))
        AND COALESCE(r."createdAt", p."receiptUploadedAt", p."createdAt") >= ${start}
        AND COALESCE(r."createdAt", p."receiptUploadedAt", p."createdAt") < ${stop}

      UNION ALL
      SELECT m.id, 'FUND',
        CASE m.kind WHEN 'REVERSAL' THEN 'اصلاح گردش صندوق '
          WHEN 'WITHDRAW' THEN 'برداشت از صندوق ' ELSE 'واریز به صندوق ' END || f.name,
        m.day, m."recordedAt", NULL, 'CONFIRMED',
        CASE WHEN m.asset = 'TOMAN' THEN 'INTERNAL'
          WHEN p.side = 'DEBIT' THEN 'IN' ELSE 'OUT' END,
        CASE WHEN p.side = 'CREDIT' THEN a.id END,
        CASE WHEN p.side = 'DEBIT' THEN a.id END,
        NULL, e.id, NULL, p."amountToman",
        CASE WHEN p.side = 'CREDIT' THEN p."amountToman" ELSE 0 END,
        CASE WHEN p.side = 'DEBIT' THEN p."amountToman" ELSE 0 END,
        CASE WHEN m.asset <> 'TOMAN' AND p.side = 'DEBIT' THEN p."amountToman" ELSE 0 END,
        CASE WHEN m.asset <> 'TOMAN' AND p.side = 'CREDIT' THEN p."amountToman" ELSE 0 END, 0
      FROM finance_journal_events e JOIN finance_fund_movements m ON m."journalId" = e.id
      JOIN finance_funds f ON f.id = m."fundId"
      LEFT JOIN finance_fund_movements original ON original.id = m."reversalOfId"
      JOIN finance_accounts a ON a.id = COALESCE(m."accountId", original."accountId")
      JOIN finance_journal_postings p ON p."eventId" = e.id
        AND p."accountRef" = 'finance-account:' || a.id::text
      WHERE e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop}

      UNION ALL
      SELECT e.id, 'MANUAL',
        CASE e.kind WHEN 'TRANSFER' THEN 'انتقال بین حساب‌ها'
          WHEN 'NON_OPERATING_RECEIPT' THEN 'ورود غیرعملیاتی' ELSE 'برداشت غیرعملیاتی' END,
        e."paidDay", e."createdAt", NULL, CASE WHEN e."voidedAt" IS NULL THEN 'CONFIRMED' ELSE 'VOID' END,
        CASE e.kind WHEN 'TRANSFER' THEN 'INTERNAL' WHEN 'NON_OPERATING_RECEIPT' THEN 'IN' ELSE 'OUT' END,
        e."fromAccountId", e."toAccountId", NULL, e."journalId", r.reference, e."amountToman",
        e."amountToman", e."amountToman", CASE WHEN e.kind = 'NON_OPERATING_RECEIPT' THEN e."amountToman" ELSE 0 END,
        CASE WHEN e.kind = 'OWNER_WITHDRAWAL' THEN e."amountToman" ELSE 0 END, 0
      FROM finance_manual_movements e LEFT JOIN finance_manual_references r ON r."movementId" = e.id
      WHERE e."paidDay" BETWEEN ${a} AND ${b}
    ), cash AS (
      SELECT m.id::text AS id, m.source, m.title, to_char(m.day, 'YYYY-MM-DD') AS day, m."recordedAt",
        COALESCE(m.method, CASE COALESCE(f.kind, t.kind) WHEN 'BANK' THEN 'BANK' WHEN 'CASH' THEN 'CASH'
          WHEN 'GATEWAY' THEN 'GATEWAY' ELSE 'UNKNOWN' END) AS method,
        m.status, m.direction, COALESCE(f.label, fb."bankName", f."gatewayCode") AS "fromAccount",
        COALESCE(t.label, tb."bankName", t."gatewayCode") AS "toAccount",
        m."orderId", o."orderNumber", m."journalId", m.reference, m.amount, m.fee,
        CASE WHEN m.status = 'CONFIRMED' THEN ${incoming} ELSE 0 END AS incoming,
        CASE WHEN m.status = 'CONFIRMED' THEN ${outgoing} ELSE 0 END AS outgoing
      FROM movements m LEFT JOIN finance_accounts f ON f.id = m."fromId" LEFT JOIN "card_to_card_accounts" fb ON fb.id = f."bankId"
      LEFT JOIN finance_accounts t ON t.id = m."toId" LEFT JOIN "card_to_card_accounts" tb ON tb.id = t."bankId"
      LEFT JOIN orders o ON o.id = m."orderId"
      WHERE (${accountFilter})
    )
  `;
}
