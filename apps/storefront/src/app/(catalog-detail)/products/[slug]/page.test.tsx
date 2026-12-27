import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import ProductDetailPage from './page';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { PublicCatalogProductDetail } from '@/lib/catalog/public-catalog';

const {
  getPublicCatalogProduct,
  getPublicCatalogCategories,
  getPublicRelatedProducts,
  getPublicRelatedGuideArticles,
  getPublicSeoRedirect,
  productPurchasePanel,
  permanentRedirect,
} = vi.hoisted(() => ({
  getPublicCatalogProduct: vi.fn(),
  getPublicCatalogCategories: vi.fn(() => Promise.resolve([])),
  getPublicRelatedProducts: vi.fn(() =>
    Promise.resolve({ items: [], page: 1, pageSize: 8, total: 0, totalPages: 0 }),
  ),
  getPublicRelatedGuideArticles: vi.fn(() => Promise.resolve([])),
  getPublicSeoRedirect: vi.fn(),
  productPurchasePanel: vi
    .fn<(props: { initialVariantId?: string }) => null>()
    .mockReturnValue(null),
  permanentRedirect: vi.fn((destinationPath: string) => {
    throw new Error(`NEXT_REDIRECT:${destinationPath}`);
  }),
}));

vi.mock('@/lib/catalog/public-catalog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/lib/catalog/public-catalog')>();

  return {
    ...actual,
    getPublicCatalogProduct,
    getPublicCatalogCategories,
    getPublicRelatedProducts,
  };
});

vi.mock('@/lib/seo/redirects', () => ({
  getPublicSeoRedirect,
}));

vi.mock('@/lib/guide/public-guide', () => ({
  getPublicRelatedGuideArticles,
}));

vi.mock('next/navigation', () => ({
  notFound: vi.fn(),
  permanentRedirect,
}));

vi.mock('@/components/cart/product-purchase-panel', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/components/cart/product-purchase-panel')>();
  return {
    ProductPurchasePanel: (props: Parameters<typeof actual.ProductPurchasePanel>[0]) => {
      productPurchasePanel(props);
      return <actual.ProductPurchasePanel {...props} />;
    },
  };
});

vi.mock('@/components/wishlist/wishlist-button', () => ({
  WishlistButton: ({
    item,
  }: {
    item: {
      compareAtPriceToman: number | null;
    };
  }) => (
    <span data-testid="wishlist-snapshot" data-compare-at-price={item.compareAtPriceToman ?? ''} />
  ),
}));

const product: PublicCatalogProductDetail = {
  id: '10000000-0000-4000-8000-000000000010',
  name: 'انگشتر نقره',
  slug: 'silver-ring',
  shortDescription: null,
  description: null,
  salePriceToman: 800_000,
  compareAtPriceToman: 1_000_000,
  purchaseMode: 'SIMPLE',
  sizeMode: 'SIZED',
  brand: null,
  categories: [],
  primaryMedia: null,
  availableQuantity: 3,
  isAvailable: true,
  country: null,
  media: [],
  variants: [],
  attributes: [],
};

