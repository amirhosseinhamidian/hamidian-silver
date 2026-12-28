'use client';

import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { FiAlertCircle, FiMinus, FiShoppingBag, FiTrash2 } from 'react-icons/fi';

import { CampaignPurchaseSummary } from '@/components/catalog/campaign-purchase-summary';
import { CampaignQuotaProgress } from '@/components/catalog/campaign-quota-progress';
import { CatalogPrice } from '@/components/catalog/catalog-price';
import { StockNotificationButton } from '@/components/catalog/stock-notification-button';
import { InlineProductSizeGuide } from '@/components/content/storefront-size-guide';
import { PlatingTypeIndicator } from '@/components/plating/plating-type-indicator';
import { Button, ButtonLink } from '@/components/ui/button';
import { QuantityControl } from '@/components/ui/quantity-control';
import { usePurchaseRewardEstimate } from '@/components/wallet/use-purchase-reward-estimate';
import { trackAddToCart } from '@/lib/analytics/commerce-events';
import type { ComplementPlacement } from '@/lib/analytics/funnel-contract';
import { trackFunnelEvent } from '@/lib/analytics/funnel-tracker';
import { availableCatalogOffer } from '@/lib/catalog/pricing';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { PublicCatalogProductDetail } from '@/lib/catalog/public-catalog';
import { cartItemKey, type CartPlatingType } from '@/lib/cart/cart-state';
import { useCart } from '@/lib/cart/cart-store';
import { platingPresentation } from '@/lib/plating/presentation';

const persianNumber = new Intl.NumberFormat('fa-IR');

type ProductVariant = PublicCatalogProductDetail['variants'][number];

function getVariantOptionLabel(variant: ProductVariant): string {
  return variant.size?.label?.trim() || variant.name?.trim() || 'بدون سایز';
}

function getCartVariantLabel(
  variant: ProductVariant,
  purchaseMode: PublicCatalogProductDetail['purchaseMode'],
): string {
  const sizeLabel = variant.size?.label?.trim();

  if (sizeLabel) {
    return `${variant.size?.group.cartLabel ?? 'سایز'}: ${sizeLabel}`;
  }

  const modelName = variant.name?.trim();

  if (purchaseMode === 'COMPOSITE') {
    return modelName ? `ترکیب: ${modelName}` : 'ترکیب انتخابی';
  }

  return modelName ? `مدل: ${modelName}` : 'بدون سایز';
}

type ProductPurchasePanelProps = Readonly<{
  product: PublicCatalogProductDetail;
  stockNotificationsEnabled?: boolean;
  initialVariantId?: string;
  preview?: boolean;
  complementPlacement?: ComplementPlacement;
  onAdded?: () => void;
}>;

export function ProductPurchasePanel(props: ProductPurchasePanelProps) {
  return props.preview ? <PurchaseOptions {...props} /> : <ConnectedPurchaseOptions {...props} />;
}

function ConnectedPurchaseOptions(props: ProductPurchasePanelProps) {
  return <PurchaseOptions {...props} cart={useCart()} />;
}

