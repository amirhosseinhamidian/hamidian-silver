import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PRODUCT_MEDIA_LIMIT } from '../../config/media-storage';
import type { Prisma } from '../../generated/prisma/client';
import { PrismaService } from '../../infrastructure/database/prisma.service';
import { UploadMediaDto } from './dto/upload-media.dto';
import { UpdateProductMediaDto } from './dto/update-product-media.dto';
import { type CatalogUploadFile, LocalMediaStorageService } from './local-media-storage.service';
import { PublicMediaUrlService } from './public-media-url.service';
import { productGalleryOrder } from './product-gallery-order';
import { catalogCreation } from './catalog-creation';
import type { AttachProductImageUploadsDto } from './dto/product-image-upload.dto';
import { ProductImageUploadsService } from './product-image-uploads.service';
import { catalogHierarchyTransaction } from './catalog-hierarchy-transaction';
import { activePublicationBaseline, preventPublicationRegression } from './catalog-publication';

function normalizeOptionalText(
  value: string | null | undefined,
  maxLength: number,
): string | null | undefined {
  if (value === undefined) return undefined;
  const normalized = value?.trim();

  return normalized ? normalized.slice(0, maxLength) : null;
}

@Injectable()
export class CatalogMediaService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly localMediaStorage: LocalMediaStorageService,
    private readonly publicMediaUrl: PublicMediaUrlService,
    @Optional() private readonly imageUploads?: ProductImageUploadsService,
  ) {}

  async attachProductImages(productId: string, actorId: string, dto: AttachProductImageUploadsDto) {
    const uploads = this.imageUploads;
    if (!uploads) throw new BadRequestException('Image upload is unavailable.');
    const images = dto.images.map(({ id, replaceMediaId, altText }) => ({
      id: id.toLowerCase(),
      replaceMediaId: replaceMediaId?.toLowerCase(),
      altText: normalizeOptionalText(altText, 255),
    }));
    const ids = images.map(({ id }) => id);
    const replacements = images.flatMap(({ replaceMediaId }) =>
      replaceMediaId ? [replaceMediaId] : [],
    );
    if (new Set(ids).size !== ids.length || new Set(replacements).size !== replacements.length) {
      throw new BadRequestException('Repeated image identifiers are not allowed.');
    }
    const expected = dto.expectedMediaIds.map((id) => id.toLowerCase());
    const sessionId = dto.sessionId.toLowerCase();
    const result = await catalogCreation(
      this.prisma,
      {
        actorId,
        scope: `product-images:${productId}`,
        key: dto.idempotencyKey,
        input: { sessionId, images, expected },
        skus: [],
      },
      async (transaction) => {
        await this.lockProductGallery(transaction, productId);
        const gallery = await this.readProductGallery(transaction, productId);
        const order = gallery.map(({ mediaId }) => mediaId);
        if (order.length !== expected.length || order.some((id, i) => id !== expected[i])) {
          throw new ConflictException('ترتیب تصاویر تغییر کرده است. گالری را تازه کنید.');
        }
        if (replacements.some((id) => !order.includes(id))) {
          throw new NotFoundException('Product image was not found.');
        }
        if (order.length + images.length - replacements.length > PRODUCT_MEDIA_LIMIT) {
          throw new BadRequestException(
            `A product can have at most ${PRODUCT_MEDIA_LIMIT} images.`,
          );
        }
        const product = await transaction.product.findUniqueOrThrow({
          where: { id: productId },
          select: { name: true },
        });
        await uploads.attach(transaction, ids, { actorId, sessionId, productId });
        for (const { id, replaceMediaId, altText } of images) {
          if (replaceMediaId) {
            const previous = gallery.find(({ mediaId }) => mediaId === replaceMediaId)!;
            await transaction.productMedia.update({
              where: { productId_mediaId: { productId, mediaId: replaceMediaId } },
              data: { mediaId: id, altText: previous.altText ?? previous.media.altText },
            });
            order[order.indexOf(replaceMediaId)] = id;
          } else {
            await transaction.productMedia.create({
              data: {
                productId,
                mediaId: id,
                altText: altText ?? product.name,
                sortOrder: order.length,
                isPrimary: order.length === 0,
              },
            });
            order.push(id);
          }
        }
        const updated = await this.readProductGallery(transaction, productId);
        await this.saveProductGalleryOrder(transaction, productId, updated, order);
        const orphanedKeys: string[] = [];
        for (const id of [...replacements].sort()) {
          const key = await this.markMediaDeletedWhenOrphaned(transaction, id);
          if (key) orphanedKeys.push(key);
        }
        return {
          media: (await this.readProductGallery(transaction, productId)).map((item) =>
            this.projectProductMedia(item),
          ),
          orphanedKeys,
        };
      },
    );
    for (const key of result.orphanedKeys) {
      await this.localMediaStorage.delete(key).catch(() => undefined);
    }
    return result.media;
  }

  async upload(file: CatalogUploadFile | undefined, dto: UploadMediaDto, allowCampaignGif = false) {
    if (!file) {
      throw new BadRequestException('Image file is required.');
    }

    const stored = allowCampaignGif
      ? await this.localMediaStorage.storeImage(file, dto.altText, true)
      : await this.localMediaStorage.storeImage(file, dto.altText);

    try {
      return await this.prisma.media.create({
        data: {
          storageKey: stored.storageKey,
          originalName: normalizeOptionalText(file.originalname, 255),
          mimeType: stored.mimeType,
          sizeBytes: stored.sizeBytes,
          altText: normalizeOptionalText(dto.altText, 255),
        },
      });
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async uploadForProduct(
    productId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');

    const [product, mediaCount] = await Promise.all([
      this.prisma.product.findFirst({
        where: { id: productId, deletedAt: null },
        select: { id: true, name: true },
      }),
      this.prisma.productMedia.count({ where: { productId } }),
    ]);
    if (!product) throw new NotFoundException('Product was not found.');
    if (mediaCount >= PRODUCT_MEDIA_LIMIT) {
      throw new BadRequestException(`A product can have at most ${PRODUCT_MEDIA_LIMIT} images.`);
    }
    const altText = normalizeOptionalText(dto.altText, 255) ?? product.name;

    const productStorageName = [product.name, dto.altText]
      .map((value) => value?.trim())
      .filter(Boolean)
      .join(' - ');
    const stored = await this.localMediaStorage.storeImage(file, productStorageName);

    try {
      const productMedia = await this.prisma.$transaction(async (transaction) => {
        await this.lockProductGallery(transaction, productId);
        if (
          (await transaction.productMedia.count({ where: { productId } })) >= PRODUCT_MEDIA_LIMIT
        ) {
          throw new BadRequestException(
            `A product can have at most ${PRODUCT_MEDIA_LIMIT} images.`,
          );
        }
        const gallery = await this.readProductGallery(transaction, productId);
        await this.saveProductGalleryOrder(
          transaction,
          productId,
          gallery,
          gallery.map(({ mediaId }) => mediaId),
        );
        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText,
          },
        });

        return transaction.productMedia.create({
          data: {
            productId,
            mediaId: media.id,
            altText,
            sortOrder: gallery.length,
            isPrimary: gallery.length === 0,
          },
          include: { media: true },
        });
      });

      return this.projectProductMedia(productMedia);
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async replaceProductMedia(
    productId: string,
    mediaId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const product = await this.prisma.product.findFirst({
      where: { id: productId, deletedAt: null, media: { some: { mediaId } } },
      select: { name: true },
    });
    if (!product) throw new NotFoundException('Product image was not found.');

    const altText = normalizeOptionalText(dto.altText, 255);
    const stored = await this.localMediaStorage.storeImage(
      file,
      [product.name, altText].filter(Boolean).join(' - '),
    );
    let replaced;
    try {
      replaced = await this.prisma.$transaction(async (transaction) => {
        await this.lockProductGallery(transaction, productId);
        const gallery = await this.readProductGallery(transaction, productId);
        await this.saveProductGalleryOrder(
          transaction,
          productId,
          gallery,
          gallery.map(({ mediaId }) => mediaId),
        );
        const where = { productId_mediaId: { productId, mediaId } };
        const current = await transaction.productMedia.findUnique({
          where,
          select: { altText: true, media: { select: { altText: true } } },
        });
        if (!current) throw new NotFoundException('Product image was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: altText ?? current.altText ?? current.media.altText,
          },
        });
        const item = await transaction.productMedia.update({
          where,
          data: { mediaId: media.id, altText },
          include: { media: true },
        });
        return {
          item,
          orphanedStorageKey: await this.markMediaDeletedWhenOrphaned(transaction, mediaId),
        };
      });
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
    if (replaced.orphanedStorageKey) {
      await this.localMediaStorage.delete(replaced.orphanedStorageKey).catch(() => undefined);
    }
    return this.projectProductMedia(replaced.item);
  }

  private async lockProductGallery(transaction: Prisma.TransactionClient, productId: string) {
    const rows = await transaction.$queryRaw<{ id: string }[]>`
      SELECT id FROM products WHERE id = ${productId}::uuid AND "deletedAt" IS NULL FOR UPDATE
    `;
    if (!rows.length) throw new NotFoundException('Product was not found.');
  }

  async uploadForCategory(
    categoryId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { id: true },
    });
    if (!category) throw new NotFoundException('Category was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.category.findFirst({
          where: { id: categoryId, deletedAt: null },
          select: { id: true, imageId: true },
        });
        if (!current) throw new NotFoundException('Category was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.category.update({
          where: { id: categoryId },
          data: { imageId: media.id },
        });

        const orphanedStorageKey = current.imageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.imageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        categoryId,
        image: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeCategoryImage(categoryId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const category = await transaction.category.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, imageId: true },
      });
      if (!category) throw new NotFoundException('Category was not found.');
      if (!category.imageId) return null;

      await transaction.category.update({
        where: { id: categoryId },
        data: { imageId: null },
      });
      return this.markMediaDeletedWhenOrphaned(transaction, category.imageId);
    });

    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForCategoryFeaturedImage(
    categoryId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { id: true },
    });
    if (!category) throw new NotFoundException('Category was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.category.findFirst({
          where: { id: categoryId, deletedAt: null },
          select: { id: true, featuredImageId: true },
        });
        if (!current) throw new NotFoundException('Category was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.category.update({
          where: { id: categoryId },
          data: { featuredImageId: media.id },
        });
        const orphanedStorageKey = current.featuredImageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.featuredImageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        categoryId,
        featuredImage: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeCategoryFeaturedImage(categoryId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const category = await transaction.category.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, featuredImageId: true },
      });
      if (!category) throw new NotFoundException('Category was not found.');
      if (!category.featuredImageId) return null;

      await transaction.category.update({
        where: { id: categoryId },
        data: { featuredImageId: null },
      });
      return this.markMediaDeletedWhenOrphaned(transaction, category.featuredImageId);
    });

    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForCategoryMobileHero(
    categoryId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const category = await this.prisma.category.findFirst({
      where: { id: categoryId, deletedAt: null },
      select: { id: true },
    });
    if (!category) throw new NotFoundException('Category was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.category.findFirst({
          where: { id: categoryId, deletedAt: null },
          select: { id: true, heroMobileImageId: true },
        });
        if (!current) throw new NotFoundException('Category was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.category.update({
          where: { id: categoryId },
          data: { heroMobileImageId: media.id },
        });
        const orphanedStorageKey = current.heroMobileImageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.heroMobileImageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        categoryId,
        heroMobileImage: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeCategoryMobileHero(categoryId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const category = await transaction.category.findFirst({
        where: { id: categoryId, deletedAt: null },
        select: { id: true, heroMobileImageId: true },
      });
      if (!category) throw new NotFoundException('Category was not found.');
      if (!category.heroMobileImageId) return null;

      await transaction.category.update({
        where: { id: categoryId },
        data: { heroMobileImageId: null },
      });
      return this.markMediaDeletedWhenOrphaned(transaction, category.heroMobileImageId);
    });

    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForBrand(brandId: string, file: CatalogUploadFile | undefined, dto: UploadMediaDto) {
    if (!file) throw new BadRequestException('Image file is required.');
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
      select: { id: true },
    });
    if (!brand) throw new NotFoundException('Brand was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.brand.findFirst({
          where: { id: brandId, deletedAt: null },
          select: { id: true, imageId: true },
        });
        if (!current) throw new NotFoundException('Brand was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.brand.update({
          where: { id: brandId },
          data: { imageId: media.id },
        });
        const orphanedStorageKey = current.imageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.imageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        brandId,
        image: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeBrandImage(brandId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const brand = await transaction.brand.findFirst({
        where: { id: brandId, deletedAt: null },
        select: { id: true, imageId: true },
      });
      if (!brand) throw new NotFoundException('Brand was not found.');
      if (!brand.imageId) return null;
      await transaction.brand.update({ where: { id: brandId }, data: { imageId: null } });
      return this.markMediaDeletedWhenOrphaned(transaction, brand.imageId);
    });
    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForBrandHero(
    brandId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
      select: { id: true },
    });
    if (!brand) throw new NotFoundException('Brand was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.brand.findFirst({
          where: { id: brandId, deletedAt: null },
          select: { id: true, heroImageId: true },
        });
        if (!current) throw new NotFoundException('Brand was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.brand.update({
          where: { id: brandId },
          data: { heroImageId: media.id },
        });
        const orphanedStorageKey = current.heroImageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.heroImageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        brandId,
        heroImage: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeBrandHero(brandId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const brand = await transaction.brand.findFirst({
        where: { id: brandId, deletedAt: null },
        select: { id: true, heroImageId: true },
      });
      if (!brand) throw new NotFoundException('Brand was not found.');
      if (!brand.heroImageId) return null;
      await transaction.brand.update({ where: { id: brandId }, data: { heroImageId: null } });
      return this.markMediaDeletedWhenOrphaned(transaction, brand.heroImageId);
    });
    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForBrandMobileHero(
    brandId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const brand = await this.prisma.brand.findFirst({
      where: { id: brandId, deletedAt: null },
      select: { id: true },
    });
    if (!brand) throw new NotFoundException('Brand was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.brand.findFirst({
          where: { id: brandId, deletedAt: null },
          select: { id: true, heroMobileImageId: true },
        });
        if (!current) throw new NotFoundException('Brand was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.brand.update({
          where: { id: brandId },
          data: { heroMobileImageId: media.id },
        });
        const orphanedStorageKey = current.heroMobileImageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.heroMobileImageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        brandId,
        heroMobileImage: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeBrandMobileHero(brandId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const brand = await transaction.brand.findFirst({
        where: { id: brandId, deletedAt: null },
        select: { id: true, heroMobileImageId: true },
      });
      if (!brand) throw new NotFoundException('Brand was not found.');
      if (!brand.heroMobileImageId) return null;

      await transaction.brand.update({
        where: { id: brandId },
        data: { heroMobileImageId: null },
      });
      return this.markMediaDeletedWhenOrphaned(transaction, brand.heroMobileImageId);
    });

    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  async uploadForCountry(
    countryId: string,
    file: CatalogUploadFile | undefined,
    dto: UploadMediaDto,
  ) {
    if (!file) throw new BadRequestException('Image file is required.');
    const country = await this.prisma.country.findFirst({
      where: { id: countryId, deletedAt: null },
      select: { id: true },
    });
    if (!country) throw new NotFoundException('Country was not found.');

    const stored = await this.localMediaStorage.storeImage(file, dto.altText);
    try {
      const result = await this.prisma.$transaction(async (transaction) => {
        const current = await transaction.country.findFirst({
          where: { id: countryId, deletedAt: null },
          select: { id: true, imageId: true },
        });
        if (!current) throw new NotFoundException('Country was not found.');

        const media = await transaction.media.create({
          data: {
            storageKey: stored.storageKey,
            originalName: normalizeOptionalText(file.originalname, 255),
            mimeType: stored.mimeType,
            sizeBytes: stored.sizeBytes,
            altText: normalizeOptionalText(dto.altText, 255),
          },
        });
        await transaction.country.update({
          where: { id: countryId },
          data: { imageId: media.id },
        });
        const orphanedStorageKey = current.imageId
          ? await this.markMediaDeletedWhenOrphaned(transaction, current.imageId)
          : null;
        return { media, orphanedStorageKey };
      });

      if (result.orphanedStorageKey) {
        await this.localMediaStorage.delete(result.orphanedStorageKey).catch(() => undefined);
      }
      return {
        countryId,
        image: {
          id: result.media.id,
          url: this.publicMediaUrl.resolve(result.media.storageKey),
          mimeType: result.media.mimeType,
          altText: result.media.altText,
        },
      };
    } catch (error) {
      await this.localMediaStorage.delete(stored.storageKey).catch(() => undefined);
      throw error;
    }
  }

  async removeCountryImage(countryId: string) {
    const orphanedStorageKey = await this.prisma.$transaction(async (transaction) => {
      const country = await transaction.country.findFirst({
        where: { id: countryId, deletedAt: null },
        select: { id: true, imageId: true },
      });
      if (!country) throw new NotFoundException('Country was not found.');
      if (!country.imageId) return null;
      await transaction.country.update({ where: { id: countryId }, data: { imageId: null } });
      return this.markMediaDeletedWhenOrphaned(transaction, country.imageId);
    });
    if (orphanedStorageKey) {
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    }
    return { removed: true };
  }

  private readProductGallery(transaction: Prisma.TransactionClient, productId: string) {
    return transaction.productMedia.findMany({
      where: { productId },
      orderBy: productGalleryOrder,
      include: { media: true },
    });
  }

  private async saveProductGalleryOrder(
    transaction: Prisma.TransactionClient,
    productId: string,
    current: readonly { mediaId: string; sortOrder: number; isPrimary: boolean }[],
    orderedIds: readonly string[],
  ) {
    const byId = new Map(current.map((item) => [item.mediaId, item]));
    for (const [sortOrder, mediaId] of orderedIds.entries()) {
      const existing = byId.get(mediaId);
      const isPrimary = sortOrder === 0;
      if (existing?.sortOrder === sortOrder && existing.isPrimary === isPrimary) continue;
      await transaction.productMedia.update({
        where: { productId_mediaId: { productId, mediaId } },
        data: { sortOrder, isPrimary },
      });
    }
  }

  async updateProductMedia(productId: string, mediaId: string, dto: UpdateProductMediaDto) {
    const id = mediaId.toLowerCase();
    const productMedia = await this.prisma.$transaction(async (transaction) => {
      await this.lockProductGallery(transaction, productId);
      const gallery = await this.readProductGallery(transaction, productId);
      const existing = gallery.find((item) => item.mediaId === id);
      if (!existing) throw new NotFoundException('Product image was not found.');
      if (
        dto.expectedAltText !== undefined &&
        dto.expectedAltText !== (existing.altText ?? existing.media.altText)
      ) {
        throw new ConflictException('متن جایگزین تصویر تغییر کرده است. گالری را تازه کنید.');
      }
      if (dto.isPrimary === false && gallery[0]?.mediaId === id) {
        throw new BadRequestException('برای تغییر تصویر اصلی، تصویر دیگری را انتخاب کنید.');
      }
      const order = gallery.map(({ mediaId }) => mediaId);
      const target = dto.isPrimary === true ? 0 : dto.sortOrder;
      if (target != null) {
        if (!Number.isInteger(target) || target < 0 || target >= order.length) {
          throw new BadRequestException('جایگاه تصویر خارج از محدودهٔ گالری است.');
        }
        order.splice(order.indexOf(id), 1);
        order.splice(target, 0, id);
      }
      await this.saveProductGalleryOrder(transaction, productId, gallery, order);
      return transaction.productMedia.update({
        where: { productId_mediaId: { productId, mediaId: id } },
        data: { altText: normalizeOptionalText(dto.altText, 255) },
        include: { media: true },
      });
    });
    return this.projectProductMedia(productMedia);
  }

  async reorderProductMedia(productId: string, mediaIds: string[], expectedMediaIds?: string[]) {
    return this.prisma.$transaction(async (transaction) => {
      await this.lockProductGallery(transaction, productId);
      const gallery = await this.readProductGallery(transaction, productId);
      const currentIds = gallery.map(({ mediaId }) => mediaId);
      const next = mediaIds.map((id) => id.toLowerCase());
      if (
        expectedMediaIds &&
        (expectedMediaIds.length !== currentIds.length ||
          expectedMediaIds.some((id, index) => id.toLowerCase() !== currentIds[index]))
      ) {
        throw new ConflictException('ترتیب یا تصاویر گالری تغییر کرده‌اند. گالری را تازه کنید.');
      }
      const supplied = new Set(next);
      if (
        !next.length ||
        next.length !== currentIds.length ||
        supplied.size !== next.length ||
        currentIds.some((id) => !supplied.has(id))
      ) {
        throw new BadRequestException(
          'ترتیب باید همهٔ تصاویر فعلی محصول را دقیقاً یک‌بار شامل شود.',
        );
      }
      await this.saveProductGalleryOrder(transaction, productId, gallery, next);
      return (await this.readProductGallery(transaction, productId)).map((item) =>
        this.projectProductMedia(item),
      );
    });
  }

  async removeProductMedia(productId: string, mediaId: string) {
    const id = mediaId.toLowerCase();
    const orphanedStorageKey = await catalogHierarchyTransaction(
      this.prisma,
      async (transaction) => {
        await this.lockProductGallery(transaction, productId);
        const gallery = await this.readProductGallery(transaction, productId);
        if (!gallery.some((item) => item.mediaId === id))
          throw new NotFoundException('Product image was not found.');
        const baseline = await activePublicationBaseline(transaction, productId);
        await transaction.productMedia.delete({
          where: { productId_mediaId: { productId, mediaId: id } },
        });
        await this.saveProductGalleryOrder(
          transaction,
          productId,
          gallery,
          gallery.filter((item) => item.mediaId !== id).map((item) => item.mediaId),
        );
        await preventPublicationRegression(transaction, productId, baseline);
        return this.markMediaDeletedWhenOrphaned(transaction, id);
      },
    );
    if (orphanedStorageKey)
      await this.localMediaStorage.delete(orphanedStorageKey).catch(() => undefined);
    return { removed: true };
  }

  private projectProductMedia<
    T extends {
      altText: string | null;
      isPrimary: boolean;
      mediaId: string;
      sortOrder: number;
      media: {
        altText: string | null;
        height: number | null;
        mimeType: string;
        originalName: string | null;
        sizeBytes: number;
        storageKey: string;
        width: number | null;
      };
    },
  >(item: T) {
    return {
      id: item.mediaId,
      url: this.publicMediaUrl.resolve(item.media.storageKey),
      altText: item.altText ?? item.media.altText,
      isPrimary: item.isPrimary,
      sortOrder: item.sortOrder,
      mimeType: item.media.mimeType,
      originalName: item.media.originalName,
      sizeBytes: item.media.sizeBytes,
      width: item.media.width,
      height: item.media.height,
    };
  }

  private async markMediaDeletedWhenOrphaned(
    transaction: Pick<PrismaService, 'media' | 'siteSettings' | '$queryRaw'>,
    mediaId: string,
  ): Promise<string | null> {
    await transaction.$queryRaw`SELECT id FROM "media" WHERE id = ${mediaId}::uuid FOR UPDATE`;
    const media = await transaction.media.findUnique({
      where: { id: mediaId },
      select: {
        storageKey: true,
        _count: true,
      },
    });
    if (!media || Object.values(media._count).some((count) => count > 0)) return null;
    const giftUsesMedia = await transaction.siteSettings.count({
      where: {
        id: 'site',
        OR: [
          ...['options', 'presets'].map((key) => ({
            giftFinderConfiguration: {
              path: [key],
              array_contains: [{ mediaId: mediaId.toLowerCase() }],
            },
          })),
          ...['desktopMediaId', 'mobileMediaId'].map((key) => ({
            homepageGiftFinder: { path: [key], equals: mediaId.toLowerCase() },
          })),
        ],
      },
    });
    if (giftUsesMedia) return null;

    await transaction.media.update({
      where: { id: mediaId },
      data: { deletedAt: new Date() },
    });
    return media.storageKey;
  }
}
