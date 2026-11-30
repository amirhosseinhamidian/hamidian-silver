'use client';

import { useEffect, useState } from 'react';
import { AUTHENTICATION_ENDED_EVENT, AUTHENTICATION_SUCCEEDED_EVENT } from '@/lib/auth/events';
import type { CartPlatingType } from '@/lib/cart/cart-state';

export function usePurchaseRewardEstimate(
  variantId?: string,
  platingType?: CartPlatingType | null,
) {
  const key = variantId
    ? JSON.stringify({ variantId, quantity: 1, ...(platingType ? { platingType } : {}) })
    : null;
  const [result, setResult] = useState<{ key: string; amount: number }>();

  useEffect(() => {
    if (!key) return;
    let controller: AbortController | undefined;
    let timer: number | undefined;
    function refresh(body: string) {
      controller?.abort();
      window.clearTimeout(timer);
      const current = new AbortController();
      controller = current;
      timer = window.setTimeout(async () => {
        try {
          const response = await fetch('/api/wallet/purchase-reward-estimate', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            signal: current.signal,
            body,
          });
          const data = response.ok
            ? ((await response.json()) as { estimatedRewardToman?: number })
            : null;
          const amount = data?.estimatedRewardToman ?? 0;
          if (!current.signal.aborted) {
            setResult({
              key: body,
              amount: Number.isSafeInteger(amount) && amount > 0 ? amount : 0,
            });
          }
        } catch {
          if (!current.signal.aborted) setResult({ key: body, amount: 0 });
        }
      }, 150);
    }
    refresh(key);
    const accountChanged = () => {
      setResult(undefined);
      refresh(key);
    };
    window.addEventListener(AUTHENTICATION_SUCCEEDED_EVENT, accountChanged);
    window.addEventListener(AUTHENTICATION_ENDED_EVENT, accountChanged);
    return () => {
      controller?.abort();
      window.clearTimeout(timer);
      window.removeEventListener(AUTHENTICATION_SUCCEEDED_EVENT, accountChanged);
      window.removeEventListener(AUTHENTICATION_ENDED_EVENT, accountChanged);
    };
  }, [key]);

  return result && result.key === key ? result.amount : 0;
}
