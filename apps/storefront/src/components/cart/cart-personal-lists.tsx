'use client';

import Link from 'next/link';
import { useRef, useState } from 'react';

import { CatalogMedia } from '@/components/catalog/catalog-media';
import { Button, ButtonLink } from '@/components/ui/button';
import { useCart } from '@/lib/cart/cart-store';
import { reconcileCartReview } from '@/lib/cart/cart-review';
import type { CartItem } from '@/lib/cart/cart-state';
import { useWishlist } from '@/lib/wishlist/wishlist-store';

const number = new Intl.NumberFormat('fa-IR');

export function CartPersonalLists() {
  const { savedForLater = [], restoreLaterItem } = useCart();
  const { items: favorites } = useWishlist();
  const [list, setList] = useState<'later' | 'favorites'>('later');
  const [pending, setPending] = useState<string | null>(null);
  const [message, setMessage] = useState('');
  const restoring = useRef(false);

  async function restore(item: CartItem) {
    if (restoring.current) return;
    restoring.current = true;
    setPending(item.key);
    setMessage('');
    try {
      const response = await fetch('/api/cart/review', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          items: [
            { variantId: item.variantId, quantity: item.quantity, platingType: item.platingType },
          ],
        }),
      });
      if (!response.ok) throw new Error();
      const review = reconcileCartReview([item], await response.json());
      if (!review) throw new Error();
      if (review.unavailable || !review.items[0]) {
        setMessage('این گزینه فعلاً قابل خرید نیست. در فهرست خرید بعدی می‌ماند.');
        return;
      }
      const restored = restoreLaterItem(item, review.items[0]);
      setMessage(
        restored === 0
          ? 'افزودن این مورد ممکن نبود. تعداد همین کالا یا ظرفیت سبد را بررسی کنید.'
          : restored === item.quantity
            ? 'کالا با قیمت روز به سبد برگشت.'
            : `${number.format(restored)} عدد با قیمت روز به سبد برگشت. باقی در فهرست خرید بعدی است.`,
      );
    } catch {
      setMessage('بررسی قیمت و موجودی انجام نشد. دوباره تلاش کنید.');
    } finally {
      restoring.current = false;
      setPending(null);
    }
  }

  return (
    <section
      aria-labelledby="cart-lists-title"
      className="mt-8 border-t border-[var(--sf-color-border)] pt-5"
    >
      <h2 id="cart-lists-title" className="text-xl font-medium">
        لیست‌های شما
      </h2>
      <div role="group" aria-label="انتخاب فهرست" className="mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={list === 'later' ? 'solid' : 'outline'}
          aria-pressed={list === 'later'}
          onClick={() => setList('later')}
        >
          خرید بعدی
        </Button>
        <Button
          type="button"
          size="sm"
          variant={list === 'favorites' ? 'solid' : 'outline'}
          aria-pressed={list === 'favorites'}
          onClick={() => setList('favorites')}
        >
          علاقه‌مندی‌ها
        </Button>
      </div>
      {list === 'later' ? (
        savedForLater.length ? (
          <ul className="mt-4 divide-y divide-[var(--sf-color-border)]">
            {savedForLater.map((item) => (
              <li key={item.key} className="flex flex-wrap items-center gap-3 py-3">
                <span className="relative block size-12 shrink-0 overflow-hidden">
                  <CatalogMedia media={item.media} alt="" sizes="48px" />
                </span>
                <div className="min-w-28 flex-1">
                  <Link href={`/products/${item.productSlug}`} className="text-sm font-medium">
                    {item.productName}
                  </Link>
                  <p className="text-xs text-[var(--sf-color-muted)]">
                    {number.format(item.quantity)} عدد
                  </p>
                </div>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  loading={pending === item.key}
                  disabled={pending !== null}
                  onClick={() => void restore(item)}
                >
                  بازگرداندن به سبد
                </Button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-4 text-sm text-[var(--sf-color-muted)]">فهرست خرید بعدی خالی است.</p>
        )
      ) : (
        <>
          {favorites.length ? (
            <ul className="mt-4 divide-y divide-[var(--sf-color-border)]">
              {favorites.map((item) => (
                <li key={item.productId} className="flex items-center gap-3 py-3">
                  <span className="relative block size-12 shrink-0 overflow-hidden">
                    <CatalogMedia media={item.media} alt="" sizes="48px" />
                  </span>
                  <Link href={`/products/${item.slug}`} className="text-sm font-medium">
                    {item.name}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-4 text-sm text-[var(--sf-color-muted)]">
              هنوز محصولی به علاقه‌مندی‌ها اضافه نکرده‌اید.
            </p>
          )}
          <ButtonLink href="/wishlist" size="sm" variant="text" className="mt-3">
            مشاهدهٔ علاقه‌مندی‌ها
          </ButtonLink>
        </>
      )}
      <p role="status" className={message ? 'mt-3 text-sm' : 'sr-only'}>
        {message}
      </p>
    </section>
  );
}
