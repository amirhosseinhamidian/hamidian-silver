import Link from 'next/link';
import type { ReactNode } from 'react';

import { CatalogMedia } from '@/components/catalog/catalog-media';
import { CampaignQuotaProgress } from '@/components/catalog/campaign-quota-progress';
import { CatalogPrice } from '@/components/catalog/catalog-price';
import { ButtonLink } from '@/components/ui/button';
import { CatalogWishlistButton } from '@/components/wishlist/catalog-wishlist-button';
import { availableCatalogOffer } from '@/lib/catalog/pricing';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { PublicCatalogProductSummary } from '@/lib/catalog/public-catalog';

export type CatalogProductCardVariant = 'default' | 'festival' | 'gift';

type CatalogProductCardProps = Readonly<{
  product: PublicCatalogProductSummary;
  fallbackSrc?: string | null;
  badge?: string | null;
  imageSizes?: string;
  preloadImage?: boolean;
  onSelect?: () => void;
  recommendationId?: string;
  showBudgetMatch?: boolean;
  useMatchingPrice?: boolean;
  budgetVariantId?: string;
  giftReason?: string;
  variant?: CatalogProductCardVariant;
  preview?: boolean;
  action?: ReactNode;
}>;

export function CatalogProductCard({
  product,
  fallbackSrc = null,
  badge = null,
  imageSizes = '(min-width: 1024px) 25vw, 50vw',
  preloadImage = false,
  onSelect,
  recommendationId,
  showBudgetMatch = false,
  useMatchingPrice = false,
  budgetVariantId,
  giftReason,
  variant = 'default',
  preview = false,
  action,
}: CatalogProductCardProps) {
  const gift = variant === 'gift';
  const ProductHeading = gift ? 'h3' : 'h2';
  const productPath = `/products/${product.slug}`;
  const productHref =
    preview && variant === 'default'
      ? '#product-title'
      : budgetVariantId
        ? `${productPath}?${new URLSearchParams({ giftVariant: budgetVariantId })}`
        : productPath;
  const defaultSale =
    product.defaultSalePriceToman === undefined
      ? product.salePriceToman
      : product.defaultSalePriceToman;
  const defaultCompare =
    product.defaultCompareAtPriceToman === undefined
      ? product.compareAtPriceToman
      : product.defaultCompareAtPriceToman;
  const sale = useMatchingPrice ? product.salePriceToman : defaultSale;
  const compare = useMatchingPrice ? product.compareAtPriceToman : defaultCompare;
  const publicOffer = availableCatalogOffer(
    product.campaignOffer,
    product.campaignQuota,
    product.isAvailable,
  );
  const offer =
    useMatchingPrice && publicOffer?.price && publicOffer.price.regularToman !== sale
      ? null
      : publicOffer;
  const wishlistItem = {
    productId: product.id,
    slug: product.slug,
    name: product.name,
    brandName: product.brand?.name ?? null,
    media: product.primaryMedia,
    salePriceToman: defaultSale,
    compareAtPriceToman: defaultCompare,
  };

  return (
    <li
      className="sf-catalog-card group flex min-w-0 flex-col p-1 sm:p-2"
      data-festival-card={variant === 'festival' ? '' : undefined}
      data-gift-card={gift ? '' : undefined}
      data-recommendation={recommendationId}
    >
      <div className="relative">
        <Link
          href={productHref}
          prefetch={preview || gift ? false : undefined}
          onClick={onSelect}
          className="
            sf-catalog-card__media relative block aspect-square overflow-hidden
            rounded-[var(--sf-radius-md)] bg-[var(--sf-color-surface)]
          "
        >
          <CatalogMedia
            media={product.primaryMedia}
            fallbackSrc={fallbackSrc}
            alt={product.name}
            sizes={imageSizes}
            preload={preloadImage}
            fetchPriority={preloadImage ? 'high' : undefined}
          />
          {product.secondaryMedia?.url && (
            <span
              aria-hidden="true"
              className="sf-catalog-card__secondary pointer-events-none absolute inset-0 opacity-0 motion-safe:transition-opacity"
            >
              <CatalogMedia
                media={{ ...product.secondaryMedia, altText: '' }}
                alt=""
                sizes={imageSizes}
              />
            </span>
          )}
          {badge ? (
            <span
              className={
                gift
                  ? 'absolute start-2 top-2 rounded-full bg-[var(--sf-color-canvas)] px-2 py-1 text-[0.625rem] font-semibold text-[var(--sf-color-ink)] sm:start-3 sm:top-3 sm:text-xs'
                  : 'absolute left-2 top-2 bg-[var(--sf-color-ink)] px-1.5 py-0.5 text-[0.625rem] text-white sm:left-3 sm:top-3 sm:px-2.5 sm:py-1 sm:text-xs'
              }
            >
              {badge}
            </span>
          ) : null}
          {!product.isAvailable ? (
            <span
              className={`
                absolute left-3 rounded-full bg-[var(--sf-color-canvas)] px-3 py-1
                text-xs text-[var(--sf-color-ink)] shadow-sm
                ${badge ? 'top-12' : 'top-3'}
              `}
            >
              ناموجود
            </span>
          ) : null}
        </Link>

        <CatalogWishlistButton item={wishlistItem} preview={preview} />
      </div>

      <div className="sf-catalog-card__body flex flex-1 flex-col pt-3 text-center sm:pt-4">
        {product.brand ? (
          <p className="text-[0.7rem] text-[var(--sf-color-subtle)]">{product.brand.name}</p>
        ) : null}

        <Link
          href={productHref}
          prefetch={preview || gift ? false : undefined}
          className="mt-2 block"
          onClick={onSelect}
        >
          <ProductHeading className="text-xs font-medium leading-5 sm:text-base sm:leading-6">
            {product.name}
          </ProductHeading>
        </Link>

        {product.shortDescription && !gift ? (
          <p
            className="
              sf-catalog-card__description mx-auto mt-2 line-clamp-2 max-w-sm text-[0.6875rem] leading-5
              text-[var(--sf-color-muted)] sm:text-sm sm:leading-6
            "
          >
            {product.shortDescription}
          </p>
        ) : null}

        <div
          className={
            gift ? 'mt-2 flex flex-col items-start gap-1' : 'mt-3 flex flex-col items-center gap-1'
          }
        >
          {(product.isAvailable || sale !== null) && (
            <CatalogPrice
              sale={sale}
              compare={compare}
              offer={offer}
              preview={preview}
              priceClassName="text-xs font-medium sm:text-base"
            />
          )}
          {useMatchingPrice && offer?.price && (
            <p className="text-xs text-[var(--sf-color-muted)]">
              قیمت عادی برای فیلتر و مرتب‌سازی {formatTomanPrice(sale)}
            </p>
          )}
        </div>

        {(gift
          ? sale !== product.salePriceToman
          : showBudgetMatch || (budgetVariantId && sale !== product.salePriceToman)) &&
          product.salePriceToman !== null && (
            <p className="mt-2 text-xs leading-5 text-[var(--sf-color-muted)]">
              {showBudgetMatch
                ? gift
                  ? 'قیمت تنوع منطبق با بودجه'
                  : 'واریانت موجود در بودجه از'
                : 'قیمت تنوع پیشنهادی'}{' '}
              {formatTomanPrice(product.salePriceToman)}
            </p>
          )}

        {giftReason && (
          <p className="mt-2 text-xs leading-5 text-[var(--sf-color-muted)]">{giftReason}</p>
        )}

        {product.isAvailable && product.campaignQuota && (
          <CampaignQuotaProgress
            quota={product.campaignQuota}
            preview={preview}
            showName={product.campaignQuota.campaignId !== offer?.campaignId}
          />
        )}
        {!gift && (
          <div
            className={
              action ? 'mt-auto pt-3 sm:pt-4' : 'sf-catalog-card__action mt-auto pt-3 sm:pt-4'
            }
          >
            {action ?? (
              <ButtonLink
                href={productHref}
                prefetch={preview ? false : undefined}
                onClick={onSelect}
                variant="solid"
                size="sm"
                className="w-full sm:min-h-11 sm:px-5 sm:text-sm"
              >
                {product.isAvailable ? 'مشاهده و خرید' : 'مشاهده محصول'}
              </ButtonLink>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
