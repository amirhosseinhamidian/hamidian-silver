import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('keeps a postponed item across reload and puts only available quantity back at its reviewed price', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Covers the mobile cart lists.');
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/products/silver-ring');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'افزودن به سبد خرید' }).click();
  await page.getByRole('link', { name: 'مشاهده سبد خرید' }).click();
  await page.getByRole('button', { name: 'افزایش تعداد' }).click();
  await page.getByRole('button', { name: 'بعداً می‌خرم' }).click();
  await expect(page.getByText('سبد خرید شما خالی است')).toBeVisible();
  await page.reload();
  const lists = page.getByRole('region', { name: 'لیست‌های شما' });
  await expect(lists.getByText('۲ عدد')).toBeVisible();
  await lists.getByRole('button', { name: 'علاقه‌مندی‌ها' }).click();
  await expect(lists.getByRole('link', { name: 'مشاهدهٔ علاقه‌مندی‌ها' })).toHaveAttribute(
    'href',
    '/wishlist',
  );
  await lists.getByRole('button', { name: 'خرید بعدی' }).click();
  let currentStock = 0;
  await page.route('**/api/cart/review', async (route) => {
    const { items } = route.request().postDataJSON() as {
      items: { variantId: string; quantity: number; platingType: null }[];
    };
    await route.fulfill({
      json: {
        lines: items.map((item) => ({
          ...item,
          productName: 'انگشتر نقره حمیدیان',
          productSlug: 'silver-ring',
          variantLabel: 'سایز: ۵۲',
          unitSalePriceToman: 850_000,
          unitCompareAtPriceToman: null,
          unitPlatingPriceToman: 0,
          platingLeadTimeDays: 0,
          quantity: Math.min(item.quantity, currentStock),
          maxQuantity: currentStock,
        })),
      },
    });
  });
  const restore = lists.getByRole('button', { name: 'بازگرداندن به سبد' });
  await restore.click();
  await expect(lists.getByRole('status')).toContainText('فعلاً قابل خرید نیست');
  await expect(lists.getByText('۲ عدد')).toBeVisible();
  currentStock = 1;
  await restore.click();
  await expect(lists.getByRole('status')).toContainText('۱ عدد با قیمت روز به سبد برگشت');
  await expect(lists.getByText('۱ عدد', { exact: true })).toBeVisible();
  await expect(page.getByText('۸۵۰,۰۰۰ تومان').first()).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'ناوبری پایین فروشگاه' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
});
