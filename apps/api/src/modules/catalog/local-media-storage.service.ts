import { BadRequestException, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { link, mkdir, open, rm, stat, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  CAMPAIGN_GIF_LIMIT_BYTES,
  MEDIA_UPLOAD_LIMIT_BYTES,
  resolveMediaStorageRoot,
} from '../../config/media-storage';
import { isCampaignGif } from './campaign-gif';

export type CatalogUploadFile = Readonly<{
  buffer: Buffer;
  mimetype: string;
  originalname: string;
  size: number;
}>;

type StoredCatalogImage = Readonly<{
  storageKey: string;
  mimeType: string;
  sizeBytes: number;
}>;

type DetectedImageType = Readonly<{
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'image/avif' | 'image/gif';
  extension: 'jpg' | 'png' | 'webp' | 'avif' | 'gif';
}>;

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

function descriptiveImageStem(value: string | null | undefined): string {
  const normalized = value
    ?.normalize('NFKC')
    .trim()
    .toLocaleLowerCase('fa')
    .replace(/\.[^.]+$/, '')
    .replace(/[^\p{L}\p{N}]+/gu, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 80)
    .replace(/-+$/g, '');

  return normalized || 'image';
}

function detectImageType(buffer: Buffer): DetectedImageType | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mimeType: 'image/jpeg', extension: 'jpg' };
  }

  if (buffer.length >= PNG_SIGNATURE.length && buffer.subarray(0, 8).equals(PNG_SIGNATURE)) {
    return { mimeType: 'image/png', extension: 'png' };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  ) {
    return { mimeType: 'image/webp', extension: 'webp' };
  }

  if (
    buffer.length >= 12 &&
    buffer.toString('ascii', 4, 8) === 'ftyp' &&
    ['avif', 'avis'].includes(buffer.toString('ascii', 8, 12))
  ) {
    return { mimeType: 'image/avif', extension: 'avif' };
  }

  return null;
}

@Injectable()
export class LocalMediaStorageService {
  private readonly rootPath: string;

  constructor(config: ConfigService) {
    this.rootPath = resolveMediaStorageRoot(config);
  }

  async storeImage(
    file: CatalogUploadFile,
    preferredName?: string | null,
    allowCampaignGif = false,
  ): Promise<StoredCatalogImage> {
    const detectedType = this.validateImage(file, allowCampaignGif);
    const now = new Date();
    const year = String(now.getUTCFullYear());
    const month = String(now.getUTCMonth() + 1).padStart(2, '0');
    const stem = descriptiveImageStem(preferredName || file.originalname);
    const storageKey = `catalog/${year}/${month}/${stem}-${randomUUID()}.${detectedType.extension}`;
    const targetPath = resolve(this.rootPath, storageKey);

    await mkdir(dirname(targetPath), { recursive: true });
    await writeFile(targetPath, file.buffer, { flag: 'wx', mode: 0o640 });

    return { storageKey, mimeType: detectedType.mimeType, sizeBytes: file.buffer.byteLength };
  }

  async stageProductImage(id: string, file: CatalogUploadFile): Promise<StoredCatalogImage> {
    const detected = this.validateImage(file);
    const stem = descriptiveImageStem(file.originalname);
    const date = new Date().toISOString().slice(0, 7).replace('-', '/');
    const storageKey = `catalog/${date}/${stem}-${randomUUID()}.${detected.extension}`;
    const path = resolve(this.rootPath, this.productStageKey(id));
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, file.buffer, { mode: 0o640 });
    return { storageKey, mimeType: detected.mimeType, sizeBytes: file.buffer.byteLength };
  }

  async publishProductImage(id: string, storageKey: string) {
    const destination = resolve(this.rootPath, storageKey);
    const source = resolve(this.rootPath, this.productStageKey(id));
    await mkdir(dirname(destination), { recursive: true });
    try {
      await link(source, destination);
    } catch (error) {
      // A retry after a rolled-back database transaction can reuse the same file.
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      const [staged, published] = await Promise.all([stat(source), stat(destination)]);
      if (staged.dev !== published.dev || staged.ino !== published.ino) throw error;
    }
  }

  deleteProductStage(id: string) {
    return this.delete(this.productStageKey(id));
  }

  async openProductStage(id: string) {
    const handle = await open(resolve(this.rootPath, this.productStageKey(id)), 'r');
    return handle.createReadStream();
  }

  private productStageKey(id: string) {
    // The existing public static route denies dot directories.
    return `.product-staging/${id}`;
  }

  private validateImage(file: CatalogUploadFile, allowCampaignGif = false): DetectedImageType {
    const sizeBytes = file.buffer.byteLength;

    if (sizeBytes === 0) {
      throw new BadRequestException('Uploaded image is empty.');
    }

    if (sizeBytes > MEDIA_UPLOAD_LIMIT_BYTES) {
      throw new BadRequestException('Uploaded image exceeds the 10 MB limit.');
    }

    let detectedType = detectImageType(file.buffer);
    if (allowCampaignGif && file.mimetype.trim().toLowerCase() === 'image/gif') {
      if (sizeBytes > CAMPAIGN_GIF_LIMIT_BYTES || !isCampaignGif(file.buffer)) {
        throw new BadRequestException('Use a valid campaign GIF no larger than 4 MB.');
      }
      detectedType = { mimeType: 'image/gif', extension: 'gif' };
    }

    if (!detectedType) {
      throw new BadRequestException('Only JPEG, PNG, WebP, and AVIF images are supported.');
    }

    if (file.mimetype.trim().toLowerCase() !== detectedType.mimeType) {
      throw new BadRequestException('Uploaded image MIME type does not match its contents.');
    }

    return detectedType;
  }

  async delete(storageKey: string): Promise<void> {
    const targetPath = resolve(this.rootPath, storageKey);
    const relativePath = relative(this.rootPath, targetPath);

    if (!relativePath || relativePath.startsWith('..') || isAbsolute(relativePath)) {
      return;
    }

    await rm(targetPath, { force: true });
  }
}
