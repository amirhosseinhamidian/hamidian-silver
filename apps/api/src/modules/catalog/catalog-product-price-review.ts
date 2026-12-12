import { BadRequestException, ConflictException } from '@nestjs/common';
import { isNonNegativeTomanInt } from '../../common/toman';
import type { Prisma } from '../../generated/prisma/client';
import { recordProductPriceHistory } from '../pricing/product-price-history';
import type { CatalogProductPriceReviewDto } from './dto/update-product.dto';

type Price = { salePriceToman: number | null; compareAtPriceToman: number | null };

function equalPrice(first: Price, second: Price) {
  return (
    first.salePriceToman === second.salePriceToman &&
    first.compareAtPriceToman === second.compareAtPriceToman
  );
}

function effectivePrice(product: Price, variant: Price): Price {
  return {
    salePriceToman: variant.salePriceToman ?? product.salePriceToman,
    compareAtPriceToman: variant.compareAtPriceToman ?? product.compareAtPriceToman,
  };
}

export async function applyReviewedProductPrice(
  transaction: Prisma.TransactionClient,
  productId: string,
  current: Price,
  next: Price,
  review: CatalogProductPriceReviewDto,
  actorUserId: string,
) {
  for (const amount of [next.salePriceToman, next.compareAtPriceToman]) {
    if (amount !== null && !isNonNegativeTomanInt(amount)) {
      throw new BadRequestException('قیمت باید مبلغ صحیح و نامنفی به تومان باشد.');
    }
  }
  if (
    !equalPrice(current, {
      salePriceToman: review.expectedSalePriceToman,
      compareAtPriceToman: review.expectedCompareAtPriceToman,
    })
  ) {
    throw new ConflictException(
      'قیمت محصول تغییر کرده است. صفحه را تازه کنید و قیمت را بازبینی کنید.',
    );
  }
  const variants = await transaction.productVariant.findMany({
    where: { productId, deletedAt: null },
    select: {
      id: true,
      sku: true,
      updatedAt: true,
      salePriceToman: true,
      compareAtPriceToman: true,
    },
  });
  const single = review.singleVariant;
  const variant = variants.length === 1 ? variants[0] : undefined;
  if (
    single
      ? variant?.id !== single.id.toLowerCase() ||
        variant.updatedAt.getTime() !== Date.parse(single.expectedUpdatedAt)
      : Boolean(variant)
  ) {
    throw new ConflictException(
      'تنوع‌های محصول تغییر کرده‌اند. صفحه را تازه کنید و قیمت را بازبینی کنید.',
    );
  }
  if (review.synchronizeSale && (!single || next.salePriceToman === null)) {
    throw new BadRequestException('برای همگام‌سازی قیمت فروش، یک تنوع و قیمت پیش‌فرض لازم است.');
  }

  const clearSaleOverride = Boolean(
    single &&
    variant?.salePriceToman != null &&
    next.salePriceToman !== null &&
    (review.synchronizeSale || current.salePriceToman !== next.salePriceToman),
  );
  const clearCompareOverride = Boolean(
    single &&
    variant?.compareAtPriceToman != null &&
    current.compareAtPriceToman !== next.compareAtPriceToman,
  );

  for (const row of variants) {
    const before = effectivePrice(current, row);
    const after = effectivePrice(next, {
      salePriceToman: clearSaleOverride ? null : row.salePriceToman,
      compareAtPriceToman: clearCompareOverride ? null : row.compareAtPriceToman,
    });
    if (equalPrice(before, after)) continue;
    if (
      after.salePriceToman === null ||
      (after.compareAtPriceToman !== null && after.compareAtPriceToman <= after.salePriceToman)
    ) {
      throw new BadRequestException(
        `قیمت فروش و قیمت قبل از تخفیف تنوع «${row.sku}» را بررسی کنید.`,
      );
    }
  }

  if (variant && (clearSaleOverride || clearCompareOverride)) {
    const { count } = await transaction.productVariant.updateMany({
      where: { id: variant.id, productId, deletedAt: null, updatedAt: variant.updatedAt },
      data: {
        ...(clearSaleOverride ? { salePriceToman: null } : {}),
        ...(clearCompareOverride ? { compareAtPriceToman: null } : {}),
        updatedAt: new Date(Math.max(Date.now(), variant.updatedAt.getTime() + 1)),
      },
    });
    if (count !== 1)
      throw new ConflictException('تنوع تغییر کرده است. قیمت را دوباره بازبینی کنید.');
  }
  if (next.salePriceToman !== null && !equalPrice(current, next)) {
    await recordProductPriceHistory(
      transaction,
      productId,
      current,
      { ...next, salePriceToman: next.salePriceToman },
      actorUserId,
      'ثبت از فرم محصول',
    );
  }
}
