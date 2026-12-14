import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import type {
  ProductFormDraftImageDto,
  SaveProductFormDraftDto,
} from './dto/product-form-draft.dto';
import { LocalMediaStorageService } from './local-media-storage.service';
import { assertProductFormDraftSnapshot } from './product-form-draft-snapshot';
import { PublicMediaUrlService } from './public-media-url.service';

const day = 86_400_000;
const draftActive = (now: Date) => ({ deletedAt: null, productId: null, expiresAt: { gt: now } });
const summary = { id: true, title: true, version: true, updatedAt: true, expiresAt: true } as const;
const detail = {
  ...summary,
  schemaVersion: true,
  payload: true,
  images: true,
  supplierDraftId: true,
  duplicateFromId: true,
  productId: true,
} as const;

const unavailable = () => new NotFoundException('پیش‌نویس در دسترس نیست.');
const versionConflict = () => new ConflictException('نسخهٔ پیش‌نویس تغییر کرده است.');
const uploadedIds = (images: readonly ProductFormDraftImageDto[]) =>
  images.flatMap(({ uploadId }) => (uploadId ? [uploadId] : []));

@Injectable()
export class ProductFormDraftsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: LocalMediaStorageService,
    private readonly publicMediaUrl: PublicMediaUrlService,
  ) {}

  async list(ownerId: string, page = 1) {
    const limit = 20;
    const where = { ownerId, ...draftActive(new Date()) };
    const [items, total] = await this.prisma.$transaction([
      this.prisma.productFormDraft.findMany({
        where,
        select: summary,
        orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
        skip: (page - 1) * limit,
        take: limit,
      }),
      this.prisma.productFormDraft.count({ where }),
    ]);
    return { items, total, page, limit };
  }

  async get(ownerId: string, id: string) {
    const draft = await this.prisma.productFormDraft.findFirst({
      where: { ownerId, id, deletedAt: null, expiresAt: { gt: new Date() } },
      select: detail,
    });
    if (!draft) throw unavailable();
    const seoMediaId = (draft.payload as { seo?: { ogMediaId?: string } }).seo?.ogMediaId;
    if (!seoMediaId || !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/iu.test(seoMediaId)) {
      return draft;
    }
    const media = await this.prisma.media.findFirst({
      where: { id: seoMediaId, deletedAt: null, mimeType: { startsWith: 'image/' } },
      select: { id: true, mimeType: true, storageKey: true, altText: true },
    });
    return {
      ...draft,
      seoImage: media
        ? {
            id: media.id,
            mimeType: media.mimeType,
            altText: media.altText,
            url: this.publicMediaUrl.resolve(media.storageKey),
          }
        : null,
    };
  }

  async previewVersion(ownerId: string, id: string, expectedVersion: number) {
    const draft = await this.prisma.productFormDraft.findFirst({
      where: { ownerId, id, ...draftActive(new Date()) },
      select: summary,
    });
    if (!draft) throw unavailable();
    if (draft.version !== expectedVersion) throw versionConflict();
    return draft;
  }

  async save(ownerId: string, id: string, dto: SaveProductFormDraftDto) {
    assertProductFormDraftSnapshot(dto.payload);
    const supplierDraftId = dto.supplierDraftId?.toLowerCase() ?? null;
    const duplicateFromId = dto.duplicateFromId?.toLowerCase() ?? null;
    const images = dto.images.map((image) => ({
      id: image.id,
      kind: image.kind,
      name: image.name,
      ...(image.altText != null ? { altText: image.altText } : {}),
      ...(image.uploadId ? { uploadId: image.uploadId.toLowerCase() } : {}),
      ...(image.sourceIndex != null ? { sourceIndex: image.sourceIndex } : {}),
      ...(image.sourceImageUrl != null ? { sourceImageUrl: image.sourceImageUrl } : {}),
    }));
    const ids = uploadedIds(images);
    if (
      (supplierDraftId && duplicateFromId) ||
      (duplicateFromId && images.length > 0) ||
      new Set(ids).size !== ids.length ||
      new Set(images.map(({ id }) => id)).size !== images.length ||
      images.some(({ kind, sourceIndex, sourceImageUrl }) =>
        kind === 'supplier'
          ? !supplierDraftId || sourceIndex == null
          : sourceIndex != null || sourceImageUrl != null,
      )
    )
      throw new BadRequestException('منبع فرم یا اطلاعات تصاویر پیش‌نویس معتبر نیست.');

    const now = new Date();
    const expiresAt = new Date(now.getTime() + 30 * day);
    const changes = {
      title: dto.payload.main.name.trim().slice(0, 220) || 'پیش‌نویس بدون نام',
      payload: dto.payload,
      images,
      expiresAt,
      schemaVersion: dto.schemaVersion,
    };
    return this.prisma.$transaction(async (transaction) => {
      // Serialize first insert, update, and removal for this draft. Finalization claims the row conditionally.
      await transaction.$queryRaw`SELECT 1 FROM pg_advisory_xact_lock(hashtextextended(${`product-form-draft:${id}`}, 0))`;
      const current = await transaction.productFormDraft.findUnique({ where: { id } });
      if (
        current &&
        (current.ownerId !== ownerId || current.deletedAt || current.expiresAt <= now)
      ) {
        throw unavailable();
      }
      if (!current && dto.expectedVersion !== 0) throw unavailable();
      if (current && (current.version !== dto.expectedVersion || current.productId))
        throw versionConflict();
      if (
        current &&
        (current.supplierDraftId !== supplierDraftId || current.duplicateFromId !== duplicateFromId)
      ) {
        throw new BadRequestException('منبع پیش‌نویس قابل تغییر نیست.');
      }

      if (current) {
        const updated = await transaction.productFormDraft.updateMany({
          where: { id, ownerId, version: dto.expectedVersion, ...draftActive(now) },
          data: { ...changes, version: { increment: 1 } },
        });
        if (updated.count !== 1) throw versionConflict();
      } else {
        await transaction.productFormDraft.create({
          data: { id, ownerId, supplierDraftId, duplicateFromId, ...changes },
        });
      }
      for (const kind of ['local', 'supplier'] as const) {
        const groupIds = uploadedIds(images.filter((image) => image.kind === kind));
        if (!groupIds.length) continue;
        const extended = await transaction.productImageUpload.updateMany({
          where: {
            id: { in: groupIds },
            actorId: ownerId,
            sessionId: id,
            productId: null,
            supplierDraftId: kind === 'supplier' ? supplierDraftId : null,
            cancelledAt: null,
            attachedAt: null,
            storageKey: { not: null },
            expiresAt: { gt: now },
          },
          data: { expiresAt },
        });
        if (extended.count !== groupIds.length)
          throw new BadRequestException('تصویر آمادهٔ این پیش‌نویس در دسترس نیست.');
      }
      const previous = current
        ? uploadedIds(current.images as unknown as ProductFormDraftImageDto[])
        : [];
      await this.releaseImages(
        transaction,
        ownerId,
        id,
        previous.filter((uploadId) => !ids.includes(uploadId)),
        now,
      );
      return transaction.productFormDraft.findUniqueOrThrow({ where: { id }, select: detail });
    });
  }

  async remove(ownerId: string, id: string, version: number) {
    const now = new Date();
    await this.prisma.$transaction(async (transaction) => {
      const current = await transaction.productFormDraft.findFirst({
        where: { id, ownerId, ...draftActive(now) },
        select: { images: true },
      });
      if (!current) throw unavailable();
      const changed = await transaction.productFormDraft.updateMany({
        where: { id, ownerId, version, ...draftActive(now) },
        data: {
          deletedAt: now,
          title: '',
          payload: {},
          images: [],
          expiresAt: new Date(now.getTime() + day),
        },
      });
      if (changed.count !== 1) throw versionConflict();
      await this.releaseImages(
        transaction,
        ownerId,
        id,
        uploadedIds(current.images as unknown as ProductFormDraftImageDto[]),
        now,
      );
    });
  }

  async image(ownerId: string, id: string, uploadId: string) {
    const draft = await this.prisma.productFormDraft.findFirst({
      where: { ownerId, id, ...draftActive(new Date()) },
      select: { images: true },
    });
    if (
      !draft ||
      !uploadedIds(draft.images as unknown as ProductFormDraftImageDto[]).includes(uploadId)
    ) {
      throw unavailable();
    }
    const image = await this.prisma.productImageUpload.findFirst({
      where: {
        id: uploadId,
        actorId: ownerId,
        sessionId: id,
        cancelledAt: null,
        attachedAt: null,
        expiresAt: { gt: new Date() },
      },
      select: { mimeType: true },
    });
    if (!image?.mimeType) throw unavailable();
    try {
      return { stream: await this.storage.openProductStage(uploadId), mimeType: image.mimeType };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') throw unavailable();
      throw error;
    }
  }

  @Cron('*/30 * * * *', { name: 'catalog-expired-form-drafts', waitForCompletion: true })
  async pruneExpiredDrafts() {
    await this.prisma.$executeRaw`
      DELETE FROM product_form_drafts WHERE id IN (
        SELECT id FROM product_form_drafts WHERE "expiresAt" <= NOW()
        ORDER BY "expiresAt" LIMIT 100 FOR UPDATE SKIP LOCKED
      ) AND "expiresAt" <= NOW()
    `;
  }

  private async releaseImages(
    transaction: Prisma.TransactionClient,
    actorId: string,
    sessionId: string,
    ids: string[],
    now: Date,
  ) {
    if (!ids.length) return;
    await transaction.productImageUpload.updateMany({
      where: { id: { in: ids }, actorId, sessionId, attachedAt: null },
      data: { cancelledAt: now, expiresAt: new Date(now.getTime() + day) },
    });
  }
}

