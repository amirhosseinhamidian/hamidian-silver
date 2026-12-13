import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { createHash } from 'node:crypto';
import { PRODUCT_MEDIA_LIMIT } from '../../config/media-storage';
import type { Prisma, ProductImageUpload } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { LocalMediaStorageService, type CatalogUploadFile } from './local-media-storage.service';

type UploadScope = Readonly<{
  actorId: string;
  sessionId: string;
  productId?: string;
}>;

const lifetimeMs = 24 * 60 * 60 * 1000;

@Injectable()
export class ProductImageUploadsService {
  private readonly logger = new Logger(ProductImageUploadsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LocalMediaStorageService,
  ) {}

  uploadLocal(id: string, scope: UploadScope, file: CatalogUploadFile | undefined) {
    if (!file) throw new BadRequestException('Image file is required.');
    const fingerprint = createHash('sha256')
      .update(`local:${file.mimetype}:${file.originalname}\0`)
      .update(file.buffer)
      .digest('hex');
    return this.stage(id, scope, fingerprint, null, async () => file);
  }

  uploadSupplier(
    id: string,
    scope: UploadScope,
    draftId: string,
    index: number,
    downloadImage: () => Promise<{ body: Buffer; contentType: string; filename: string }>,
    sourceImageUrl?: string,
  ) {
    const identity = `supplier:${draftId}:${index}`;
    const fingerprint = createHash('sha256')
      .update(sourceImageUrl === undefined ? identity : `${identity}\0${sourceImageUrl}`)
      .digest('hex');
    return this.stage(id, scope, fingerprint, draftId, async () => {
      const image = await downloadImage();
      return {
        buffer: image.body,
        mimetype: image.contentType,
        originalname: image.filename,
        size: image.body.byteLength,
      };
    });
  }