describe('ProductDetailPage', () => {
  it('passes the gift variant to the purchase panel and requests live checkout stock', async () => {
    const variantId = '10000000-0000-4000-8000-000000000011';
    getPublicCatalogProduct.mockResolvedValue(product);
    render(
      await ProductDetailPage({
        params: Promise.resolve({ slug: product.slug }),
        searchParams: Promise.resolve({ giftVariant: variantId }),
      }),
    );
    expect(getPublicCatalogProduct).toHaveBeenLastCalledWith(product.slug, true);
    expect(productPurchasePanel.mock.lastCall?.[0]).toMatchObject({ initialVariantId: variantId });
  });
  it('shows only the numeric percentage beside discounted product prices', async () => {
    getPublicCatalogProduct.mockResolvedValue(product);

    const { container } = render(
      await ProductDetailPage({
        params: Promise.resolve({ slug: product.slug }),
      }),
    );

    const previousPrices = screen.getAllByText(formatTomanPrice(1_000_000));
    expect(previousPrices).toHaveLength(2);
    previousPrices.forEach((price) => expect(price).toHaveClass('line-through'));
    expect(screen.getAllByText(formatTomanPrice(800_000))).toHaveLength(2);
    screen.getAllByText('۲۰٪').forEach((badge) => {
      expect(badge).toHaveClass('bg-[var(--sf-color-ink)]', 'text-white');
    });
    expect(screen.queryByText(/تخفیف/)).not.toBeInTheDocument();
    expect(screen.getByTestId('wishlist-snapshot')).toHaveAttribute(
      'data-compare-at-price',
      '1000000',
    );
    const structuredData = [...container.querySelectorAll('script[type="application/ld+json"]')]
      .map((script) => JSON.parse(script.textContent ?? '{}'))
      .find((value: unknown) =>
        typeof value === 'object' && value !== null && '@type' in value
          ? value['@type'] === 'Product'
          : false,
      );
    expect(structuredData).toMatchObject({
      name: product.name,
      offers: {
        priceCurrency: 'IRR',
        price: 8_000_000,
        availability: 'https://schema.org/InStock',
      },
    });
  });

  it('permanently redirects a historical product slug to its current path', async () => {
    getPublicCatalogProduct.mockResolvedValue(null);
    getPublicSeoRedirect.mockResolvedValue('/products/new-ring');

    await expect(
      ProductDetailPage({ params: Promise.resolve({ slug: 'old-ring' }) }),
    ).rejects.toThrow('NEXT_REDIRECT:/products/new-ring');
    expect(permanentRedirect).toHaveBeenCalledWith('/products/new-ring');
  });

  it('renders ordered custom attributes after the fixed product features', async () => {
    getPublicCatalogProduct.mockResolvedValue({
      ...product,
      brand: {
        id: 'brand-1',
        name: 'حمیدیان',
        slug: 'hamidian',
        description: null,
        image: null,
        originCountry: null,
      },
      country: { id: 'country-1', name: 'ایران', slug: 'iran', isoCode: 'IR' },
      variants: [
        {
          id: 'variant-1',
          name: null,
          weightGrams: 4.25,
          size: null,
          platingOptions: [],
          availableQuantity: 3,
          isAvailable: true,
        },
      ],
      attributes: [
        { key: 'جنس نگین', value: 'زیرکونیا', sortOrder: 1 },
        { key: 'نوع آبکاری', value: 'رودیوم', sortOrder: 2 },
      ],
    });

    render(
      await ProductDetailPage({
        params: Promise.resolve({ slug: product.slug }),
      }),
    );

    const labels = screen.getAllByRole('term').map((term) => term.textContent);
    expect(labels).toEqual(['وزن تقریبی', 'برند', 'کشور سازنده', 'جنس نگین', 'نوع آبکاری']);
    expect(screen.getByText('زیرکونیا')).toBeInTheDocument();
    expect(screen.getByText('رودیوم')).toBeInTheDocument();
  });

  it('lists each named variant weight before every other product feature', async () => {
    getPublicCatalogProduct.mockResolvedValue({
      ...product,
      brand: {
        id: 'brand-1',
        name: 'حمیدیان',
        slug: 'hamidian',
        description: null,
        image: null,
        originCountry: null,
      },
      variants: [
        {
          id: 'variant-light',
          name: 'مدل سبک',
          weightGrams: 3.25,
          size: null,
          platingOptions: [],
          availableQuantity: 2,
          isAvailable: true,
        },
        {
          id: 'variant-heavy',
          name: 'مدل سنگین',
          weightGrams: 4.5,
          size: null,
          platingOptions: [],
          availableQuantity: 1,
          isAvailable: true,
        },
      ],
    });

    render(await ProductDetailPage({ params: Promise.resolve({ slug: product.slug }) }));

    const labels = screen.getAllByRole('term').map((term) => term.textContent);
    expect(labels).toEqual(['وزن (مدل سبک)', 'وزن (مدل سنگین)', 'برند']);
    expect(screen.getByText('۳٫۲۵ گرم')).toBeInTheDocument();
    expect(screen.getByText('۴٫۵ گرم')).toBeInTheDocument();
    expect(screen.queryByText('وابسته به سایز یا مدل انتخابی')).not.toBeInTheDocument();
  });

  it('displays opted-in structured values once while retaining unmatched historical text', async () => {
    getPublicCatalogProduct.mockResolvedValue({
      ...product,
      attributes: [
        { key: 'عيار نقره', value: 'متن قدیمی عیار', sortOrder: 1 },
        { key: 'سابقهٔ محصول', value: 'متن تاریخی مستقل', sortOrder: 2 },
      ],
      typedAttributes: [
        {
          code: 'silver-fineness',
          label: 'عیار نقره',
          kind: 'NUMBER',
          unit: 'PER_MILLE',
          options: [],
          definitionVersion: 1,
          value: { number: 925, unit: 'PER_MILLE' },
          showOnProductPage: true,
          replacesTextKeys: ['عيار نقره'],
        },
        {
          code: 'gift-recipient',
          label: 'گیرنده هدیه',
          kind: 'SELECT',
          unit: 'NONE',
          options: [{ code: 'friend', label: 'دوست' }],
          definitionVersion: 1,
          value: { optionCode: 'friend' },
        },
      ],
    });
    render(await ProductDetailPage({ params: Promise.resolve({ slug: product.slug }) }));
    expect(screen.getAllByRole('term').map((term) => term.textContent)).toEqual([
      'عیار نقره',
      'سابقهٔ محصول',
    ]);
    expect(screen.getByText('۹۲۵ در هزار')).toBeInTheDocument();
    expect(screen.getByText('متن تاریخی مستقل')).toBeInTheDocument();
    expect(screen.queryByText('متن قدیمی عیار')).not.toBeInTheDocument();
    expect(screen.queryByText('گیرنده هدیه')).not.toBeInTheDocument();
  });

  it('lists multiple necklace lengths and the included default plating as generated features', async () => {
    const lengthGroup = {
      id: 'length-group',
      code: 'NECKLACE_LENGTH',
      name: 'طول گردنبند',
      selectionLabel: 'انتخاب طول',
      cartLabel: 'طول',
    };
    getPublicCatalogProduct.mockResolvedValue({
      ...product,
      defaultPlatingType: 'RHODIUM',
      variants: ['40', '45', '50'].map((label, index) => ({
        id: `variant-${index}`,
        name: null,
        weightGrams: 4 + index,
        salePriceToman: 800_000,
        compareAtPriceToman: null,
        size: { id: `size-${index}`, code: label, label, group: lengthGroup },
        platingOptions: [],
        availableQuantity: 1,
        isAvailable: true,
      })),
      attributes: [{ key: 'نوع آبکاری', value: 'مقدار قدیمی', sortOrder: 1 }],
    });

    render(await ProductDetailPage({ params: Promise.resolve({ slug: product.slug }) }));

    expect(screen.getByText('طول')).toBeInTheDocument();
    expect(screen.getByText('40 / 45 / 50')).toBeInTheDocument();
    expect(screen.getByText('وزن (40)')).toBeInTheDocument();
    expect(screen.getByText('وزن (45)')).toBeInTheDocument();
    expect(screen.getByText('وزن (50)')).toBeInTheDocument();
    expect(screen.getByText('آبکاری رودیوم')).toBeInTheDocument();
    expect(screen.queryByText('مقدار قدیمی')).not.toBeInTheDocument();
  });
});
