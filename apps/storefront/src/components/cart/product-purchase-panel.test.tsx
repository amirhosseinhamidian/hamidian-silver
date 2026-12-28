import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ProductPurchasePanel } from '@/components/cart/product-purchase-panel';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { PublicCatalogProductDetail } from '@/lib/catalog/public-catalog';
import type { CartItem } from '@/lib/cart/cart-state';

const cartStoreMock = vi.hoisted(() => ({
  items: [] as CartItem[],
  addItem: vi.fn(),
  setQuantity: vi.fn(),
  removeItem: vi.fn(),
}));

const ringSizeGroup = {
  id: 'group-ring',
  code: 'RING',
  name: 'سایز انگشتر',
  selectionLabel: 'انتخاب سایز',
  cartLabel: 'سایز',
};

vi.mock('@/lib/cart/cart-store', () => ({
  useCart: () => ({
    items: cartStoreMock.items,
    addItem: cartStoreMock.addItem,
    setQuantity: cartStoreMock.setQuantity,
    removeItem: cartStoreMock.removeItem,
  }),
}));

const product: PublicCatalogProductDetail = {
  id: '10000000-0000-4000-8000-000000000010',
  name: 'انگشتر نقره',
  slug: 'silver-ring',
  shortDescription: null,
  description: null,
  salePriceToman: 800_000,
  compareAtPriceToman: null,
  purchaseMode: 'SIMPLE',
  sizeMode: 'SIZED',
  brand: null,
  categories: [],
  primaryMedia: null,
  availableQuantity: 3,
  isAvailable: true,
  country: null,
  media: [],
  attributes: [],
  variants: [
    {
      id: '10000000-0000-4000-8000-000000000011',
      sku: 'RING-52',
      name: null,
      weightGrams: 4.25,
      salePriceToman: 800_000,
      compareAtPriceToman: null,
      inventoryMode: 'OWN',
      size: {
        id: '10000000-0000-4000-8000-000000000012',
        code: '52',
        label: '52',
        group: ringSizeGroup,
      },
      platingOptions: [
        {
          type: 'GOLD',
          unitPriceToman: 25_000,
          leadTimeDays: 2,
        },
        {
          type: 'ROSE_GOLD',
          unitPriceToman: 30_000,
          leadTimeDays: 3,
        },
      ],
      availableQuantity: 3,
      isAvailable: true,
    },
    {
      id: '10000000-0000-4000-8000-000000000013',
      sku: 'RING-54',
      name: null,
      weightGrams: 4.5,
      salePriceToman: 850_000,
      compareAtPriceToman: null,
      inventoryMode: 'OWN',
      size: {
        id: '10000000-0000-4000-8000-000000000014',
        code: '54',
        label: '54',
        group: ringSizeGroup,
      },
      platingOptions: [],
      availableQuantity: 0,
      isAvailable: false,
    },
  ],
};