  private async stage(
    id: string,
    scope: UploadScope,
    fingerprint: string,
    supplierDraftId: string | null,
    getFile: () => Promise<CatalogUploadFile>,
  ) {
    const reserved = await this.prisma.$transaction(async (transaction) => {
      const lockKey = `product-image:${scope.actorId}:${scope.sessionId}`;
      await transaction.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))`;
      const current = await transaction.productImageUpload.findUnique({ where: { id } });
      if (current) {
        this.checkStage(current, scope, fingerprint);
        return current;
      }
      if (scope.productId) {
        const product = await transaction.product.findFirst({
          where: { id: scope.productId, deletedAt: null },
          select: { id: true },
        });
        if (!product) throw new NotFoundException('Product was not found.');
      }
      const count = await transaction.productImageUpload.count({
        where: {
          actorId: scope.actorId,
          sessionId: scope.sessionId,
          cancelledAt: null,
          attachedAt: null,
          expiresAt: { gt: new Date() },
        },
      });
      if (count >= PRODUCT_MEDIA_LIMIT) {
        throw new BadRequestException(`A product can have at most ${PRODUCT_MEDIA_LIMIT} images.`);
      }
      // The row exists before any file is written, so cleanup can recover interrupted uploads.
      const row = await transaction.productImageUpload.upsert({
        where: { id },
        create: {
          id,
          actorId: scope.actorId,
          sessionId: scope.sessionId,
          productId: scope.productId,
          supplierDraftId,
          fingerprint,
          expiresAt: this.expiry(),
        },
        update: {},
      });
      this.checkStage(row, scope, fingerprint);
      return row;
    });
    if (reserved.storageKey) return { id, expiresAt: reserved.expiresAt };

    const file = await getFile();
    return this.prisma.$transaction(async (transaction) => {
      const row = await this.lockStage(transaction, id);
      this.checkStage(row, scope, fingerprint);
      if (row.storageKey) return { id, expiresAt: row.expiresAt };
      const stored = await this.storage.stageProductImage(id, file);
      const expiresAt = this.expiry();
      await transaction.productImageUpload.update({
        where: { id },
        data: { ...stored, expiresAt, originalName: file.originalname.trim().slice(0, 255) },
      });
      return { id, expiresAt };
    });
  }

  async cancel(id: string, scope: Omit<UploadScope, 'productId'>) {
    await this.prisma.$transaction(async (transaction) => {
      await transaction.productImageUpload.upsert({
        where: { id },
        create: { id, ...scope, cancelledAt: new Date(), expiresAt: this.expiry() },
        update: {},
      });
      const row = await this.lockStage(transaction, id);
      this.checkOwner(row, scope);
      if (row.attachedAt || row.cancelledAt) return;
      await transaction.productImageUpload.update({
        where: { id },
        data: { cancelledAt: new Date() },
      });
    });
    return { cancelled: true };
  }

  async attach(
    transaction: Prisma.TransactionClient,
    ids: readonly string[],
    scope: UploadScope,
    supplierDraftId?: string,
  ) {
    for (const id of [...ids].sort()) {
      const row = await this.lockStage(transaction, id);
      this.checkStage(row, scope);
      if (row.supplierDraftId && row.supplierDraftId !== supplierDraftId) {
        throw new NotFoundException('Prepared image was not found for this form.');
      }
      if (!row.storageKey || !row.mimeType || !row.sizeBytes) {
        throw new ConflictException('Image upload has not completed.');
      }
      await transaction.media.create({
        data: {
          id,
          storageKey: row.storageKey,
          mimeType: row.mimeType,
          sizeBytes: row.sizeBytes,
          originalName: row.originalName,
        },
      });
      await this.storage.publishProductImage(id, row.storageKey);
      await transaction.productImageUpload.update({
        where: { id },
        data: { attachedAt: new Date() },
      });
    }
  }

  @Cron('*/15 * * * *', { name: 'catalog-expired-product-images', waitForCompletion: true })
  async pruneExpiredImages() {
    const candidates = await this.prisma.productImageUpload.findMany({
      where: { expiresAt: { lte: new Date() } },
      orderBy: { expiresAt: 'asc' },
      take: 50,
      select: { id: true },
    });
    for (const { id } of candidates) {
      try {
        await this.prisma.$transaction(async (transaction) => {
          const claimed = await transaction.$queryRaw<{ id: string }[]>`
            SELECT id FROM product_image_uploads
            WHERE id = ${id}::uuid AND "expiresAt" <= NOW()
            FOR UPDATE SKIP LOCKED
          `;
          if (!claimed.length) return;
          const row = await transaction.productImageUpload.findUniqueOrThrow({ where: { id } });
          // A public file with a Media row belongs to the existing media lifecycle.
          if (row.storageKey && !row.attachedAt) {
            const media = await transaction.media.findUnique({
              where: { storageKey: row.storageKey },
              select: { id: true },
            });
            if (!media) await this.storage.delete(row.storageKey);
          }
          await this.storage.deleteProductStage(id);
          await transaction.productImageUpload.delete({ where: { id } });
        });
      } catch {
        this.logger.warn('An expired product image could not be cleaned up and will be retried.');
      }
    }
  }

  private async lockStage(transaction: Prisma.TransactionClient, id: string) {
    await transaction.$queryRaw`SELECT id FROM product_image_uploads WHERE id = ${id}::uuid FOR UPDATE`;
    const row = await transaction.productImageUpload.findUnique({ where: { id } });
    if (!row) throw new NotFoundException('Prepared image was not found for this form.');
    return row;
  }

  private checkOwner(row: ProductImageUpload, scope: Omit<UploadScope, 'productId'>) {
    if (row.actorId !== scope.actorId || row.sessionId !== scope.sessionId) {
      throw new NotFoundException('Prepared image was not found for this form.');
    }
  }

  private checkStage(row: ProductImageUpload, scope: UploadScope, fingerprint?: string) {
    this.checkOwner(row, scope);
    if (row.productId !== (scope.productId ?? null)) {
      throw new NotFoundException('Prepared image was not found for this form.');
    }
    if (row.cancelledAt || row.attachedAt || row.expiresAt <= new Date()) {
      throw new ConflictException('Prepared image was cancelled, expired, or already attached.');
    }
    if (fingerprint !== undefined && row.fingerprint !== fingerprint) {
      throw new ConflictException('Image upload identifier was already used for another file.');
    }
  }

  private expiry() {
    return new Date(Date.now() + lifetimeMs);
  }
}
