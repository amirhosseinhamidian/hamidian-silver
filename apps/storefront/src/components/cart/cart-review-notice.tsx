import { Button } from '@/components/ui/button';
import type { useCartReview } from '@/lib/cart/use-cart-review';

export function CartReviewNotice({ review }: { review: ReturnType<typeof useCartReview> }) {
  return (
    <div className="space-y-2 text-sm text-[var(--sf-color-muted)]" aria-live="polite">
      {review.removed > 0 ? <p>اقلام خارج از عرضه از سبد خرید حذف شدند.</p> : null}
      {review.checking ? <p>در حال بررسی قیمت و موجودی سبد…</p> : null}
      {review.unavailable ? (
        <p>موجودی بعضی اقلام سبد کافی نیست. برای ادامه، اقلام ناموجود را از سبد بردارید.</p>
      ) : null}
      {review.error ? (
        <div>
          <p>به‌روزرسانی سبد خرید در دسترس نیست. اقلام شما حفظ شده‌اند.</p>
          <Button variant="outline" onClick={review.retry} className="mt-2">
            بررسی دوبارهٔ سبد
          </Button>
        </div>
      ) : null}
    </div>
  );
}