describe('ProductPurchasePanel', () => {
  beforeEach(() => {
    cartStoreMock.items = [];
    cartStoreMock.addItem.mockReset().mockReturnValue(1);
    cartStoreMock.setQuantity.mockReset();
    cartStoreMock.removeItem.mockReset();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue({
        ok: true,
        status: 201,
        json: vi.fn().mockResolvedValue({ subscribed: true, target: 'VARIANT' }),
      }),
    );
  });

  it('distinguishes the starting price from the selected size price in the mobile bar', () => {
    const { container } = render(<ProductPurchasePanel product={product} />);
    const bar = within(container.querySelector<HTMLElement>('[data-product-buy-bar]')!);
    expect(bar.getByText('کمترین قیمت مدل‌های موجود')).toBeInTheDocument();
    expect(bar.getByText(formatTomanPrice(800_000))).toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: '52' }));

    expect(bar.queryByText('کمترین قیمت مدل‌های موجود')).not.toBeInTheDocument();
    expect(bar.getByText(formatTomanPrice(800_000))).toBeInTheDocument();
  });

  it('lets the customer buy the sole remaining variant after a gift link becomes stale', () => {
    const remaining = { ...product.variants[0], checkoutAvailableQuantity: 1 };
    render(
      <ProductPurchasePanel
        initialVariantId={product.variants[1].id}
        product={{ ...product, variants: [remaining] }}
      />,
    );

    expect(screen.getByText('تنوع پیشنهادی در حال حاضر قابل خرید نیست.')).toBeVisible();
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]!);
    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({ variantId: remaining.id }),
    );
  });

  it('uses the matched variant and its current price when checkout stock is available', () => {
    const matched = {
      ...product.variants[1],
      salePriceToman: 860_000,
      checkoutAvailableQuantity: 1,
    };
    render(
      <ProductPurchasePanel
        initialVariantId={matched.id}
        product={{
          ...product,
          variants: [{ ...product.variants[0], checkoutAvailableQuantity: 0 }, matched],
        }}
      />,
    );

    expect(screen.getByRole('radio', { name: '54' })).toBeChecked();
    expect(screen.getAllByText(formatTomanPrice(860_000)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]!);
    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({ variantId: matched.id }),
    );
  });

  it('presents composite variants as product combinations and keeps the selected label in cart', () => {
    render(
      <ProductPurchasePanel
        product={{
          ...product,
          purchaseMode: 'COMPOSITE',
          sizeMode: 'NONE',
          variants: product.variants.map((variant, index) => ({
            ...variant,
            name: index === 0 ? 'نیم‌ست کامل' : 'فقط گردنبند',
            size: null,
            inventoryMode: index === 0 ? 'COMPONENTS' : 'OWN',
            isAvailable: true,
            availableQuantity: 2,
          })),
        }}
      />,
    );

    expect(screen.getAllByText('انتخاب ترکیب محصول')).toHaveLength(2);
    fireEvent.click(screen.getByText('نیم‌ست کامل'));
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]!);

    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({ variantLabel: 'ترکیب: نیم‌ست کامل' }),
    );
  });

  it('shows only the selected variant campaign price and adds its regular price to the cart', () => {
    const endsAt = new Date(Date.now() + 60_000).toISOString();
    render(
      <ProductPurchasePanel
        product={{
          ...product,
          salePriceToman: 1_000_000,
          variants: product.variants.map((variant) => {
            const regularToman = variant.salePriceToman!;
            const discountToman = regularToman / 10;
            return {
              ...variant,
              isAvailable: true,
              availableQuantity: 2,
              campaignOffer: {
                name: 'جشنواره',
                endsAt,
                conditions: [],
                minimumToman: null,
                price: {
                  regularToman,
                  discountToman,
                  finalToman: regularToman - discountToman,
                  discountPercent: 10,
                },
              },
            };
          }),
        }}
      />,
    );
    fireEvent.click(screen.getAllByRole('radio')[0]!);
    expect(screen.getAllByText(formatTomanPrice(720_000)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('radio')[1]!);
    expect(screen.queryByText(formatTomanPrice(720_000))).not.toBeInTheDocument();
    expect(screen.getAllByText(formatTomanPrice(765_000)).length).toBeGreaterThan(0);
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]!);
    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        variantId: product.variants[1].id,
        unitSalePriceToman: 850_000,
      }),
    );
  });

  it('adds one selected item, then exposes cart-linked quantity controls and cart links', () => {
    const view = render(<ProductPurchasePanel product={product} />);

    const addButtons = screen.getAllByRole('button', { name: 'افزودن به سبد خرید' });
    expect(addButtons[0]).toBeDisabled();
    expect(screen.queryByRole('group', { name: 'تعداد' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('radio', { name: '52' }));
    fireEvent.click(screen.getByRole('radio', { name: /آبکاری طلا/ }));
    expect(screen.queryByRole('group', { name: 'تعداد' })).not.toBeInTheDocument();
    fireEvent.click(addButtons[0]);

    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        variantId: '10000000-0000-4000-8000-000000000011',
        productSlug: 'silver-ring',
        variantLabel: 'سایز: 52',
        unitSalePriceToman: 800_000,
        unitCompareAtPriceToman: null,
        platingType: 'GOLD',
        unitPlatingPriceToman: 25_000,
        platingLeadTimeDays: 2,
        quantity: 1,
        maxQuantity: 3,
      }),
    );

    const addedItem = cartStoreMock.addItem.mock.calls[0]![0] as Omit<CartItem, 'key'>;
    cartStoreMock.items = [{ ...addedItem, key: `${addedItem.variantId}:GOLD` }];
    view.rerender(<ProductPurchasePanel product={product} />);

    expect(screen.getAllByRole('link', { name: 'مشاهده سبد خرید' })).toHaveLength(2);
    const desktopQuantity = screen.getByRole('group', { name: 'تعداد' });
    expect(within(desktopQuantity).getByText('۱')).toBeInTheDocument();

    const bar = within(view.container.querySelector<HTMLElement>('[data-product-buy-bar]')!);
    expect(bar.getByText('۱ عدد در سبد خرید')).toBeInTheDocument();
    fireEvent.click(bar.getByRole('button', { name: 'افزودن یک عدد' }));
    expect(cartStoreMock.addItem).toHaveBeenLastCalledWith(
      expect.objectContaining({ variantId: addedItem.variantId, platingType: 'GOLD', quantity: 1 }),
    );

    cartStoreMock.items = [{ ...cartStoreMock.items[0]!, quantity: 2 }];
    view.rerender(<ProductPurchasePanel product={product} />);
    const decrement = bar.getByRole('button', { name: 'کاهش تعداد' });
    const increment = bar.getByRole('button', { name: 'افزودن یک عدد' });
    expect(decrement.compareDocumentPosition(increment) & Node.DOCUMENT_POSITION_FOLLOWING).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
    expect(bar.queryByRole('button', { name: 'حذف این قلم از سبد خرید' })).not.toBeInTheDocument();
    fireEvent.click(decrement);
    expect(cartStoreMock.setQuantity).toHaveBeenCalledWith(`${addedItem.variantId}:GOLD`, 1);
    expect(cartStoreMock.removeItem).not.toHaveBeenCalled();

    cartStoreMock.items = [{ ...cartStoreMock.items[0]!, quantity: 1 }];
    view.rerender(<ProductPurchasePanel product={product} />);
    fireEvent.click(bar.getByRole('button', { name: 'حذف این قلم از سبد خرید' }));
    expect(cartStoreMock.removeItem).toHaveBeenCalledWith(`${addedItem.variantId}:GOLD`);
  });

  it('shows rose-gold as a distinct colored plating option', () => {
    render(<ProductPurchasePanel product={product} />);

    fireEvent.click(screen.getByRole('radio', { name: '52' }));
    const roseGoldOption = screen.getByRole('radio', { name: /آبکاری رزگلد/ });
    expect(roseGoldOption).toBeInTheDocument();
    expect(
      screen.getByText('آبکاری رزگلد').closest('[data-plating-type="ROSE_GOLD"]'),
    ).toBeInTheDocument();
  });

  it('shows the product default plating as included without charging its configured rate', () => {
    const defaultRhodiumProduct: PublicCatalogProductDetail = {
      ...product,
      defaultPlatingType: 'RHODIUM',
      variants: [
        {
          ...product.variants[0]!,
          platingOptions: [
            ...product.variants[0]!.platingOptions,
            { type: 'RHODIUM', unitPriceToman: 40_000, leadTimeDays: 1 },
          ],
        },
      ],
    };

    render(<ProductPurchasePanel product={defaultRhodiumProduct} />);

    expect(screen.getByRole('radio', { name: /آبکاری رودیوم.*بدون هزینه/ })).toBeChecked();
    expect(screen.getAllByText('آبکاری رودیوم')).toHaveLength(1);
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]);
    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        platingType: null,
        unitPlatingPriceToman: 0,
        platingLeadTimeDays: 0,
      }),
    );
  });

  it('uses the current cart quantity when the product page is revisited', () => {
    const singleVariantProduct: PublicCatalogProductDetail = {
      ...product,
      variants: [product.variants[0]!],
    };
    cartStoreMock.items = [
      {
        key: '10000000-0000-4000-8000-000000000011:NONE',
        variantId: '10000000-0000-4000-8000-000000000011',
        productSlug: product.slug,
        productName: product.name,
        variantLabel: 'سایز: 52',
        media: null,
        unitSalePriceToman: 800_000,
        unitCompareAtPriceToman: null,
        platingType: null,
        unitPlatingPriceToman: 0,
        platingLeadTimeDays: 0,
        quantity: 2,
        maxQuantity: 3,
      },
    ];

    render(<ProductPurchasePanel product={singleVariantProduct} />);

    expect(screen.getByText('۲ عدد در سبد خرید')).toBeInTheDocument();
    expect(within(screen.getByRole('group', { name: 'تعداد' })).getByText('۲')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'مشاهده سبد خرید' })).toHaveLength(2);
  });

  it('stores a named variant as a model while keeping its selector label concise', () => {
    const modelProduct: PublicCatalogProductDetail = {
      ...product,
      sizeMode: 'NONE',
      variants: [
        {
          ...product.variants[0]!,
          name: 'کلاسیک',
          size: null,
        },
      ],
    };

    render(<ProductPurchasePanel product={modelProduct} />);

    expect(screen.queryByText('مدل: کلاسیک')).not.toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]);

    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        variantLabel: 'مدل: کلاسیک',
      }),
    );
  });

  it('uses the selected necklace length label and its independent price', () => {
    const lengthGroup = {
      ...ringSizeGroup,
      id: 'group-necklace-length',
      code: 'NECKLACE_LENGTH',
      name: 'طول گردنبند',
      selectionLabel: 'انتخاب طول',
      cartLabel: 'طول',
    };
    const necklaceProduct: PublicCatalogProductDetail = {
      ...product,
      name: 'گردنبند نقره',
      slug: 'silver-necklace',
      variants: product.variants.map((variant, index) => ({
        ...variant,
        salePriceToman: index === 0 ? 900_000 : 1_050_000,
        size: variant.size ? { ...variant.size, group: lengthGroup } : null,
        availableQuantity: 3,
        isAvailable: true,
      })),
    };

    render(<ProductPurchasePanel product={necklaceProduct} />);

    expect(screen.getByRole('group', { name: 'انتخاب طول' })).toBeInTheDocument();
    fireEvent.click(screen.getByText('راهنمای انتخاب سایز'));
    expect(screen.getByRole('heading', { name: 'طول گردنبند' })).toBeVisible();
    expect(screen.queryByRole('heading', { name: 'اندازه انگشتر' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: '54' }));
    expect(screen.getAllByText(formatTomanPrice(1_050_000))).toHaveLength(2);
    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]);

    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        variantLabel: 'طول: 54',
        unitSalePriceToman: 1_050_000,
      }),
    );
  });

  it('shows product discount pricing on desktop and mobile without discounting plating', () => {
    render(
      <ProductPurchasePanel
        product={{
          ...product,
          compareAtPriceToman: 1_000_000,
        }}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: '52' }));
    fireEvent.click(screen.getByRole('radio', { name: /آبکاری طلا/ }));

    expect(screen.getAllByText(formatTomanPrice(1_000_000))).toHaveLength(2);
    expect(screen.getAllByText(formatTomanPrice(825_000))).toHaveLength(2);
    const discountBadges = screen.getAllByText('۲۰٪');
    expect(discountBadges).toHaveLength(2);
    discountBadges.forEach((badge) => {
      expect(badge).toHaveClass('bg-[var(--sf-color-ink)]', 'text-white');
    });
    expect(screen.queryByText(/تخفیف/)).not.toBeInTheDocument();

    fireEvent.click(screen.getAllByRole('button', { name: 'افزودن به سبد خرید' })[0]);
    expect(cartStoreMock.addItem).toHaveBeenCalledWith(
      expect.objectContaining({
        unitSalePriceToman: 800_000,
        unitCompareAtPriceToman: 1_000_000,
        unitPlatingPriceToman: 25_000,
      }),
    );
  });

  it('keeps the mobile add action usable so it can direct the shopper to size selection', () => {
    render(<ProductPurchasePanel product={product} />);

    const addButtons = screen.getAllByRole('button', { name: 'افزودن به سبد خرید' });
    expect(addButtons[0]).toBeDisabled();
    expect(addButtons[1]).toBeEnabled();

    fireEvent.click(addButtons[1]);

    expect(screen.getByRole('alert')).toHaveTextContent('لطفاً سایز را انتخاب کنید.');
    expect(screen.getByRole('alert')).toHaveClass('text-red-600');
    expect(screen.getByRole('alert')).toHaveTextContent('لطفاً سایز را انتخاب کنید.');
    expect(cartStoreMock.addItem).not.toHaveBeenCalled();
  });

  it('does not render invalid discount values from an older product response', () => {
    render(
      <ProductPurchasePanel
        product={{
          ...product,
          compareAtPriceToman: undefined as unknown as null,
        }}
      />,
    );

    expect(screen.queryByText(/NaN/)).not.toBeInTheDocument();
  });

  it('updates the estimated reward for the selected product variant', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init?: RequestInit) => {
        const { variantId } = JSON.parse(String(init?.body)) as { variantId: string };
        return Response.json({
          estimatedRewardToman: variantId === product.variants[0].id ? 20_000 : 30_000,
        });
      }),
    );
    render(
      <ProductPurchasePanel
        product={{
          ...product,
          variants: product.variants.map((variant) => ({
            ...variant,
            isAvailable: true,
            availableQuantity: 3,
          })),
        }}
      />,
    );

    fireEvent.click(screen.getByRole('radio', { name: '52' }));
    expect(await screen.findAllByText(formatTomanPrice(20_000))).toHaveLength(2);
    fireEvent.click(screen.getByRole('radio', { name: '54' }));
    expect(screen.queryByText(formatTomanPrice(20_000))).not.toBeInTheDocument();
    expect(await screen.findAllByText(formatTomanPrice(30_000))).toHaveLength(2);
  });

  it('allows selecting an unavailable size and registering a stock notification', async () => {
    render(<ProductPurchasePanel product={product} stockNotificationsEnabled />);

    fireEvent.click(screen.getByRole('radio', { name: /54.*ناموجود/ }));
    const notificationButtons = screen.getAllByRole('button', {
      name: 'اگر موجود شد خبرم کن',
    });
    fireEvent.click(notificationButtons[0]!);

    await waitFor(() =>
      expect(fetch).toHaveBeenCalledWith(
        '/api/stock-notifications',
        expect.objectContaining({
          method: 'POST',
          body: JSON.stringify({
            productId: product.id,
            variantId: '10000000-0000-4000-8000-000000000013',
          }),
        }),
      ),
    );
    expect(await screen.findAllByText('درخواست اطلاع‌رسانی ثبت شد')).toHaveLength(2);
  });

  it('does not offer stock subscriptions while their delivery channel is disabled', () => {
    render(<ProductPurchasePanel product={product} stockNotificationsEnabled={false} />);

    fireEvent.click(screen.getByRole('radio', { name: /54.*ناموجود/ }));

    expect(screen.queryByRole('button', { name: 'اگر موجود شد خبرم کن' })).not.toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it.each([
    ['بدون Variant', { ...product, sizeMode: 'NONE' as const, variants: [] }],
    [
      'Free Size',
      {
        ...product,
        sizeMode: 'FREE_SIZE' as const,
        variants: [{ ...product.variants[0]!, size: null }],
      },
    ],
    ['چندسایزی', product],
    [
      'ناموجود',
      {
        ...product,
        variants: product.variants.map((variant) => ({
          ...variant,
          availableQuantity: 0,
          isAvailable: false,
        })),
      },
    ],
  ])('opens the guide inline for a %s product', (_label, testedProduct) => {
    render(<ProductPurchasePanel product={testedProduct} />);

    const summary = screen.getByText('راهنمای انتخاب سایز');
    expect(summary.closest('details')).not.toHaveAttribute('open');
    fireEvent.click(summary);
    expect(summary.closest('details')).toHaveAttribute('open');
    const links = screen.getAllByRole('link', { name: 'مشاهده راهنمای کامل سایزها' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', '/size-guide');
  });
});