function PurchaseOptions({
  product: detail,
  stockNotificationsEnabled = process.env.NEXT_PUBLIC_STOCK_NOTIFICATIONS_ENABLED === 'true',
  initialVariantId,
  preview = false,
  complementPlacement,
  onAdded,
  cart,
}: ProductPurchasePanelProps & { cart?: ReturnType<typeof useCart> }) {
  const product = useMemo(
    () =>
      initialVariantId
        ? {
            ...detail,
            variants: detail.variants.map((variant) => {
              const availableQuantity = variant.checkoutAvailableQuantity ?? 0;
              return { ...variant, availableQuantity, isAvailable: availableQuantity > 0 };
            }),
          }
        : detail,
    [detail, initialVariantId],
  );
  const headingId = useId();
  const embedded = complementPlacement !== undefined;
  const matchingGiftVariant = product.variants.find(
    (variant) =>
      variant.id === initialVariantId && variant.isAvailable && (variant.salePriceToman ?? 0) > 0,
  );
  const initiallySelectedVariant =
    matchingGiftVariant?.id ??
    (!embedded && product.variants.length === 1 ? product.variants[0].id : '');
  const [variantId, setVariantId] = useState(initiallySelectedVariant);
  const [platingType, setPlatingType] = useState<CartPlatingType | null>(null);
  const [variantMessage, setVariantMessage] = useState<string | null>(null);
  const [barNotice, setBarNotice] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mainPriceVisible, setMainPriceVisible] = useState(false);
  const mainPriceRef = useRef<HTMLDivElement>(null);
  const buyBarRef = useRef<HTMLDivElement>(null);
  const variantSelectorRef = useRef<HTMLFieldSetElement>(null);

  useEffect(() => {
    if (!barNotice) return;
    const timeoutId = window.setTimeout(() => setBarNotice(null), 3000);
    return () => window.clearTimeout(timeoutId);
  }, [barNotice]);

  useEffect(() => {
    const price = mainPriceRef.current;
    if (embedded || preview || !price) return;

    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver(
            ([entry]) => setMainPriceVisible(entry.intersectionRatio >= 0.9),
            { threshold: [0, 0.9] },
          );
    observer?.observe(price);

    let anchor = Math.max(0, window.scrollY);
    function handleScroll() {
      const current = Math.max(0, window.scrollY);
      if (current !== 0 && Math.abs(current - anchor) < 28) return;
      if (current === 0 || current < anchor) {
        setCollapsed(false);
      } else if (!buyBarRef.current?.querySelector(':focus-visible')) {
        setCollapsed(true);
      }
      anchor = current;
    }
    window.addEventListener('scroll', handleScroll, { passive: true });

    return () => {
      observer?.disconnect();
      window.removeEventListener('scroll', handleScroll);
    };
  }, [embedded, preview]);

  const selectedVariant = useMemo(
    () => product.variants.find((variant) => variant.id === variantId) ?? null,
    [product.variants, variantId],
  );
  const selectedPlating = selectedVariant?.platingOptions.find(
    (option) => option.type === platingType && option.type !== product.defaultPlatingType,
  );
  const paidPlatingOptions =
    selectedVariant?.platingOptions.filter(
      (option) => option.type !== product.defaultPlatingType,
    ) ?? [];
  const selectedCartItem = selectedVariant
    ? (cart?.items.find((item) => item.key === cartItemKey(selectedVariant.id, platingType)) ??
      null)
    : null;
  const maxQuantity = selectedVariant
    ? Math.max(1, Math.min(99, selectedVariant.availableQuantity))
    : 1;
  const selectedSalePriceToman = selectedVariant?.salePriceToman ?? product.salePriceToman;
  const selectedCompareAtPriceToman =
    selectedVariant?.compareAtPriceToman ?? product.compareAtPriceToman;
  const campaignQuota =
    selectedVariant?.campaignQuota === undefined
      ? product.campaignQuota
      : selectedVariant.campaignQuota;
  const variantHasStock = Boolean(
    selectedVariant?.isAvailable && selectedVariant.availableQuantity > 0,
  );
  const campaignOffer = selectedVariant
    ? availableCatalogOffer(selectedVariant.campaignOffer, campaignQuota, variantHasStock)
    : null;
  const cheapest =
    !selectedVariant && !embedded && !preview
      ? product.variants.reduce<ProductVariant | undefined>((lowest, variant) => {
          if (
            (variant.checkoutAvailableQuantity ?? variant.availableQuantity) <= 0 ||
            variant.salePriceToman === null
          )
            return lowest;
          return lowest?.salePriceToman == null || variant.salePriceToman < lowest.salePriceToman
            ? variant
            : lowest;
        }, undefined)
      : undefined;
  const displayPrice = cheapest ? cheapest.salePriceToman : selectedSalePriceToman;
  const displayCompare = cheapest ? cheapest.compareAtPriceToman : selectedCompareAtPriceToman;
  const platingToman = selectedPlating?.unitPriceToman ?? 0;
  const canAdd =
    selectedVariant?.isAvailable === true &&
    selectedVariant.availableQuantity > 0 &&
    selectedSalePriceToman !== null;
  const purchaseReward = usePurchaseRewardEstimate(
    !preview && !embedded && canAdd ? selectedVariant.id : undefined,
    platingType,
  );
  const rewardStrip =
    purchaseReward > 0 ? (
      <p className="bg-[var(--sf-color-surface)] px-2 py-1 text-xs leading-5 text-[var(--sf-color-muted)]">
        برآورد پاداش خرید هر واحد{' '}
        <bdi className="font-semibold">{formatTomanPrice(purchaseReward)}</bdi>
      </p>
    ) : null;
  const needsVariantSelection =
    product.variants.length > 1 || (embedded && product.variants.length > 0);
  const isSizeSelection = product.sizeMode === 'SIZED';
  const sizeGroup = product.variants.find((variant) => variant.size?.group)?.size?.group ?? null;
  const selectorLabel =
    product.purchaseMode === 'COMPOSITE'
      ? 'انتخاب ترکیب محصول'
      : isSizeSelection
        ? (sizeGroup?.selectionLabel ?? 'انتخاب سایز')
        : 'انتخاب مدل';
  const sizeLabel = sizeGroup?.cartLabel ?? 'سایز';
  const hasPurchasableVariant = product.variants.some(
    (variant) => variant.isAvailable && variant.availableQuantity > 0,
  );
  const hasPricedVariant = product.variants.some(
    (variant) => (variant.salePriceToman ?? product.salePriceToman) !== null,
  );
  const notificationVariant =
    selectedVariant && (!selectedVariant.isAvailable || selectedVariant.availableQuantity <= 0)
      ? selectedVariant
      : null;
  const showStockNotification =
    !preview &&
    !embedded &&
    stockNotificationsEnabled &&
    (notificationVariant !== null || !hasPurchasableVariant);
  const desktopAddButtonDisabled = !canAdd;
  const mobileAddButtonDisabled =
    !hasPricedVariant || !hasPurchasableVariant || (selectedVariant !== null && !canAdd);

  function selectVariant(nextVariantId: string) {
    setVariantId(nextVariantId);
    setPlatingType(null);
    setVariantMessage(null);
    setBarNotice(null);
    setCollapsed(false);
  }

  function selectPlating(nextPlatingType: CartPlatingType | null) {
    setPlatingType(nextPlatingType);
    setBarNotice(null);
    setCollapsed(false);
  }

  function requestVariantSelection(): boolean {
    if (selectedVariant) {
      return true;
    }

    if (needsVariantSelection) {
      const message =
        product.purchaseMode === 'COMPOSITE'
          ? 'لطفاً ترکیب موردنظر را انتخاب کنید.'
          : isSizeSelection
            ? `لطفاً ${sizeLabel} را انتخاب کنید.`
            : 'لطفاً مدل را انتخاب کنید.';
      setVariantMessage(message);
      setCollapsed(false);
      variantSelectorRef.current?.scrollIntoView?.({ behavior: 'auto', block: 'center' });
      variantSelectorRef.current
        ?.querySelector<HTMLInputElement>('input:not(:disabled)')
        ?.focus({ preventScroll: true });
    }

    return false;
  }

  function handleAddToCart(increment = false) {
    if (
      !cart ||
      !requestVariantSelection() ||
      !selectedVariant ||
      !canAdd ||
      selectedSalePriceToman === null
    ) {
      return;
    }

    if (increment && (!selectedCartItem || selectedCartItem.quantity >= maxQuantity)) {
      setBarNotice('تعداد این قلم به سقف موجودی قابل خرید رسیده است.');
      return;
    }

    const quantity = cart.addItem({
      variantId: selectedVariant.id,
      productSlug: product.slug,
      productName: product.name,
      variantLabel: getCartVariantLabel(selectedVariant, product.purchaseMode),
      media: product.primaryMedia,
      unitSalePriceToman: selectedSalePriceToman,
      unitCompareAtPriceToman: selectedCompareAtPriceToman ?? null,
      platingType,
      unitPlatingPriceToman: selectedPlating?.unitPriceToman ?? 0,
      platingLeadTimeDays: selectedPlating?.leadTimeDays ?? 0,
      quantity: 1,
      maxQuantity,
    });
    if (quantity <= 0) {
      setBarNotice('امکان افزایش تعداد این قلم وجود ندارد.');
      return;
    }
    setBarNotice(null);
    setCollapsed(false);
    void trackFunnelEvent(
      {
        name: 'add_to_cart',
        items: [
          {
            productId: product.slug,
            variantId: selectedVariant.id,
            platingType: platingType ?? undefined,
            quantity,
            complementPlacement,
          },
        ],
      },
      {
        publish: () =>
          trackAddToCart({
            itemId: product.slug,
            itemName: product.name,
            itemListId: complementPlacement,
            brand: product.brand?.name,
            category: product.categories[0]?.name,
            variant: [
              getCartVariantLabel(selectedVariant, product.purchaseMode),
              platingType && platingPresentation(platingType).label,
            ]
              .filter(Boolean)
              .join(' / '),
            priceToman: selectedSalePriceToman + (selectedPlating?.unitPriceToman ?? 0),
            quantity,
          }),
      },
    );
    if (!increment) onAdded?.();
  }

  function decreaseSelectedItem() {
    if (!selectedCartItem) return;
    if (selectedCartItem.quantity > 1) {
      cart?.setQuantity(selectedCartItem.key, selectedCartItem.quantity - 1);
      return;
    }
    cart?.removeItem(selectedCartItem.key);
    setCollapsed(false);
    setBarNotice('این قلم از سبد خرید حذف شد.');
    window.requestAnimationFrame(() => buyBarRef.current?.querySelector('button')?.focus());
  }

  const isCollapsed = collapsed && !barNotice && !variantMessage;
  const cartCount = selectedCartItem ? persianNumber.format(selectedCartItem.quantity) : null;

  return (
    <section aria-labelledby={headingId} className={embedded ? 'mt-4' : 'mt-3'}>
      {!embedded && (
        <>
          <div ref={mainPriceRef} className="space-y-1" aria-live="polite">
            {cheapest && product.variants.length > 1 && (
              <p className="text-sm text-[var(--sf-color-muted)]">کمترین قیمت مدل‌های موجود</p>
            )}
            <CatalogPrice
              sale={displayPrice}
              compare={displayCompare}
              offer={campaignOffer}
              extra={platingToman}
              priceClassName="text-[1.625rem] font-semibold lg:text-3xl"
              showCampaignDetails={false}
              preview={preview}
              details
            />
          </div>
          {product.shortDescription && (
            <p className="mt-3 text-sm leading-7 text-[var(--sf-color-muted)] lg:text-base">
              {product.shortDescription}
            </p>
          )}
        </>
      )}
      <h2
        id={headingId}
        className={
          embedded
            ? 'text-sm font-medium'
            : 'mt-5 border-t border-[var(--sf-color-border)] pt-4 text-sm font-medium'
        }
      >
        انتخاب و خرید
      </h2>
      {!embedded && !preview && (
        <InlineProductSizeGuide
          groupCode={selectedVariant?.size?.group.code ?? sizeGroup?.code}
          productName={product.name}
          categorySlugs={product.categories.map(({ slug }) => slug)}
        />
      )}
      {initialVariantId && !matchingGiftVariant && (
        <p role="status" className="mt-3 text-sm text-[var(--sf-color-muted)]">
          تنوع پیشنهادی در حال حاضر قابل خرید نیست.
        </p>
      )}
      {embedded && product.campaignQuota && (
        <CampaignQuotaProgress
          quota={product.campaignQuota}
          showName={product.campaignQuota.campaignId !== product.campaignOffer?.campaignId}
        />
      )}

      {needsVariantSelection ? (
        <fieldset ref={variantSelectorRef} className="mt-5 scroll-mt-28">
          <legend className="sr-only">{selectorLabel}</legend>
          <div className="flex items-center justify-between gap-4">
            <span className="text-xs text-[var(--sf-color-muted)]">{selectorLabel}</span>
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            {product.variants.map((variant) => (
              <label key={variant.id} className="cursor-pointer">
                <input
                  type="radio"
                  name={`variant-${product.id}`}
                  value={variant.id}
                  checked={variantId === variant.id}
                  onChange={() => selectVariant(variant.id)}
                  className="peer sr-only"
                />
                <span
                  className="
                    inline-flex min-h-11 min-w-12 items-center justify-center
                    border border-[var(--sf-color-border)] px-4 py-2 text-sm
                    transition-colors peer-checked:border-[var(--sf-color-ink)]
                    peer-checked:bg-[var(--sf-color-ink)] peer-checked:text-white
                    peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2
                  "
                >
                  <span>{getVariantOptionLabel(variant)}</span>
                  {!variant.isAvailable ? (
                    <span className="mr-2 text-[0.65rem] opacity-60">ناموجود</span>
                  ) : null}
                </span>
              </label>
            ))}
          </div>
          {variantMessage ? (
            <p
              role="alert"
              className="mt-3 flex items-center gap-1.5 text-xs font-medium text-red-600"
            >
              <FiAlertCircle aria-hidden="true" className="shrink-0" size={15} />
              <span>{variantMessage}</span>
            </p>
          ) : null}
        </fieldset>
      ) : product.variants.length === 0 ? (
        <p className="mt-5 text-sm text-[var(--sf-color-muted)]">
          این محصول در حال حاضر گزینه قابل خریدی ندارد.
        </p>
      ) : null}

      {!embedded &&
        selectedVariant &&
        (variantHasStock ? (
          <CampaignPurchaseSummary offer={campaignOffer} quota={campaignQuota} preview={preview} />
        ) : (
          <p role="status" className="mt-4 text-sm text-[var(--sf-color-muted)]">
            این تنوع در حال حاضر ناموجود است.
          </p>
        ))}

      {selectedVariant?.isAvailable &&
      (product.defaultPlatingType || paidPlatingOptions.length > 0) ? (
        <fieldset className="mt-6">
          <legend className="text-xs text-[var(--sf-color-muted)]">نوع آبکاری</legend>
          <div className="mt-3 grid gap-2">
            <label className="cursor-pointer">
              <input
                type="radio"
                name={`plating-${product.id}`}
                checked={platingType === null}
                onChange={() => selectPlating(null)}
                className="peer sr-only"
              />
              <span
                className="
                  flex min-h-12 items-center justify-between gap-3
                  border border-[var(--sf-color-border)] px-3 py-2 text-sm
                  transition-colors peer-checked:border-[var(--sf-color-ink)]
                "
              >
                {product.defaultPlatingType ? (
                  <PlatingTypeIndicator type={product.defaultPlatingType} />
                ) : (
                  <span>بدون آبکاری</span>
                )}
                <span className="text-xs text-[var(--sf-color-muted)]">بدون هزینه</span>
              </span>
            </label>

            {paidPlatingOptions.map((option) => (
              <label key={option.type} className="cursor-pointer">
                <input
                  type="radio"
                  name={`plating-${product.id}`}
                  checked={platingType === option.type}
                  onChange={() => selectPlating(option.type)}
                  className="peer sr-only"
                />
                <span
                  className="
                    flex min-h-12 items-center justify-between gap-3
                    border border-[var(--sf-color-border)] px-3 py-2 text-sm
                    transition-colors peer-checked:border-[var(--sf-color-ink)]
                  "
                >
                  <PlatingTypeIndicator type={option.type} />
                  <span className="text-left text-xs leading-5 text-[var(--sf-color-muted)]">
                    + {formatTomanPrice(option.unitPriceToman)}
                    {option.leadTimeDays > 0 ? (
                      <>
                        <br />
                        {persianNumber.format(option.leadTimeDays)} روز زمان آماده‌سازی
                      </>
                    ) : null}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      ) : null}

      {selectedVariant ? (
        <div
          className={`mt-6 flex-wrap items-end justify-between gap-5 ${embedded ? 'flex' : 'hidden lg:flex'}`}
        >
          {selectedCartItem ? (
            <div>
              <p className="text-xs text-[var(--sf-color-muted)]">تعداد</p>
              <div className="mt-2">
                <QuantityControl
                  value={selectedCartItem.quantity}
                  max={selectedCartItem.maxQuantity}
                  onChange={(nextQuantity) => cart?.setQuantity(selectedCartItem.key, nextQuantity)}
                  onRemove={() => cart?.removeItem(selectedCartItem.key)}
                />
              </div>
            </div>
          ) : null}

          {embedded && (
            <div className="space-y-1 text-left" aria-live="polite">
              <p className="text-xs text-[var(--sf-color-muted)]">قیمت هر واحد با انتخاب فعلی</p>
              <CatalogPrice
                sale={selectedSalePriceToman}
                compare={selectedCompareAtPriceToman}
                offer={campaignOffer}
                extra={platingToman}
                priceClassName="text-lg"
                details
                showCampaignDetails={embedded}
                preview={preview}
              />
              {rewardStrip}
            </div>
          )}
          {!embedded && rewardStrip}
        </div>
      ) : needsVariantSelection ? (
        <p className="mt-6 hidden text-sm text-[var(--sf-color-muted)] lg:block">
          {product.purchaseMode === 'COMPOSITE'
            ? 'برای ادامه ترکیب موردنظر را انتخاب کنید.'
            : isSizeSelection
              ? `برای ادامه ${sizeLabel} را انتخاب کنید.`
              : 'برای ادامه مدل را انتخاب کنید.'}
        </p>
      ) : null}

      <div className={embedded || preview ? 'mt-6' : 'mt-6 hidden lg:block'}>
        {showStockNotification ? (
          <StockNotificationButton
            key={notificationVariant?.id ?? product.id}
            productId={product.id}
            variantId={notificationVariant?.id}
            className="w-full"
          />
        ) : selectedCartItem ? (
          <ButtonLink href="/cart" variant="solid" size="lg" className="w-full">
            مشاهده سبد خرید
          </ButtonLink>
        ) : (
          <Button
            type="button"
            size="lg"
            className="w-full"
            disabled={preview || desktopAddButtonDisabled}
            onClick={() => handleAddToCart()}
          >
            افزودن به سبد خرید
          </Button>
        )}
      </div>

      {!hasPricedVariant ? (
        <p className="mt-3 text-xs leading-6 text-[var(--sf-color-muted)]">
          این محصول تا زمان تعیین قیمت قابل افزودن به سبد خرید نیست.
        </p>
      ) : null}

      {!embedded && !preview && (
        <div
          ref={buyBarRef}
          data-product-buy-bar
          data-state={isCollapsed ? 'collapsed' : 'expanded'}
          className={
            isCollapsed
              ? 'fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] end-4 z-40 lg:hidden'
              : 'fixed inset-x-0 bottom-0 z-40 border-t border-[var(--sf-color-border)] bg-[var(--sf-color-canvas)] px-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-3 shadow-[0_-10px_30px_rgba(0,0,0,0.06)] lg:hidden'
          }
        >
          <div
            className="mx-auto w-full max-w-xl motion-safe:animate-[sf-buy-bar-in_160ms_ease-out]"
            key={String(isCollapsed)}
          >
            {!isCollapsed && (
              <div className="mb-2 space-y-1">
                {!mainPriceVisible && (
                  <>
                    {cheapest && product.variants.length > 1 && (
                      <p className="text-xs text-[var(--sf-color-muted)]">
                        کمترین قیمت مدل‌های موجود
                      </p>
                    )}
                    <CatalogPrice
                      sale={displayPrice}
                      compare={displayCompare}
                      offer={campaignOffer}
                      extra={platingToman}
                      priceClassName="text-lg font-semibold sm:text-xl"
                      showCampaignDetails={false}
                      details
                      inline
                    />
                  </>
                )}
                {rewardStrip}
                {cartCount && (
                  <p aria-live="polite" className="text-sm">
                    {cartCount} عدد در سبد خرید
                  </p>
                )}
                <p role="status" className={barNotice ? 'text-sm leading-6' : 'sr-only'}>
                  {barNotice}
                </p>
              </div>
            )}
            {selectedCartItem ? (
              isCollapsed ? (
                <ButtonLink href="/cart" size="lg" className="whitespace-nowrap bg-white shadow-md">
                  <FiShoppingBag size={18} aria-hidden="true" />
                  {cartCount} عدد در سبد خرید
                </ButtonLink>
              ) : (
                <div dir="ltr" className="grid min-w-0 grid-cols-[3rem_minmax(0,1fr)_3rem] gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-12"
                    aria-label={
                      selectedCartItem.quantity === 1 ? 'حذف این قلم از سبد خرید' : 'کاهش تعداد'
                    }
                    onClick={decreaseSelectedItem}
                  >
                    {selectedCartItem.quantity === 1 ? (
                      <FiTrash2 size={18} aria-hidden="true" />
                    ) : (
                      <FiMinus size={18} aria-hidden="true" />
                    )}
                  </Button>
                  <ButtonLink
                    dir="rtl"
                    href="/cart"
                    size="lg"
                    className="min-w-0 whitespace-nowrap px-2"
                  >
                    مشاهده سبد خرید
                  </ButtonLink>
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-12"
                    disabled={!canAdd}
                    aria-label="افزودن یک عدد"
                    onClick={() => handleAddToCart(true)}
                  >
                    +۱
                  </Button>
                </div>
              )
            ) : showStockNotification ? (
              <StockNotificationButton
                key={notificationVariant?.id ?? product.id}
                productId={product.id}
                variantId={notificationVariant?.id}
                className={isCollapsed ? 'shadow-md' : 'w-full'}
              />
            ) : (
              <Button
                type="button"
                size="lg"
                className={isCollapsed ? 'shadow-md' : 'w-full'}
                disabled={mobileAddButtonDisabled}
                onClick={() => handleAddToCart()}
              >
                افزودن به سبد خرید
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}
