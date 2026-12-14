import {
  BadRequestException,
  ConflictException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { createHash } from 'node:crypto';
import type { Prisma } from '../../generated/prisma/client';
import type { PrismaService } from '../../infrastructure/database/prisma.service';
import { PRODUCT_DUPLICATE_SLUG_MESSAGE } from './product-identity';

const receiptDays = 30;
const retryLimit = 4;
const normalizedTextKeys = new Set(['sku', 'componentSku']);

function canonical(value: unknown, key?: string): unknown {
  if (typeof value === 'string') return normalizedTextKeys.has(key ?? '') ? value.trim() : value;
  if (Array.isArray(value)) return value.map((entry) => canonical(entry));
  if (!value || typeof value !== 'object') return value;
  const record = value as Record<string, unknown>;
  return Object.fromEntries(
    Object.keys(record)
      .sort()
      .filter((field) => record[field] !== undefined)
      .map((field) => [field, canonical(record[field], field)]),
  );
}

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== 'object') return undefined;
  const failure = error as { code?: unknown; name?: unknown; cause?: { kind?: unknown } };
  if (typeof failure.code === 'string') return failure.code;
  // Prisma's PostgreSQL adapter can surface a serialization failure directly on COMMIT.
  if (failure.name === 'DriverAdapterError' && failure.cause?.kind === 'TransactionWriteConflict') {
    return 'P2034';
  }
  return undefined;
}

export function isCatalogUniqueConflict(error: unknown, field: 'sku' | 'slug'): boolean {
  if (errorCode(error) !== 'P2002') return false;
  const meta = (
    error as {
      meta?: {
        target?: unknown;
        driverAdapterError?: { cause?: { constraint?: { fields?: unknown; index?: unknown } } };
      };
    }
  ).meta;
  const constraint = meta?.driverAdapterError?.cause?.constraint;
  const target = meta?.target ?? constraint?.fields ?? constraint?.index;
  return Array.isArray(target)
    ? target.includes(field)
    : typeof target === 'string' && (target === field || target.endsWith(`_${field}_key`));
}

export async function catalogCreation<T>(
  prisma: PrismaService,
  {
    actorId,
    scope,
    key,
    input,
    skus,
    onReplay,
  }: Readonly<{
    actorId?: string;
    scope: string;
    key?: string;
    input: unknown;
    skus: readonly (string | undefined)[];
    onReplay?: (result: T) => T;
  }>,
  work: (transaction: Prisma.TransactionClient, attempt: number) => Promise<T>,
): Promise<T> {
  if (key && !actorId) throw new BadRequestException('کاربر عملیات ساخت مشخص نیست.');
  const id = key && actorId ? { actorId, scope, key: key.toLowerCase() } : undefined;
  const where = id ? { actorId_scope_key: id } : undefined;
  const hash = id
    ? createHash('sha256')
        .update(JSON.stringify(canonical(input)))
        .digest('hex')
    : undefined;
  const manual = skus.flatMap((sku) => (sku === undefined ? [] : [sku.trim()]));
  const automatic = manual.length < skus.length;
  const replay = (receipt: { requestHash: string; response: Prisma.JsonValue | null }): T => {
    if (receipt.requestHash !== hash) {
      throw new ConflictException('این کلید ثبت قبلاً برای اطلاعات دیگری استفاده شده است.');
    }
    if (receipt.response === null)
      throw new ConflictException('نتیجهٔ ثبت هنوز آماده نیست. همان درخواست را دوباره بررسی کنید.');
    const response = receipt.response as unknown as T;
    return onReplay ? onReplay(response) : response;
  };

  for (let attempt = 0; attempt < retryLimit; attempt += 1) {
    try {
      return await prisma.$transaction(
        async (transaction) => {
          if (where && id && hash) {
            const now = new Date();
            const receipt = await transaction.catalogCreationReceipt.findUnique({ where });
            if (receipt && receipt.expiresAt > now) return replay(receipt);
            if (receipt) await transaction.catalogCreationReceipt.delete({ where });
            await transaction.catalogCreationReceipt.create({
              data: {
                ...id,
                requestHash: hash,
                expiresAt: new Date(now.getTime() + receiptDays * 86_400_000),
              },
            });
          }
          const response = await work(transaction, attempt);
          if (where) {
            await transaction.catalogCreationReceipt.update({
              where,
              data: { response: JSON.parse(JSON.stringify(response)) as Prisma.InputJsonValue },
            });
          }
          return response;
        },
        { isolationLevel: 'Serializable' },
      );
    } catch (error) {
      const code = errorCode(error);
      if (where && (code === 'P2002' || code === 'P2034')) {
        const receipt = await prisma.catalogCreationReceipt.findUnique({ where });
        if (receipt && receipt.expiresAt > new Date()) return replay(receipt);
      }
      if (isCatalogUniqueConflict(error, 'sku')) {
        const duplicate = manual.length
          ? await prisma.productVariant.findFirst({
              where: { sku: { in: manual } },
              select: { sku: true },
            })
          : null;
        if (duplicate) throw new ConflictException(`SKU «${duplicate.sku}» قبلاً ثبت شده است.`);
        if (automatic) continue;
        throw new ConflictException('SKU قبلاً ثبت شده است.');
      }
      if (isCatalogUniqueConflict(error, 'slug'))
        throw new ConflictException(PRODUCT_DUPLICATE_SLUG_MESSAGE);
      if (code === 'P2034' && (where || automatic)) continue;
      if (code === 'P2034')
        throw new ConflictException('داده‌های کاتالوگ هم‌زمان تغییر کردند. دوباره تلاش کنید.');
      throw error;
    }
  }
  throw new ServiceUnavailableException(
    'ثبت هم‌زمان تکمیل نشد. همان درخواست را دوباره بررسی کنید.',
  );
}
