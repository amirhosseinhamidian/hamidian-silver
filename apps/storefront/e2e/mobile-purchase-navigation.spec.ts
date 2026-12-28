import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('adapts the product bar and updates only the selected size in the cart', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Checks the mobile purchase bar.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto('/products/sized-ring');
  await waitForClientHydration(page);

  const bar = page.locator('[data-product-buy-bar]');
  const add = bar.getByRole('button', { name: 'افزودن به سبد خرید' });
  const guide = page.locator('summary').filter({ hasText: 'راهنمای انتخاب سایز' });
  const sizes = page.getByRole('group', { name: 'اندازه انگشتر' });
  const size52 = sizes.getByRole('radio', { name: '۵۲' });
  const size54 = sizes.getByRole('radio', { name: '۵۴' });
  const selectSize = async (label: string) => {
    const option = sizes.getByText(label, { exact: true });
    await option.evaluate((element) =>
      element.scrollIntoView({ block: 'center', behavior: 'instant' }),
    );
    await option.click();
  };
  const plus = bar.getByRole('button', { name: 'افزودن یک عدد' });
  const remove = bar.getByRole('button', { name: 'حذف این قلم از سبد خرید' });
  const cart = bar.getByRole('link', { name: 'مشاهده سبد خرید' });

  await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-size', '22px');
  await expect(page.locator('link[rel=canonical]')).toHaveCount(1);
  await expect(bar).toHaveAttribute('data-state', 'expanded');
  await expect(page.getByRole('navigation', { name: 'ناوبری پایین فروشگاه' })).toHaveCount(0);
  await add.click();
  await expect(size52).toBeFocused();
  await expect(sizes.getByText('لطفاً سایز را انتخاب کنید.')).toBeVisible();
  await selectSize('۵۲');

  await guide.click();
  await expect(
    page.getByRole('table', { name: 'جدول تبدیل قطر داخلی به سایز استاندارد انگشتر' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'طول گردنبند' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'مشاهده راهنمای کامل سایزها' })).toHaveAttribute(
    'href',
    '/size-guide',
  );
  await expect(page).toHaveURL(/\/products\/sized-ring$/);
  await expectNoHorizontalOverflow(page);
  await guide.click();
  await expect(size52).toBeChecked();
  await add.click();
  await expect(bar.getByText('۱ عدد در سبد خرید')).toBeVisible();
  const plusBox = (await plus.boundingBox())!;
  const cartBox = (await cart.boundingBox())!;
  const removeBox = (await remove.boundingBox())!;
  expect(removeBox.x).toBeLessThan(cartBox.x);
  expect(plusBox.x).toBeGreaterThan(cartBox.x);
  expect(plusBox.width).toBe(removeBox.width);
  expect(plusBox.height).toBe(cartBox.height);
  expect(plusBox.width).toBeGreaterThanOrEqual(44);

  await plus.press('Enter');
  await plus.press('Enter');
  await plus.press('Enter');
  await expect(bar.getByText('۳ عدد در سبد خرید')).toBeVisible();
  await expect(bar.getByRole('status')).toContainText('سقف موجودی');

  await selectSize('۵۴');
  await expect(size54).toBeChecked();
  await add.click();
  await expect(bar.getByText('۱ عدد در سبد خرید')).toBeVisible();
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(bar).toHaveAttribute('data-state', 'collapsed');
  await expect(bar.getByRole('link', { name: '۱ عدد در سبد خرید' })).toHaveAttribute(
    'href',
    '/cart',
  );
  await expect(plus).toHaveCount(0);
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(bar).toHaveAttribute('data-state', 'expanded');

  await remove.click();
  await expect(add).toBeVisible();
  await expect(bar.getByRole('status')).toHaveText('این قلم از سبد خرید حذف شد.');
  await selectSize('۵۲');
  await expect(bar.getByText('۳ عدد در سبد خرید')).toBeVisible();
});

test('connects the five destinations and runs an empty-input search suggestion', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Checks mobile navigation.');
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto('/products');
  await waitForClientHydration(page);

  const nav = page.getByRole('navigation', { name: 'ناوبری پایین فروشگاه' });
  const items = nav.getByRole('link');
  await expect(items).toHaveCount(5);
  for (const [index, href] of ['/', '/products', '/gift-finder', '/cart', '/account'].entries()) {
    await expect(items.nth(index)).toHaveAttribute('href', href);
  }
  expect((await items.first().boundingBox())!.x).toBeGreaterThan(
    (await items.last().boundingBox())!.x,
  );
  await expect(nav.getByRole('link', { name: 'فروشگاه' })).toHaveAttribute('aria-current', 'page');
  const header = page.getByRole('banner');
  await expect(header.getByRole('link', { name: /^سبد خرید/ })).toHaveCount(0);
  await expect(header.getByRole('button', { name: 'ورود یا ثبت‌نام' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);

  await page.getByRole('button', { name: 'جستجو در محصولات' }).click();
  const dialog = page.getByRole('dialog', { name: 'جستجو در محصولات' });
  await expect(nav).toBeHidden();
  await expect(dialog.getByRole('heading', { name: 'جست‌وجوهای پرطرفدار' })).toBeVisible();
  await expect(dialog.getByRole('heading', { name: 'جست‌وجوهای پیشنهادی' })).toBeVisible();
  const search = dialog.getByRole('combobox');
  await search.fill('الف');
  await expect(dialog.getByRole('heading', { name: 'جست‌وجوهای پرطرفدار' })).toHaveCount(0);
  await search.fill('');
  await dialog.getByRole('link', { name: 'انگشتر', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect.poll(() => new URL(page.url()).searchParams.get('q')).toBe('انگشتر');
  await expect(nav).toBeVisible();
  await nav.getByRole('link', { name: 'سبد خرید' }).click();
  await expect(page).toHaveURL(/\/cart$/);
  await expect(nav).toHaveCount(0);
  await expect(header.getByRole('link', { name: /^سبد خرید/ })).toBeVisible();
});
