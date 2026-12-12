import { BadRequestException, ConflictException } from '@nestjs/common';
import { randomInt } from 'node:crypto';
import type {
  CreateProductDto,
  CreateProductFormVariantDto,
  CreateProductVariantDto,
} from './dto/create-product.dto';

export const SKU_SUGGESTION_PATTERN = /^HJ-[A-Z0-9]{12}$/u;
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';

export function generateCatalogSku(): string {
  return `HJ-${Array.from({ length: 12 }, () => alphabet[randomInt(alphabet.length)]).join('')}`;
}

export function assignCatalogSkus(
  variants: readonly Pick<CreateProductVariantDto, 'sku' | 'skuSuggestion'>[],
  attempt: number,
): string[] {
  const occupied = new Set<string>();
  const manual = variants.map(({ sku }) => {
    if (sku === undefined) return undefined;
    const value = sku.trim();
    if (!value || value.length > 100)
      throw new BadRequestException('SKU باید بین ۱ تا ۱۰۰ نویسه باشد.');
    const normalized = value.toLowerCase();
    if (occupied.has(normalized))
      throw new BadRequestException('SKU تنوع‌ها در این محصول تکراری است.');
    occupied.add(normalized);
    return value;
  });

  return variants.map(({ skuSuggestion }, index) => {
    if (manual[index] !== undefined) return manual[index]!;
    if (skuSuggestion !== undefined && !SKU_SUGGESTION_PATTERN.test(skuSuggestion)) {
      throw new BadRequestException('قالب SKU پیشنهادی معتبر نیست.');
    }
    const suggested = attempt === 0 && skuSuggestion ? skuSuggestion : generateCatalogSku();
    let candidate = suggested;
    for (let retry = 0; occupied.has(candidate.toLowerCase()) && retry < 4; retry += 1) {
      candidate = generateCatalogSku();
    }
    if (occupied.has(candidate.toLowerCase()))
      throw new ConflictException('پیشنهاد یکتای SKU آماده نشد. دوباره تلاش کنید.');
    occupied.add(candidate.toLowerCase());
    return candidate;
  });
}

export type PreparedVariant = Omit<
  CreateProductVariantDto,
  'sku' | 'skuSuggestion' | 'idempotencyKey'
> &
  Pick<CreateProductFormVariantDto, 'initialInventory'> & { sku: string };
export type PreparedProduct = Omit<CreateProductDto, 'variants' | 'idempotencyKey'> & {
  variants: PreparedVariant[];
};

export function prepareProductSkus(dto: CreateProductDto, attempt: number): PreparedProduct {
  const skus = assignCatalogSkus(dto.variants, attempt);
  const draftRows = new Map<string, string>();
  dto.variants.forEach(({ draftRowId }, index) => {
    if (draftRowId === undefined) return;
    if (draftRows.has(draftRowId)) throw new BadRequestException('شناسهٔ یک ردیف تنوع تکراری است.');
    draftRows.set(draftRowId, skus[index]);
  });
  const bind = ({
    componentSku,
    componentDraftRowId,
    quantity,
  }: NonNullable<CreateProductFormVariantDto['components']>[number]) => {
    if (Boolean(componentSku) === Boolean(componentDraftRowId)) {
      throw new BadRequestException('هر جزء ترکیبی باید با یک SKU یا شناسهٔ ردیف مشخص شود.');
    }
    const target = componentDraftRowId ? draftRows.get(componentDraftRowId) : componentSku?.trim();
    if (!target) throw new BadRequestException('ردیف جزء ترکیبی در این محصول پیدا نشد.');
    return { componentSku: target, quantity };
  };
  return {
    ...dto,
    variants: dto.variants.map((variant, index) => ({
      ...variant,
      sku: skus[index],
      ...(variant.components
        ? { components: variant.components.map(bind) }
        : { components: undefined }),
    })),
  };
}
