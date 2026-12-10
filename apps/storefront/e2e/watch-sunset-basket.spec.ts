import { expect, test } from '@playwright/test';

const activeVariantId = '20000000-0000-4000-8000-000000000001';
const retiredVariantId = '20000000-0000-4000-8000-000000000099';
const activeProductId = '10000000-0000-4000-8000-000000000001';
const retiredProductId = '10000000-0000-4000-8000-000000000099';

const cartKey = 'hamidian-storefront-cart-v1';
const wishlistKey = 'hamidian-storefront-wishlist-v1';

function cartItem(variantId: string, productSlug: string, productName: string) {
  return {
    variantId,
    productSlug,
    productName,
    variantLabel: 'قدیمی',
    media: null,
    unitSalePriceToman: 500_000,
    unitCompareAtPriceToman: null,
    platingType: null,
    unitPlatingPriceToman: 0,
    platingLeadTimeDays: 0,
    quantity: 1,
    maxQuantity: 2,
  };
}

test('a legacy mixed cart preserves the published item at its current price', async ({ page }) => {
  await page.addInitScript(({ key, items }) => localStorage.setItem(key, JSON.stringify(items)), {
    key: cartKey,
    items: [
      cartItem(retiredVariantId, 'retired-watch', 'ساعت آرشیوشده'),
      cartItem(activeVariantId, 'silver-ring', 'نام قدیمی انگشتر'),
    ],
  });
  await page.goto('/cart');
  await expect(page.getByText('اقلام خارج از عرضه از سبد خرید حذف شدند.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'ساعت آرشیوشده' })).toHaveCount(0);
  await expect(page.getByText('انگشتر نقره حمیدیان', { exact: true }).first()).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate((key) => {
        const stored = JSON.parse(localStorage.getItem(key) ?? '[]') as {
          variantId: string;
          unitSalePriceToman: number;
        }[];
        return stored.map(({ variantId, unitSalePriceToman }) => ({
          variantId,
          unitSalePriceToman,
        }));
      }, cartKey),
    )
    .toEqual([{ variantId: activeVariantId, unitSalePriceToman: 800_000 }]);
});

test('wishlist review hides retired items and preserves favorites when a review fails', async ({
  page,
}) => {
  const saved = {
    brandName: null,
    media: null,
    salePriceToman: 500_000,
    compareAtPriceToman: null,
  };
  await page.route('**/api/catalog/wishlist-review', (route) => route.fulfill({ status: 503 }));
  await page.addInitScript(({ key, items }) => localStorage.setItem(key, JSON.stringify(items)), {
    key: wishlistKey,
    items: [
      { ...saved, productId: retiredProductId, slug: 'retired-watch', name: 'ساعت آرشیوشده' },
      { ...saved, productId: activeProductId, slug: 'silver-ring', name: 'نام قدیمی انگشتر' },
    ],
  });
  await page.goto('/wishlist');
  await expect(page.getByRole('main').getByRole('alert')).toContainText(
    'انتخاب‌های شما ذخیره شده‌اند',
  );
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length, wishlistKey),
  ).toBe(2);
  await page.unrouteAll({ behavior: 'wait' });
  await page.getByRole('button', { name: 'تلاش دوباره' }).click();
  await expect(page.getByRole('link', { name: 'مشاهده و خرید' })).toHaveAttribute(
    'href',
    '/products/silver-ring',
  );
  await expect(page.getByText('ساعت آرشیوشده')).toHaveCount(0);
  expect(
    await page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '[]').length, wishlistKey),
  ).toBe(1);
});
