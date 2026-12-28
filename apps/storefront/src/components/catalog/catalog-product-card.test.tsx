import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { CatalogProductCard } from '@/components/catalog/catalog-product-card';
import { formatTomanPrice } from '@/lib/catalog/presentation';
import type { PublicCatalogProductSummary } from '@/lib/catalog/public-catalog';

const { hasItem, toggleItem } = vi.hoisted(() => ({
  hasItem: vi.fn(),
  toggleItem: vi.fn(),
}));

vi.mock('@/lib/wishlist/wishlist-store', () => ({
  useWishlist: () => ({ hasItem, toggleItem }),
}));

const product: PublicCatalogProductSummary = {
  id: '10000000-0000-4000-8000-000000000010',
  name: 'انگشتر نقره',
  slug: 'silver-ring',
  shortDescription: null,
  salePriceToman: 800_000,
  compareAtPriceToman: 1_000_000,
  sizeMode: 'SIZED',
  brand: null,
  categories: [],
  primaryMedia: null,
  availableQuantity: 3,
  isAvailable: true,
};

const variantCampaignOffer = {
  campaignId: 'variant-campaign',
  name: 'جشنواره زمستانی',
  endsAt: '2099-12-18T12:00:00Z',
  conditions: [],
  minimumToman: null,
  price: {
    regularToman: 900_000,
    discountToman: 135_000,
    finalToman: 765_000,
    discountPercent: 15,
  },
};