export async function claimProductFormDraft(
  transaction: Prisma.TransactionClient,
  id: string,
  ownerId: string,
  version: number,
  supplierDraftId: string | null,
  duplicateFromId: string | null,
  imageIds: string[],
) {
  const where = { id, ownerId, deletedAt: null, expiresAt: { gt: new Date() } };
  const draft = await transaction.productFormDraft.findFirst({
    where,
    select: { supplierDraftId: true, duplicateFromId: true, images: true },
  });
  if (!draft) throw unavailable();
  if (draft.supplierDraftId !== supplierDraftId || draft.duplicateFromId !== duplicateFromId) {
    throw new BadRequestException('منبع پیش‌نویس با درخواست ثبت یکسان نیست.');
  }
  const claimed = await transaction.productFormDraft.updateMany({
    where: { ...where, version, productId: null },
    data: { version: { increment: 1 } },
  });
  if (claimed.count !== 1) throw versionConflict();
  const images = draft.images as unknown as ProductFormDraftImageDto[];
  if (
    imageIds.length !== images.length ||
    images.some(({ uploadId }, index) => uploadId !== imageIds[index])
  ) {
    throw new BadRequestException('ترتیب یا وضعیت آماده‌سازی تصاویر پیش‌نویس تغییر کرده است.');
  }
}
