import {
  BadRequestException,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { strToU8, zipSync, type Zippable } from 'fflate';
import { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type {
  FinanceDocumentPackageQueryDto,
  FinanceReportCashRowDto,
  FinanceReportDocumentRowDto,
  FinanceReportDocumentsQueryDto,
  FinanceReportExportQueryDto,
  FinanceReportLedgerDto,
  FinanceReportLedgerRowDto,
  FinanceReportPerformanceDto,
  FinanceReportsPageQueryDto,
  FinanceReportsRangeDto,
} from './dto/finance-reports-v2.dto';
import { excelFile, pdfFile, type ReportCells } from './finance-report-files';
import { todayAccountingDay } from './finance-movement';
import {
  channelFilter,
  reportCash,
  reportDates,
  reportDocuments,
} from './finance-reports-v2.query';
import { PeriodAccountingService } from './period-accounting.service';

const pageSize = 25;
const maxRows = 1000;
const maxDocumentBytes = 40 * 1024 * 1024;
const maxDocuments = 150;
const channelNames = {
  WEBSITE: 'سایت',
  INSTAGRAM: 'اینستاگرام',
  TELEGRAM: 'تلگرام',
  WHATSAPP: 'واتساپ',
  BALE: 'بله',
};
const qualityNames = { KNOWN: 'ثبت‌شده', ESTIMATED: 'تخمینی', INCOMPLETE: 'ناقص' };
const cashColumns = Prisma.sql`
  id, source, title, day, amount::text AS "amountToman", incoming::text AS "incomingToman",
  outgoing::text AS "outgoingToman", direction, "orderNumber", reference, "journalId"
`;
const ledgerColumns = Prisma.sql`e.id, e.kind::text, e."sourceNamespace", e."sourceId", e."effectiveAt",
  e."totalToman"::text, e."evidenceRef"`;
type LedgerDbRow = Omit<FinanceReportLedgerRowDto, 'effectiveAt'> & { effectiveAt: Date };

@Injectable()
export class FinanceReportsV2Service {
  private activeExports = 0;

  constructor(
    private readonly prisma: PrismaService,
    private readonly periods: PeriodAccountingService,
  ) {}

  performance(query: FinanceReportsRangeDto) {
    return this.read(query, (tx) => this.performanceIn(tx, query));
  }

  private async performanceIn(
    tx: Prisma.TransactionClient,
    query: FinanceReportsRangeDto,
  ): Promise<FinanceReportPerformanceDto> {
    const report = await this.periods.readReport(tx, query);
    const { start, stop } = reportDates(query);
    const counts = await tx.$queryRaw<{ channel: string; count: number }[]>`
      SELECT o.channel::text, COUNT(DISTINCT e."orderId")::integer AS count
      FROM finance_journal_events e JOIN orders o ON o.id = e."orderId"
      WHERE e.kind = 'SALE_RECOGNITION' AND e."reversalOfId" IS NULL
        AND e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop}
        AND NOT EXISTS (SELECT 1 FROM finance_journal_events v WHERE v."reversalOfId" = e.id AND v."effectiveAt" < ${stop})
        ${channelFilter(query)}
      GROUP BY o.channel
    `;
    const channels = report.channels
      .filter((row) => !query.channel || row.channel === query.channel)
      .map((row) => ({
        ...row,
        recognizedOrders: counts.find((count) => count.channel === row.channel)?.count ?? 0,
      }));
    const total = query.channel ? channels[0] : report.total;
    return {
      total,
      channels,
      allocations: report.allocations.filter(
        (row) => !query.channel || row.channel === query.channel,
      ),
      sourceLabels: report.sourceLabels,
      quality: total.beforeTax.quality,
    };
  }

  cash(query: FinanceReportsPageQueryDto) {
    return this.read(query, async (tx) => {
      const summary = await cashSummary(tx, query);
      const rows = await tx.$queryRaw<FinanceReportCashRowDto[]>`
        ${reportCash(query)} SELECT ${cashColumns} FROM report_cash
        ORDER BY day DESC, "recordedAt" DESC NULLS LAST, source, id
        LIMIT ${pageSize} OFFSET ${(query.page - 1) * pageSize}
      `;
      return { ...summary, rows, limit: pageSize };
    });
  }

  documents(query: FinanceReportDocumentsQueryDto, paymentReceipts: boolean) {
    return this.read(query, async (tx) => {
      const filter = query.documentStatus
        ? Prisma.sql`WHERE present = ${query.documentStatus === 'present'}`
        : Prisma.empty;
      const source = reportDocuments(query, paymentReceipts);
      const [counts] = await tx.$queryRaw<{ eligible: number; present: number }[]>`
        ${source} SELECT COUNT(*)::integer AS eligible, COUNT(*) FILTER (WHERE present)::integer AS present FROM owners
      `;
      const rows = await tx.$queryRaw<FinanceReportDocumentRowDto[]>`
        ${source}
        SELECT o.id, o.source, o.title, o.day, COALESCE((
          SELECT jsonb_agg(jsonb_build_object('id', f.id, 'owner', f.owner, 'ownerId', f."ownerId",
            'mimeType', f."mimeType", 'category', f.category) ORDER BY f.id)
          FROM files f WHERE f.subject = o.id AND f.source = o.source
        ), '[]'::jsonb) AS files
        FROM owners o ${filter} ORDER BY o.day DESC, o.source, o.id
        LIMIT ${pageSize} OFFSET ${(query.page - 1) * pageSize}
      `;
      const total =
        query.documentStatus === 'present'
          ? counts.present
          : query.documentStatus === 'missing'
            ? counts.eligible - counts.present
            : counts.eligible;
      return { ...counts, total, rows, limit: pageSize };
    });
  }

  ledger(query: FinanceReportsPageQueryDto) {
    const { start, stop } = reportDates(query);
    const source = Prisma.sql`
      FROM finance_journal_events e LEFT JOIN orders o ON o.id = e."orderId"
      WHERE e."effectiveAt" >= ${start} AND e."effectiveAt" < ${stop} ${channelFilter(query)}
    `;
    return this.read(query, async (tx) => {
      const [counts] = await tx.$queryRaw<
        { total: number }[]
      >`SELECT COUNT(*)::integer AS total ${source}`;
      const rows = await tx.$queryRaw<LedgerDbRow[]>`
        SELECT ${ledgerColumns} ${source}
        ORDER BY e."effectiveAt" DESC, e.id LIMIT ${pageSize} OFFSET ${(query.page - 1) * pageSize}
      `;
      return {
        total: counts.total,
        limit: pageSize,
        rows: rows.map((row) => ({ ...row, effectiveAt: row.effectiveAt.toISOString() })),
      };
    });
  }

  async ledgerDetail(id: string): Promise<FinanceReportLedgerDto> {
    const event = await this.prisma.financeJournalEvent.findUnique({
      where: { id },
      select: {
        id: true,
        kind: true,
        sourceNamespace: true,
        sourceId: true,
        effectiveAt: true,
        totalToman: true,
        evidenceRef: true,
        postings: {
          orderBy: { position: 'asc' },
          select: { accountRef: true, side: true, amountToman: true },
        },
      },
    });
    if (!event) throw new NotFoundException('The financial record was not found.');
    return {
      ...event,
      effectiveAt: event.effectiveAt.toISOString(),
      totalToman: String(event.totalToman),
      postings: event.postings.map((row) => ({ ...row, amountToman: String(row.amountToman) })),
    };
  }

  exportReport(query: FinanceReportExportQueryDto) {
    return this.exportJob(async () => {
      const exportData = await this.read(query, async (tx) => {
        if (query.report === 'profit') {
          const { total, quality } = await this.performanceIn(tx, query);
          return {
            info: reportInfo(query, 'سود و زیان', qualityNames[quality]),
            rows: profitRows(total),
            money: [1],
            widths: [0.45, 0.27, 0.28],
          };
        }
        const summary = await cashSummary(tx, query);
        if (summary.total > maxRows)
          throw new BadRequestException('Choose a smaller range for the transaction export.');
        const cash = await tx.$queryRaw<FinanceReportCashRowDto[]>`
          ${reportCash(query)} SELECT ${cashColumns} FROM report_cash
          ORDER BY day DESC, "recordedAt" DESC NULLS LAST, source, id LIMIT ${maxRows}
        `;
        const info: ReportCells = [
          ...reportInfo(query, 'ریز گردش‌های مالی', 'گردش تأییدشده'),
          ['کل ورود وجه', summary.incomingToman],
          ['کل خروج وجه', summary.outgoingToman],
          [
            'خالص جریان نقدی',
            String(BigInt(summary.incomingToman) - BigInt(summary.outgoingToman)),
          ],
        ];
        const rows: ReportCells = [
          [
            'روز تهران',
            'عنوان',
            'مبلغ گردش',
            'ورود وجه',
            'خروج وجه',
            'شناسهٔ رکورد',
            'مرجع پرداخت یا سفارش',
            'وضعیت سند دفتر',
          ],
          ...cash.map((row) => [
            row.day,
            row.title,
            row.amountToman,
            row.incomingToman,
            row.outgoingToman,
            row.id,
            row.reference || row.orderNumber,
            row.journalId ? 'دارای سند' : 'بدون سند دفتر',
          ]),
        ];
        return {
          info,
          rows,
          money: [2, 3, 4],
          widths: [0.1, 0.18, 0.1, 0.1, 0.1, 0.19, 0.13, 0.1],
        };
      });
      const { info, rows, money, widths } = exportData;
      return query.format === 'xlsx' ? excelFile(info, rows, money) : pdfFile(info, rows, widths);
    });
  }

  exportDocuments(query: FinanceDocumentPackageQueryDto, paymentReceipts: boolean) {
    return this.exportJob(async () => {
      const snapshot = await this.read(query, async (tx) => {
        const documentFilter = query.documentStatus
          ? Prisma.sql`WHERE present = ${query.documentStatus === 'present'}`
          : Prisma.empty;
        const source = Prisma.sql`${reportDocuments(query, paymentReceipts)},
          selected_owners AS (SELECT * FROM owners ${documentFilter}),
          selected_files AS (
            SELECT f.* FROM files f JOIN selected_owners o ON o.id = f.subject AND o.source = f.source
          )`;
        const [size] = await tx.$queryRaw<{ bytes: bigint; count: number; subjects: number }[]>`
          ${source}
          SELECT COALESCE(SUM("sizeBytes"), 0)::bigint AS bytes, COUNT(*)::integer AS count,
            (SELECT COUNT(*)::integer FROM selected_owners) AS subjects
          FROM (SELECT DISTINCT storage, id, "sizeBytes" FROM selected_files) f
        `;
        if (size.bytes > maxDocumentBytes || size.count > maxDocuments || size.subjects > maxRows) {
          throw new BadRequestException('Choose a smaller range for the document package.');
        }
        const owners = await tx.$queryRaw<
          { id: string; source: string; title: string; day: string; present: boolean }[]
        >`
          ${source} SELECT id, source, title, day, present FROM selected_owners ORDER BY day, source, id
        `;
        const files = await tx.$queryRaw<
          {
            subject: string;
            source: string;
            id: string;
            storage: string;
            mimeType: string;
            category: string | null;
          }[]
        >`
          ${source} SELECT subject, source, id, storage, "mimeType", category FROM selected_files ORDER BY subject, source, id
        `;
        const stored = await tx.financeDocument.findMany({
          where: {
            id: { in: files.filter((row) => row.storage === 'finance').map((row) => row.id) },
          },
          select: { id: true, data: true },
        });
        const receipts = await tx.paymentAttempt.findMany({
          where: {
            id: { in: files.filter((row) => row.storage === 'payment').map((row) => row.id) },
          },
          select: { id: true, receiptData: true },
        });
        return { owners, files, stored, receipts };
      });
      const { owners, files, stored, receipts } = snapshot;
      const bytes = new Map(
        [...stored, ...receipts.map(({ id, receiptData }) => ({ id, data: receiptData }))].map(
          (row) => [row.id, row.data],
        ),
      );
      const archive: Zippable = {};
      const index = files.map(({ id, storage, mimeType, ...row }) => {
        const ext =
          {
            'application/pdf': 'pdf',
            'image/jpeg': 'jpg',
            'image/png': 'png',
            'image/webp': 'webp',
          }[mimeType] ?? 'bin';
        const path = `documents/${storage}-${id}.${ext}`;
        const data = bytes.get(id);
        if (!data) throw new NotFoundException('A document is no longer available.');
        archive[path] = data;
        return { ...row, path };
      });
      archive['manifest.json'] = strToU8(
        JSON.stringify(
          {
            from: query.from,
            to: query.to,
            channel: query.channel ?? null,
            includesOrderReceipts: paymentReceipts,
            documentStatus: query.documentStatus ?? null,
            owners,
            files: index,
          },
          null,
          2,
        ),
      );
      return Buffer.from(zipSync(archive, { level: 0 }));
    });
  }

  private read<T>(
    query: FinanceReportsRangeDto,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ) {
    if (query.to > todayAccountingDay())
      throw new BadRequestException('The reporting range cannot end in the future.');
    return this.prisma.$transaction(work, { isolationLevel: 'RepeatableRead', timeout: 15_000 });
  }

  private async exportJob<T>(work: () => Promise<T>) {
    if (this.activeExports >= 2)
      throw new ServiceUnavailableException('Another financial export is running. Retry shortly.');
    this.activeExports++;
    try {
      return await work();
    } finally {
      this.activeExports--;
    }
  }
}

async function cashSummary(tx: Prisma.TransactionClient, query: FinanceReportsRangeDto) {
  const [summary] = await tx.$queryRaw<
    { total: number; incomingToman: string; outgoingToman: string }[]
  >`
    ${reportCash(query)} SELECT COUNT(*)::integer AS total, COALESCE(SUM(incoming), 0)::text AS "incomingToman",
      COALESCE(SUM(outgoing), 0)::text AS "outgoingToman" FROM report_cash
  `;
  return summary;
}

function reportInfo(query: FinanceReportsRangeDto, title: string, quality: string): ReportCells {
  return [
    ['گزارش مالی گالری حمیدیان', title],
    ['از روز تهران', query.from],
    ['تا روز تهران', query.to],
    ['کانال', query.channel ? channelNames[query.channel] : 'همه کانال‌ها'],
    ['کیفیت داده', quality],
    ['واحد مبلغ', 'تومان'],
    ['کاربرد', 'گزارش داخلی برای بررسی حسابدار'],
  ];
}

function profitRows(row: FinanceReportPerformanceDto['total']): ReportCells {
  return [
    ['عنوان', 'مبلغ دقیق تومان', 'کیفیت یا مبنا'],
    ['فروش خالص و درآمد حمل', row.netRevenueToman, 'دفتر فروش'],
    ['بهای مستند کالای فروش‌رفته', row.knownCostToman, 'بهای معلوم'],
    ['برآورد تأییدشدهٔ بها', row.estimatedCostToman, 'تخمینی'],
    ['سود ناخالص', row.grossProfit.amountToman, qualityNames[row.grossProfit.quality]],
    ['هزینهٔ عملیاتی', row.operatingExpenseToman, 'هزینهٔ ثبت‌شده'],
    ['سود پیش از مالیات', row.beforeTax.amountToman, qualityNames[row.beforeTax.quality]],
    ['مالیات واقعی', row.confirmedIncomeTaxToman, 'مالیات ثبت‌شده'],
    ['سود پس از مالیات', row.afterTax.amountToman, qualityNames[row.afterTax.quality]],
  ];
}
