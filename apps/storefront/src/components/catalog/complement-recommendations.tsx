'use client';

import * as Dialog from '@radix-ui/react-dialog';
import type { components } from '@hamidian/contracts';
import { useEffect, useRef, useState } from 'react';
import { FiX } from 'react-icons/fi';
import { ProductPurchasePanel } from '@/components/cart/product-purchase-panel';
import { Button, ButtonLink } from '@/components/ui/button';
import { useCart } from '@/lib/cart/cart-store';
import { measureCatalogProducts } from '@/lib/analytics/commerce-events';
import type { ComplementPlacement } from '@/lib/analytics/funnel-contract';
import type {
  PublicCatalogProductDetail,
  PublicCatalogProductSummary,
} from '@/lib/catalog/public-catalog';
import { RecommendationCards } from './product-recommendations';

type Offer = components['schemas']['PublicComplementDto'];
type Selection = { slug: string; name: string };
type Choices = { slug: string; product: PublicCatalogProductDetail | null };

export function ComplementRecommendations({
  placement,
  sources,
  confirmation,
}: {
  placement: ComplementPlacement;
  sources: readonly string[];
  confirmation?: { name: string; dismiss: () => void };
}) {
  const { items } = useCart();
  const cartSlugs = new Set(items.map(({ productSlug }) => productSlug));
  const request = JSON.stringify({
    sources: [...new Set(sources)].slice(0, 3),
    excluded: [...cartSlugs].slice(0, 100),
  });
  const [results, setResults] = useState<{ request: string; offers: Offer[] }>();
  const [selected, setSelected] = useState<Selection>();
  const [choices, setChoices] = useState<Choices>();
  const trigger = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    const input = JSON.parse(request) as { sources: string[] };
    if (!input.sources.length) return;
    const controller = new AbortController();
    void fetch('/api/catalog/complements', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: request,
      signal: controller.signal,
    })
      .then(async (response) => {
        const offers = response.ok ? await response.json() : null;
        return Array.isArray(offers) ? (offers as Offer[]) : [];
      })
      .then((offers) => {
        if (!controller.signal.aborted) setResults({ request, offers });
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, [request]);

  useEffect(() => {
    if (!selected) return;
    const controller = new AbortController();
    const slug = selected.slug;
    void fetch(`/api/catalog/products/${encodeURIComponent(slug)}/complement-options`, {
      cache: 'no-store',
      signal: controller.signal,
    })
      .then(async (response) =>
        response.ok ? ((await response.json()) as PublicCatalogProductDetail) : null,
      )
      .then((product) => {
        if (!controller.signal.aborted) setChoices({ slug, product });
      })
      .catch(() => {
        if (!controller.signal.aborted) setChoices({ slug, product: null });
      });
    return () => controller.abort();
  }, [selected]);

  const offers = results?.request === request ? results.offers : [];
  const visible = offers.map(({ product }) => product).filter(({ slug }) => !cartSlugs.has(slug));
  const choice = choices?.slug === selected?.slug ? choices : undefined;

  function dismiss() {
    setSelected(undefined);
    setChoices(undefined);
    confirmation?.dismiss();
  }

  const cards = (
    <RecommendationCards
      list={placement}
      items={visible}
      renderAction={(product: PublicCatalogProductSummary) => (
        <Button
          type="button"
          size="sm"
          className="w-full"
          aria-label={`انتخاب تنوع ${product.name}`}
          onClick={(event) => {
            trigger.current = event.currentTarget;
            measureCatalogProducts('select_item', placement, [product]);
            setSelected({ slug: product.slug, name: product.name });
            setChoices(undefined);
          }}
        >
          انتخاب تنوع
        </Button>
      )}
    />
  );
  return (
    <>
      {!confirmation && cards}
      <Dialog.Root
        open={Boolean(selected || (confirmation && visible.length))}
        onOpenChange={(open) => {
          if (!open) dismiss();
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[60] bg-black/45" />
          <Dialog.Content
            className="fixed left-1/2 top-1/2 z-[61] max-h-[85dvh] w-[calc(100%-1.5rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 overflow-y-auto rounded-[var(--sf-radius-md)] bg-[var(--sf-color-canvas)] p-4 shadow-xl sm:p-6"
            onCloseAutoFocus={(event) => {
              if (trigger.current?.isConnected) {
                event.preventDefault();
                trigger.current.focus();
              }
            }}
          >
            <div className="flex items-start justify-between gap-3">
              <Dialog.Title className="text-xl font-medium">
                {selected?.name ?? `${confirmation?.name ?? ''} به سبد اضافه شد`}
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button type="button" variant="outline" size="sm" aria-label="بستن پیشنهاد مکمل">
                  <FiX aria-hidden="true" />
                </Button>
              </Dialog.Close>
            </div>
            <Dialog.Description className="sr-only">
              {selected
                ? 'تنوع و گزینه‌های خرید محصول مکمل'
                : 'پیشنهادهای قابل خرید برای محصول افزوده‌شده'}
            </Dialog.Description>
            {selected ? (
              choice ? (
                choice.product ? (
                  <ProductPurchasePanel
                    key={selected.slug}
                    product={choice.product}
                    complementPlacement={placement}
                    onAdded={dismiss}
                  />
                ) : (
                  <p role="status" className="mt-4 text-sm">
                    تنوع‌های قابل خرید در دسترس نیستند.
                  </p>
                )
              ) : (
                <p role="status" className="mt-4 text-sm">
                  در حال بررسی تنوع‌های قابل خرید…
                </p>
              )
            ) : (
              <>
                {cards}
                <ButtonLink href="/cart" variant="outline" className="mt-5">
                  مشاهدهٔ سبد خرید
                </ButtonLink>
              </>
            )}
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </>
  );
}