describe('CatalogProductCard', () => {
  beforeEach(() => {
    hasItem.mockReset();
    hasItem.mockReturnValue(false);
    toggleItem.mockReset();
  });

  it('shows the compare price, sale price, and percentage without a discount label', () => {
    render(<CatalogProductCard product={product} />);

    expect(screen.getByText(formatTomanPrice(1_000_000))).toHaveClass('line-through');
    expect(screen.getByText(formatTomanPrice(800_000))).toBeInTheDocument();
    expect(screen.getByText('۲۰٪')).toHaveClass('bg-[var(--sf-color-ink)]', 'text-white');
    expect(screen.queryByText(/تخفیف/)).not.toBeInTheDocument();
  });

  it('does not show discount presentation when the compare price is not higher', () => {
    render(
      <CatalogProductCard
        product={{
          ...product,
          compareAtPriceToman: 800_000,
        }}
      />,
    );

    expect(screen.queryByText('۰٪')).not.toBeInTheDocument();
    expect(screen.getAllByText(formatTomanPrice(800_000))).toHaveLength(1);
  });

  it('shows the campaign price based on the default instead of the matched variant or compare price', () => {
    render(
      <CatalogProductCard
        product={{
          ...product,
          defaultSalePriceToman: 1_100_000,
          defaultCompareAtPriceToman: 1_500_000,
          campaignOffer: {
            name: 'جشنواره',
            endsAt: new Date(Date.now() + 60_000).toISOString(),
            conditions: [],
            minimumToman: null,
            price: {
              regularToman: 1_100_000,
              discountToman: 110_000,
              finalToman: 990_000,
              discountPercent: 10,
            },
          },
        }}
      />,
    );
    expect(screen.getByText(formatTomanPrice(1_100_000))).toHaveClass('line-through');
    expect(screen.getByText(formatTomanPrice(990_000))).toBeInTheDocument();
    expect(screen.queryByText(formatTomanPrice(800_000))).not.toBeInTheDocument();
    expect(screen.queryByText(formatTomanPrice(1_500_000))).not.toBeInTheDocument();
  });

  it.each(['default', 'festival'] as const)(
    'uses the lowest discounted variant as the main price for the %s card',
    (variant) => {
      render(
        <CatalogProductCard product={{ ...product, variantCampaignOffer }} variant={variant} />,
      );

      expect(screen.getByText('جشنواره زمستانی')).toBeInTheDocument();
      const amount = screen.getByText(formatTomanPrice(765_000));
      expect(amount).toHaveTextContent('از');
      expect(amount.parentElement).toBe(screen.getByText('۱۵٪').parentElement);
      expect(screen.getByText(formatTomanPrice(900_000))).toHaveClass('line-through');
      expect(screen.queryByText(formatTomanPrice(800_000))).not.toBeInTheDocument();
      expect(screen.queryByText(/مدل‌های مشمول/)).not.toBeInTheDocument();
    },
  );

  it('falls back to the ordinary price when the variant campaign has no quota or has ended', () => {
    const { rerender } = render(
      <CatalogProductCard
        product={{
          ...product,
          variantCampaignOffer,
          campaignQuota: {
            campaignId: variantCampaignOffer.campaignId,
            name: variantCampaignOffer.name,
            endsAt: variantCampaignOffer.endsAt,
            limit: 1,
            sold: 1,
            remaining: 0,
          },
        }}
      />,
    );
    expect(screen.getByText(formatTomanPrice(800_000))).toBeInTheDocument();
    expect(screen.queryByText(formatTomanPrice(765_000))).not.toBeInTheDocument();

    rerender(
      <CatalogProductCard
        product={{
          ...product,
          variantCampaignOffer: { ...variantCampaignOffer, endsAt: '2000-01-01T00:00:00Z' },
        }}
      />,
    );
    expect(screen.getByText(formatTomanPrice(800_000))).toBeInTheDocument();
    expect(screen.queryByText(formatTomanPrice(765_000))).not.toBeInTheDocument();
  });

  it('keeps ordinary purchase available when the campaign quota is full', () => {
    render(
      <CatalogProductCard
        product={{
          ...product,
          campaignQuota: {
            campaignId: '10000000-0000-4000-8000-000000000011',
            name: 'جشنواره',
            endsAt: new Date(Date.now() + 60_000).toISOString(),
            limit: 3,
            sold: 2,
            remaining: 0,
          },
        }}
      />,
    );

    expect(screen.getByRole('progressbar', { name: 'فروش سهمیهٔ جشنواره' })).toHaveAttribute(
      'value',
      '2',
    );
    expect(screen.getByText('سهمیهٔ کمپین در دسترس نیست')).toBeInTheDocument();
    expect(screen.getByText(formatTomanPrice(800_000))).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'مشاهده و خرید' })).toBeInTheDocument();
  });

  it('labels an unavailable product without presenting a purchase action', () => {
    render(
      <CatalogProductCard
        product={{
          ...product,
          availableQuantity: 0,
          isAvailable: false,
        }}
      />,
    );

    expect(screen.getByText('ناموجود')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'مشاهده محصول' })).toHaveAttribute(
      'href',
      '/products/silver-ring',
    );
    expect(screen.queryByRole('link', { name: 'مشاهده و خرید' })).not.toBeInTheDocument();
  });

  it('renders an optional merchandising badge', () => {
    render(<CatalogProductCard product={product} badge="جدید" />);

    expect(screen.getByText('جدید')).toHaveClass(
      'bg-[var(--sf-color-ink)]',
      'px-1.5',
      'text-[0.625rem]',
      'text-white',
    );
  });

  it('distinguishes the matched gift price and shows evidence on the shared card', () => {
    render(
      <CatalogProductCard
        variant="gift"
        product={{ ...product, defaultSalePriceToman: 1_200_000 }}
        budgetVariantId="matched"
        giftReason="سبک مینیمال"
      />,
    );

    expect(screen.getByText(formatTomanPrice(1_200_000))).toBeInTheDocument();
    expect(screen.getByText(`قیمت تنوع پیشنهادی ${formatTomanPrice(800_000)}`)).toBeInTheDocument();
    expect(screen.getByText('سبک مینیمال')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: product.name }).closest('a')).toHaveAttribute(
      'href',
      '/products/silver-ring?giftVariant=matched',
    );
    expect(screen.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها' })).toBeVisible();
  });

  it('prioritizes an active default offer on filtered cards without displaying the filter price', () => {
    render(
      <CatalogProductCard
        useMatchingPrice
        product={{
          ...product,
          defaultSalePriceToman: 1_200_000,
          variantCampaignOffer,
          campaignOffer: {
            campaignId: 'other-variant',
            name: 'پیشنهاد تنوع دیگر',
            endsAt: '2099-12-18T12:00:00Z',
            conditions: [],
            minimumToman: null,
            price: {
              regularToman: 1_200_000,
              discountToman: 300_000,
              discountPercent: 25,
              finalToman: 900_000,
            },
          },
        }}
      />,
    );
    expect(screen.getByText(formatTomanPrice(900_000))).toBeInTheDocument();
    expect(screen.getByText(formatTomanPrice(1_200_000))).toHaveClass('line-through');
    expect(screen.queryByText(formatTomanPrice(765_000))).not.toBeInTheDocument();
    expect(screen.queryByText(formatTomanPrice(800_000))).not.toBeInTheDocument();
    expect(screen.queryByText(/قیمت عادی برای فیلتر و مرتب‌سازی/)).not.toBeInTheDocument();
  });

  it('offers a card wishlist action with the current product snapshot', () => {
    render(<CatalogProductCard product={product} />);

    const button = screen.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها' });
    expect(button).toHaveClass(
      'sf-catalog-card__wishlist',
      'size-8',
      'border-transparent',
      'bg-transparent',
      'sm:size-11',
    );
    expect(button).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(button);

    expect(toggleItem).toHaveBeenCalledWith({
      productId: product.id,
      slug: product.slug,
      name: product.name,
      brandName: null,
      media: null,
      salePriceToman: product.salePriceToman,
      compareAtPriceToman: product.compareAtPriceToman,
    });
  });

  it('shows a filled removal action when the product is already saved', () => {
    hasItem.mockReturnValue(true);

    render(<CatalogProductCard product={product} />);

    const button = screen.getByRole('button', { name: 'حذف از علاقه‌مندی‌ها' });
    expect(button).toHaveAttribute('aria-pressed', 'true');
    expect(button.querySelector('svg')).toHaveAttribute('fill', 'currentColor');
  });
});
