import { Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { paymentRecoveryCandidates } from '../payments/payment-initiation-recovery-policy';
import type {
  FinanceCashListQueryDto,
  FinanceCashRangeDto,
  FinanceFlowListDto,
  FinanceFlowReportRowDto,
  FinanceFlowRowDto,
} from './dto/finance-cash-flow.dto';
import { cashFlow } from './finance-cash-flow.query';
import { FinanceDocumentsService } from './finance-documents.service';
import { range } from './finance-movement';

const limit = 25;
type CashRow = Omit<FinanceFlowRowDto, 'recordedAt'> & { recordedAt: Date | null };
const documentSources = [
  'supplier',
  'supplier-return',
  'plating',
  'expense',
  'journal',
  'refund-payout',
] as const;
export type CashDocumentSource = (typeof documentSources)[number];

@Injectable()
export class FinanceCashFlowService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly documents: FinanceDocumentsService,
  ) {}

  async list(query: FinanceCashListQueryDto): Promise<FinanceFlowListDto> {
    const source = cashFlow(query, await this.recoveryInRange(query));
    const filters = [Prisma.sql`TRUE`];
    if (query.status) filters.push(Prisma.sql`status = ${query.status}`);
    if (query.direction === 'IN') filters.push(Prisma.sql`(direction = 'IN' OR incoming > 0)`);
    if (query.direction === 'OUT') filters.push(Prisma.sql`(direction = 'OUT' OR outgoing > 0)`);
    if (query.direction === 'INTERNAL') filters.push(Prisma.sql`direction = 'INTERNAL'`);
    if (query.method) filters.push(Prisma.sql`method = ${query.method}`);
    if (query.search?.trim()) {
      const value = query.search.trim().toLowerCase();
      filters.push(Prisma.sql`(
        position(${value} IN lower(id)) > 0 OR position(${value} IN lower(title)) > 0 OR
        position(${value} IN lower("orderNumber")) > 0 OR position(${value} IN lower(reference)) > 0
      )`);
    }
    const where = Prisma.join(filters, ' AND ');
    const [counts, rows] = await this.prisma.$transaction(
      [
        this.prisma.$queryRaw<
          { total: number }[]
        >`${source} SELECT COUNT(*)::integer AS total FROM cash WHERE ${where}`,
        this.prisma.$queryRaw<CashRow[]>`
        ${source}
        SELECT id, source, title, day, "recordedAt", method, status, direction,
          "fromAccount", "toAccount", "orderId", "orderNumber", "journalId", reference,
          amount::text AS "amountToman", incoming::text AS "incomingToman",
          outgoing::text AS "outgoingToman", fee::text AS "feeToman"
        FROM cash WHERE ${where} ORDER BY day DESC, "recordedAt" DESC NULLS LAST, source, id
        LIMIT ${limit} OFFSET ${(query.page - 1) * limit}
      `,
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return {
      total: counts[0].total,
      limit,
      rows: rows.map((row) => ({ ...row, recordedAt: row.recordedAt?.toISOString() ?? null })),
    };
  }

  async report(query: FinanceCashRangeDto) {
    const source = cashFlow(query, await this.recoveryInRange(query));
    return this.prisma.$queryRaw<FinanceFlowReportRowDto[]>`
      ${source}
      SELECT day, method, SUM(incoming)::text AS "incomingToman", SUM(outgoing)::text AS "outgoingToman",
        COUNT(*) FILTER (WHERE status = 'REVIEW')::integer AS "reviewCount"
      FROM cash WHERE status <> 'VOID'
      GROUP BY day, method ORDER BY day, method
    `;
  }

  async counts() {
    const now = new Date();
    const [reconciliations, receipts, recovery] = await this.prisma.$transaction(
      [
        this.prisma.paymentReconciliation.count({ where: { status: 'OPEN' } }),
        this.prisma.paymentAttempt.count({
          where: { status: 'AWAITING_REVIEW', reconciliation: { isNot: { status: 'OPEN' } } },
        }),
        this.prisma.paymentAttempt.count({ where: paymentRecoveryCandidates(now, true) }),
      ],
      { isolationLevel: 'RepeatableRead' },
    );
    return { reconciliations, receipts, recovery };
  }

  private async recoveryInRange(query: FinanceCashRangeDto) {
    const { from, to } = range(query);
    // The UTC prefilter covers the Tehran boundary. The cash query applies the exact civil range.
    const oneDay = 86_400_000;
    const rows = await this.prisma.paymentAttempt.findMany({
      where: {
        AND: [
          paymentRecoveryCandidates(new Date(), true),
          { createdAt: { gte: new Date(+from - oneDay), lt: new Date(+to + 2 * oneDay) } },
        ],
      },
      select: { id: true },
    });
    return rows.map(({ id }) => id);
  }

  async listDocuments(source: CashDocumentSource, id: string) {
    switch (source) {
      case 'plating':
        return this.documents.listPlatingDocuments(id);
      case 'expense':
        return this.documents.listCurrentExpenseDocuments(id);
      case 'journal':
        return this.documents.list(id);
      case 'refund-payout':
        return this.documents.listRefundDocuments(id);
      case 'supplier':
        return this.documents.listSupplierDocuments(id);
      case 'supplier-return':
        return this.documents.listSupplierDocuments(await this.supplierOriginal(id));
    }
  }

  async download(source: CashDocumentSource, id: string, documentId: string) {
    switch (source) {
      case 'plating':
        return this.documents.downloadPlatingDocument(id, documentId);
      case 'expense':
        return this.documents.downloadCurrentExpenseDocument(id, documentId);
      case 'journal':
        return this.documents.download(id, documentId);
      case 'refund-payout':
        return this.documents.downloadRefundDocument(id, documentId);
      case 'supplier':
        return this.documents.downloadSupplierDocument(id, documentId);
      case 'supplier-return':
        return this.documents.downloadSupplierDocument(await this.supplierOriginal(id), documentId);
    }
  }

  private async supplierOriginal(id: string) {
    const row = await this.prisma.supplierTransferReturn.findUnique({
      where: { id },
      select: { transferId: true },
    });
    if (!row) throw new NotFoundException('Supplier return was not found.');
    return row.transferId;
  }
}
