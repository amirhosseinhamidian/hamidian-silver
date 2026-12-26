import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import { detectReceiptImageMime } from '../../common/upload-image-mime';
import type { SupplierDocumentCategory } from '../../generated/prisma/enums';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { attachHumanAuditEvent } from '../audit/audit-event';

export const FINANCE_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const FINANCE_DOCUMENT_BATCH_LIMIT = 5;
const documentsPerEvent = 10;

export type FinanceDocumentUpload = {
  buffer: Buffer;
  size: number;
  mimetype: string;
};

const documentSelect = {
  id: true,
  mimeType: true,
  sizeBytes: true,
  createdAt: true,
} satisfies Prisma.FinanceDocumentSelect;

@Injectable()
export class FinanceDocumentsService {
  constructor(private readonly prisma: PrismaService) {}

  async list(eventId: string) {
    const event = await this.prisma.financeJournalEvent.findUnique({
      where: { id: eventId },
      select: {
        documents: { select: documentSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!event) throw new NotFoundException('Financial event was not found.');
    return event.documents;
  }

  async attach(eventId: string, actorId: string, files: FinanceDocumentUpload[]) {
    const documents = await this.prisma.$transaction((tx) =>
      this.attachToEvent(tx, eventId, actorId, files),
    );
    return attachHumanAuditEvent(
      { documents },
      {
        title: 'مستندات خصوصی مالی ثبت شدند.',
        operationType: 'CREATE',
        entityName: null,
        changes: [],
      },
    );
  }

  async attachToEvent(
    tx: Prisma.TransactionClient,
    eventId: string,
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    const rows = await tx.$queryRaw<{ id: string }[]>`
      SELECT id FROM "finance_journal_events" WHERE id = ${eventId}::uuid FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Financial event was not found.');
    return this.store(tx, { eventId }, actorId, files);
  }

  async listSupplierDocuments(supplierTransferId: string) {
    const transfer = await this.prisma.supplierTransfer.findUnique({
      where: { id: supplierTransferId },
      select: {
        documents: {
          select: { ...documentSelect, category: true },
          orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
        },
      },
    });
    if (!transfer) throw new NotFoundException('Supplier transfer was not found.');
    return transfer.documents;
  }

  async attachToSupplierTransfer(
    supplierTransferId: string,
    category: SupplierDocumentCategory,
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    const documents = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "supplier_transfers" WHERE id = ${supplierTransferId}::uuid FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException('Supplier transfer was not found.');
      return this.store(tx, { supplierTransferId, category }, actorId, files);
    });
    return attachHumanAuditEvent(
      { documents },
      {
        title: 'مستندات واریزی تأمین‌کننده ثبت شدند.',
        operationType: 'CREATE',
        entityName: null,
        changes: [],
      },
    );
  }

  downloadSupplierDocument(supplierTransferId: string, id: string) {
    return this.downloadOwned(id, { supplierTransferId });
  }

  async listPlatingDocuments(platingExpenseId: string) {
    const expense = await this.prisma.platingExpense.findUnique({
      where: { id: platingExpenseId },
      select: {
        documents: { select: documentSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!expense) throw new NotFoundException('Plating expense was not found.');
    return expense.documents;
  }

  async attachToPlatingExpense(
    platingExpenseId: string,
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    const documents = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "plating_expenses" WHERE id = ${platingExpenseId}::uuid FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException('Plating expense was not found.');
      return this.store(tx, { platingExpenseId }, actorId, files);
    });
    return attachHumanAuditEvent(
      { documents },
      {
        title: 'مستندات هزینهٔ آبکاری ثبت شدند.',
        operationType: 'CREATE',
        entityName: null,
        changes: [],
      },
    );
  }

  downloadPlatingDocument(platingExpenseId: string, id: string) {
    return this.downloadOwned(id, { platingExpenseId });
  }

  async listCurrentExpenseDocuments(currentExpenseId: string) {
    const expense = await this.prisma.currentExpense.findUnique({
      where: { id: currentExpenseId },
      select: {
        documents: { select: documentSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!expense) throw new NotFoundException('Current expense was not found.');
    return expense.documents;
  }

  async attachToCurrentExpense(
    currentExpenseId: string,
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    const documents = await this.prisma.$transaction(async (tx) => {
      const rows = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM "current_expenses" WHERE id = ${currentExpenseId}::uuid FOR UPDATE
      `;
      if (!rows.length) throw new NotFoundException('Current expense was not found.');
      return this.store(tx, { currentExpenseId }, actorId, files);
    });
    return attachHumanAuditEvent(
      { documents },
      {
        title: 'مستندات هزینه ثبت شدند.',
        operationType: 'CREATE',
        entityName: null,
        changes: [],
      },
    );
  }

  downloadCurrentExpenseDocument(currentExpenseId: string, id: string) {
    return this.downloadOwned(id, { currentExpenseId });
  }

  async attachRefundReceipt(
    tx: Prisma.TransactionClient,
    refundDisbursementId: string,
    actorId: string,
    file: FinanceDocumentUpload,
  ) {
    return this.store(tx, { refundDisbursementId }, actorId, [file]);
  }

  async listRefundDocuments(refundDisbursementId: string) {
    const row = await this.prisma.refundDisbursement.findUnique({
      where: { id: refundDisbursementId },
      select: {
        documents: { select: documentSelect, orderBy: [{ createdAt: 'asc' }, { id: 'asc' }] },
      },
    });
    if (!row) throw new NotFoundException('Refund disbursement was not found.');
    return row.documents;
  }

  downloadRefundDocument(refundDisbursementId: string, id: string) {
    return this.downloadOwned(id, { refundDisbursementId });
  }

  attachFundDocuments(
    tx: Prisma.TransactionClient,
    fundMovementId: string,
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    return this.store(tx, { fundMovementId }, actorId, files);
  }

  downloadFundDocument(fundMovementId: string, id: string) {
    return this.downloadOwned(id, { fundMovementId });
  }

  private async store(
    tx: Prisma.TransactionClient,
    owner:
      | { eventId: string }
      | { platingExpenseId: string }
      | { currentExpenseId: string }
      | { refundDisbursementId: string }
      | { fundMovementId: string }
      | { supplierTransferId: string; category: SupplierDocumentCategory },
    actorId: string,
    files: FinanceDocumentUpload[],
  ) {
    if (!files.length || files.length > FINANCE_DOCUMENT_BATCH_LIMIT) {
      throw new BadRequestException('Upload between one and five documents.');
    }
    const uniqueFiles = new Map(
      files.map((file) => {
        const valid = validateFinanceDocument(file);
        return [valid.contentHash, valid];
      }),
    );
    const data = [];
    // The parent row lock protects both the quota and lookups on a concurrent retry.
    const existing = await tx.financeDocument.findMany({
      where: owner,
      select: { ...documentSelect, contentHash: true },
    });
    const existingHashes = new Set(existing.map(({ contentHash }) => contentHash));
    for (const [hash, file] of uniqueFiles) {
      if (!existingHashes.has(hash)) data.push({ ...file, ...owner, actorId });
    }
    if (existing.length + data.length > documentsPerEvent) {
      throw new ConflictException(
        'This event already has the maximum number of financial documents.',
      );
    }
    const created = data.length
      ? await tx.financeDocument.createManyAndReturn({ data, select: documentSelect })
      : [];
    const previous = existing
      .filter(({ contentHash }) => uniqueFiles.has(contentHash))
      .map(({ contentHash: _contentHash, ...document }) => document);
    return [...previous, ...created];
  }

  download(eventId: string, id: string) {
    return this.downloadOwned(id, { eventId });
  }

  private async downloadOwned(id: string, owner: Prisma.FinanceDocumentWhereInput) {
    const file = await this.prisma.financeDocument.findFirst({
      where: { id, ...owner },
      select: { id: true, mimeType: true, sizeBytes: true, data: true },
    });
    if (!file) throw new NotFoundException('Financial document was not found.');
    return file;
  }
}

export function validateFinanceDocument(file: FinanceDocumentUpload) {
  if (
    !file.buffer?.length ||
    file.size !== file.buffer.length ||
    file.size > FINANCE_DOCUMENT_MAX_BYTES
  ) {
    throw new BadRequestException('Each document must be smaller than or equal to 5 MiB.');
  }

  const isPdf =
    /^%PDF-[12]\.\d(?:\r?\n|\r)/.test(file.buffer.subarray(0, 12).toString('ascii')) &&
    /%%EOF[\r\n\t ]*$/.test(file.buffer.subarray(-1024).toString('ascii'));
  const mimeType = isPdf ? 'application/pdf' : detectReceiptImageMime(file.buffer);
  if (!mimeType || file.mimetype.toLowerCase() !== mimeType) {
    throw new BadRequestException('Financial documents must be PDF, JPEG, PNG or WebP.');
  }
  return {
    data: new Uint8Array(file.buffer),
    sizeBytes: file.size,
    mimeType,
    contentHash: createHash('sha256').update(file.buffer).digest('hex'),
  };
}
