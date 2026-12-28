'use client';

import Link from 'next/link';
import type { components } from '@hamidian/contracts';
import { useEffect, useState } from 'react';

import { CartPersonalLists } from '@/components/cart/cart-personal-lists';
import { CartRecoveryPanel } from '@/components/cart/cart-recovery-panel';
import { CartCalculatingNotice, CartReviewNotice } from '@/components/cart/cart-review-notice';
import { CartLinePricing } from '@/components/cart/cart-line-pricing';
import { CatalogMedia } from '@/components/catalog/catalog-media';
import { DiscountBadge } from '@/components/catalog/discount-badge';
import { ComplementRecommendations } from '@/components/catalog/complement-recommendations';
import { ProductRecommendations } from '@/components/catalog/product-recommendations';
import { PlatingTypeIndicator } from '@/components/plating/plating-type-indicator';
import { Button, ButtonLink } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { QuantityControl } from '@/components/ui/quantity-control';
import { CartWalletPreview } from '@/components/wallet/cart-wallet-preview';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import { getDiscountPercent } from '@/lib/catalog/pricing';
import { useCart } from '@/lib/cart/cart-store';
import { useCartReview } from '@/lib/cart/use-cart-review';
import { usePromotions } from '@/lib/promotions/promotion-context';

const persianNumber = new Intl.NumberFormat('fa-IR');

