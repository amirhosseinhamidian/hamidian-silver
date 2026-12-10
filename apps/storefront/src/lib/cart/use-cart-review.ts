'use client';

import { useEffect, useState } from 'react';
import type { CartItem } from './cart-state';
import { applyCartReview } from './cart-store';
import { reconcileCartReview } from './cart-review';

export function useCartReview(items: readonly CartItem[], enabled = true) {
  const [validation, setValidation] = useState<{
    items: readonly CartItem[];
    unavailable: boolean;
    error: boolean;
  } | null>(null);
  const [removed, setRemoved] = useState(0);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    if (!enabled || items.length === 0) return;
    const controller = new AbortController();
    void fetch('/api/cart/review', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        items: items.map(({ variantId, quantity, platingType }) => ({
          variantId,
          quantity,
          platingType,
        })),
      }),
      signal: controller.signal,
    })
      .then(async (response) => {
        const review = response.ok ? reconcileCartReview(items, await response.json()) : null;
        if (controller.signal.aborted) return;
        if (!review) throw new Error('Invalid cart review.');
        if (applyCartReview(items, review)) {
          setValidation({ items: review.items, unavailable: review.unavailable, error: false });
          if (review.removed > 0) setRemoved((count) => count + review.removed);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setValidation({ items, unavailable: false, error: true });
      });
    return () => controller.abort();
  }, [items, enabled, retryCount]);

  const current = enabled && validation?.items === items ? validation : null;
  return {
    checking: enabled && items.length > 0 && !current,
    unavailable: current?.unavailable ?? false,
    error: current?.error ?? false,
    removed,
    retry: () => {
      setValidation(null);
      setRetryCount((count) => count + 1);
    },
  };
}
