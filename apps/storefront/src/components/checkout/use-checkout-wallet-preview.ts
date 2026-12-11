import type { components } from '@hamidian/contracts';
import { useEffect, useState } from 'react';

export type CheckoutPriceQuote = components['schemas']['CheckoutPriceQuoteDto'];

type WalletPreview = {
  maximumToman: number;
  reason?: string | null;
  quote?: CheckoutPriceQuote;
};

export function useCheckoutWalletPreview(
  quoteRequest: string | null,
  estimateRequest: string | null,
  availableToman: number,
  pricingKey?: string,
) {
  const [revision, setRevision] = useState(0);
  const body = quoteRequest ?? estimateRequest;
  const endpoint = quoteRequest ? '/api/checkout/price-quote' : '/api/cart/wallet-estimate';
  const key = body ? JSON.stringify([endpoint, body, availableToman, pricingKey, revision]) : null;
  const [result, setResult] = useState<{ key: string; preview: WalletPreview | null }>();

  useEffect(() => {
    if (!body || !key) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body,
          signal: controller.signal,
        });
        if (!response.ok) throw new Error('Wallet preview unavailable');
        const data = (await response.json()) as CheckoutPriceQuote;
        const maximumToman = quoteRequest ? data.walletMaximumToman : data.walletAppliedToman;
        if (
          typeof maximumToman !== 'number' ||
          !Number.isSafeInteger(maximumToman) ||
          maximumToman < 0 ||
          (quoteRequest &&
            (!data.quoteToken ||
              !Number.isFinite(Date.parse(data.expiresAt)) ||
              !Number.isSafeInteger(data.payableToman)))
        ) {
          throw new Error('Invalid wallet preview');
        }
        if (!controller.signal.aborted) {
          setResult({
            key,
            preview: {
              maximumToman,
              reason: data.walletUnavailableReason,
              ...(quoteRequest ? { quote: data } : {}),
            },
          });
        }
      } catch {
        if (!controller.signal.aborted) setResult({ key, preview: null });
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [body, endpoint, key, quoteRequest]);

  return {
    preview: result?.key === key ? result.preview : undefined,
    refresh: () => setRevision((value) => value + 1),
  };
}