export default function CartPage() {
  const { items, itemCount, subtotalToman, setQuantity, removeItem, saveForLater } = useCart();
  const review = useCartReview(items);
  const [laterMessage, setLaterMessage] = useState('');
  const checkoutBlocked = review.checking || review.error || review.unavailable;

  const { available: promotionsAvailable, items: publicOffers } = usePromotions();
  const [estimate, setEstimate] = useState<{
    request: string;
    value: components['schemas']['PromotionEstimateDto'] | null;
  } | null>(null);
  const cartRequest = JSON.stringify({
    items: items.map(({ variantId, quantity, platingType }) => ({
      variantId,
      quantity,
      ...(platingType ? { platingType } : {}),
    })),
  });
  const pricingKey = JSON.stringify(
    items.map(({ unitSalePriceToman, unitPlatingPriceToman }) => [
      unitSalePriceToman,
      unitPlatingPriceToman,
    ]),
  );
  const request =
    items.length > 0 && promotionsAvailable && !checkoutBlocked
      ? JSON.stringify([
          cartRequest,
          pricingKey,
          publicOffers.map(({ name, endsAt }) => [name, endsAt]),
        ])
      : null;

  useEffect(() => {
    if (!request) return;
    const estimateKey = request;
    const controller = new AbortController();
    let loading = false;
    async function refresh() {
      if (loading || document.visibilityState === 'hidden') return;
      loading = true;
      try {
        const response = await fetch('/api/cart/promotion-estimate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: cartRequest,
          signal: controller.signal,
        });
        const value = response.ok
          ? ((await response.json()) as components['schemas']['PromotionEstimateDto'])
          : null;
        if (!controller.signal.aborted) setEstimate({ request: estimateKey, value });
      } catch {
        if (!controller.signal.aborted) setEstimate({ request: estimateKey, value: null });
      } finally {
        loading = false;
      }
    }
    void refresh();
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('pageshow', refresh);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, [request, cartRequest]);
  const pricingPending = review.checking || (request !== null && estimate?.request !== request);
  const currentEstimate = estimate?.request === request ? estimate.value : null;
  const lines = new Map(currentEstimate?.pricingLines?.map((line) => [line.lineId, line]));
  const cartTotal = currentEstimate?.payableToman ?? subtotalToman;
  const regularTotal = currentEstimate
    ? currentEstimate.merchandiseTotalToman + currentEstimate.platingTotalToman
    : subtotalToman;
  const discount = currentEstimate && currentEstimate.discountTotalToman > 0 && (
    <p className="mt-1 text-xs text-[var(--sf-color-muted)]">
      تخفیف برآوردی {currentEstimate.campaignName ?? 'کمپین'}{' '}
      {formatTomanPrice(currentEstimate.discountTotalToman)}
    </p>
  );
  function checkoutAction(className: string) {
    const actionClassName = `whitespace-nowrap ${className}`;
    return checkoutBlocked || pricingPending ? (
      <Button disabled variant="solid" className={actionClassName}>
        ثبت سفارش
      </Button>
    ) : (
      <ButtonLink href="/checkout" variant="solid" className={actionClassName}>
        ثبت سفارش
      </ButtonLink>
    );
  }

  return (
    <main
      id="main-content"
      className="sf-container pb-40 pt-5 sm:pt-8 lg:pb-[var(--sf-section-space)]"
    >
      {items.length === 0 ? (
        <EmptyState
          title="سبد خرید شما خالی است"
          description="محصولات موردنظر خود را انتخاب کنید و دوباره به این صفحه برگردید."
          action={
            <ButtonLink href="/products" variant="outline">
              مشاهده محصولات
            </ButtonLink>
          }
        />
      ) : (
        <header className="border-b border-[var(--sf-color-border)] pb-4">
          <h1 className="text-2xl font-semibold sm:text-4xl">سبد خرید</h1>
          <p className="mt-3 text-sm text-[var(--sf-color-muted)]">
            {persianNumber.format(itemCount)} کالا
          </p>
        </header>
      )}

      <CartReviewNotice review={review} />
      {request && estimate?.request === request && !currentEstimate && (
        <p role="status" className="pt-4 text-sm text-[var(--sf-color-muted)]">
          برآورد پیشنهادها در دسترس نیست. مبلغ نهایی در تسویه‌حساب بررسی می‌شود.
        </p>
      )}

      {items.length > 0 && (
        <div className="grid gap-6 py-3 lg:min-h-[calc(100dvh+6rem)] lg:grid-cols-[minmax(0,1fr)_22rem] lg:grid-rows-[auto_1fr] lg:gap-x-14 lg:gap-y-0">
          <ul className="divide-y divide-[var(--sf-color-border)] lg:col-start-1 lg:row-start-1">
            {items.map((item) => {
              const pricing = lines.get(`${item.variantId}/${item.platingType ?? ''}`);
              const lineTotal =
                (item.unitSalePriceToman + item.unitPlatingPriceToman) * item.quantity;
              const discountPercent = getDiscountPercent(
                item.unitCompareAtPriceToman,
                item.unitSalePriceToman,
              );

              return (
                <li
                  key={item.key}
                  className="
                grid grid-cols-[4.5rem_minmax(0,1fr)]
                gap-3
                py-4
                sm:grid-cols-[6rem_minmax(0,1fr)]
                "
                >
                  <Link
                    href={`/products/${item.productSlug}`}
                    className="aspect-square overflow-hidden rounded-sm bg-(--sf-color-surface)"
                    aria-label={`مشاهده ${item.productName}`}
                  >
                    <CatalogMedia
                      media={item.media}
                      fallbackSrc={
                        process.env.NODE_ENV === 'development'
                          ? `/dev-catalog/products/${item.productSlug}.webp`
                          : null
                      }
                      alt={item.productName}
                      sizes="(min-width: 640px) 96px, 72px"
                    />
                  </Link>

                  <div className="flex min-w-0 flex-col justify-between gap-3">
                    <div>
                      <Link
                        href={`/products/${item.productSlug}`}
                        className="text-sm font-medium sm:text-base"
                      >
                        {item.productName}
                      </Link>
                      {item.variantLabel &&
                      !/^[A-Z0-9]+(?:[-_][A-Z0-9]+)+$/u.test(item.variantLabel.trim()) ? (
                        <p className="mt-1 text-xs text-(--sf-color-muted)">
                          {item.variantLabel.includes(':')
                            ? item.variantLabel
                            : `گزینه: ${item.variantLabel}`}
                        </p>
                      ) : null}
                      {item.platingType ? (
                        <p className="mt-1 flex flex-wrap items-center gap-1 text-sm text-(--sf-color-muted)">
                          <PlatingTypeIndicator type={item.platingType} />
                          {item.platingLeadTimeDays > 0
                            ? `· ${persianNumber.format(item.platingLeadTimeDays)} روز آماده‌سازی`
                            : ''}
                        </p>
                      ) : null}
                      {!pricingPending && !pricing && discountPercent !== null ? (
                        <div className="mt-2 flex items-center gap-2 text-xs text-(--sf-color-muted)">
                          <span className="line-through">
                            {formatTomanPrice(item.unitCompareAtPriceToman)}
                          </span>
                          <DiscountBadge percent={discountPercent} />
                        </div>
                      ) : null}
                      {!pricingPending && !pricing && (
                        <p
                          className={
                            discountPercent !== null
                              ? 'mt-1 text-sm font-medium'
                              : 'mt-2 text-sm font-medium'
                          }
                        >
                          {formatTomanPrice(item.unitSalePriceToman + item.unitPlatingPriceToman)}
                        </p>
                      )}
                    </div>

                    {!pricingPending && pricing && (
                      <div className="w-full max-w-md">
                        <CartLinePricing line={pricing} estimate />
                      </div>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <QuantityControl
                        value={item.quantity}
                        max={item.maxQuantity}
                        onChange={(quantity) => setQuantity(item.key, quantity)}
                        onRemove={() => removeItem(item.key)}
                        label={`تعداد ${item.productName}`}
                      />

                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="min-h-8! bg-(--sf-color-surface-emphasis)! px-2! text-[0.6875rem]! text-(--sf-color-muted)! hover:text-(--sf-color-ink)!"
                        onClick={() =>
                          setLaterMessage(
                            saveForLater(item.key)
                              ? 'کالا به فهرست خرید بعدی رفت.'
                              : 'انتقال انجام نشد. ظرفیت فهرست خرید بعدی را بررسی کنید.',
                          )
                        }
                      >
                        بعداً می‌خرم
                      </Button>

                      {!pricingPending && !pricing && (
                        <div>
                          <p className="text-xs text-(--sf-color-muted)">جمع این مورد</p>
                          <p className="mt-1 text-sm">{formatTomanPrice(lineTotal)}</p>
                        </div>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>

          <div className="contents lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block lg:pt-8">
            <div className="contents lg:sticky lg:top-20 lg:flex lg:max-h-[calc(100dvh-6rem)] lg:flex-col lg:gap-6">
              <aside className="hidden shrink-0 border border-[var(--sf-color-border)] p-5 lg:block">
                <h2 className="text-lg font-medium">خلاصه سبد</h2>
                {pricingPending ? (
                  <div className="mt-5">
                    <CartCalculatingNotice />
                  </div>
                ) : (
                  <>
                    {discount && (
                      <div className="mt-4 flex flex-wrap items-baseline justify-between gap-x-3 text-sm">
                        <span className="text-[var(--sf-color-muted)]">جمع پیش از تخفیف</span>
                        <bdi>{formatTomanPrice(regularTotal)}</bdi>
                      </div>
                    )}
                    <div className="mt-5 flex items-center justify-between gap-4 text-sm">
                      <span className="text-[var(--sf-color-muted)]">مجموع سبد خرید</span>
                      <span className="text-xl font-semibold">{formatTomanPrice(cartTotal)}</span>
                    </div>
                    {discount}
                    {currentEstimate && (
                      <p className="mt-2 text-xs text-[var(--sf-color-muted)]">
                        مبلغ نهایی در تسویه‌حساب دوباره بررسی می‌شود.
                      </p>
                    )}
                  </>
                )}
                <div className="mt-6 grid gap-3">{checkoutAction('w-full')}</div>
              </aside>
              {!checkoutBlocked && !pricingPending && (
                <CartWalletPreview request={cartRequest} pricingKey={pricingKey} />
              )}
            </div>
          </div>
          <div
            className="
            fixed inset-x-0 bottom-0 z-40
            border-t border-[var(--sf-color-border)]
            bg-white
            px-4 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]
            shadow-[0_-8px_24px_rgba(0,0,0,0.08)]
            lg:hidden
          "
          >
            <div className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3">
              {pricingPending ? (
                <CartCalculatingNotice />
              ) : (
                <div className="min-w-0">
                  <p className="text-xs text-[var(--sf-color-muted)]">مجموع سبد خرید</p>
                  <p className="text-lg font-bold sm:text-xl">{formatTomanPrice(cartTotal)}</p>
                </div>
              )}
              {checkoutAction('px-4')}
              {!pricingPending && discount && <div className="col-span-2">{discount}</div>}
            </div>
          </div>
          <div className="contents lg:col-start-1 lg:row-start-2 lg:block lg:min-w-0">
            <ComplementRecommendations
              placement="cart_complements"
              sources={items.map(({ productSlug }) => productSlug)}
            />
            <ProductRecommendations
              list="cart_recommendations"
              sources={items.map(({ productSlug }) => productSlug)}
            />
          </div>
        </div>
      )}
      <p role="status" className={laterMessage ? 'mt-3 text-sm' : 'sr-only'}>
        {laterMessage}
      </p>
      {!review.checking && !review.error && <CartRecoveryPanel items={items} />}
      <CartPersonalLists />
    </main>
  );
}
