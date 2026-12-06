import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('finds available gifts within budget and preserves preferences when editing', async ({
  page,
}) => {
  await page.goto('/gift-finder?collection=nowruz');
  await waitForClientHydration(page);
  await expect(page.getByRole('heading', { name: 'راهنمای انتخاب هدیه' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/gift-finder$/);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex.*follow/,
  );
  await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ نوروز' })).toHaveAttribute(
    'href',
    '/campaigns/nowruz',
  );
  const occasion = page.getByRole('combobox', { name: 'مناسبت', exact: true });
  const recipient = page.getByRole('combobox', { name: 'هدیه برای چه کسی است؟', exact: true });
  const style = page.getByRole('combobox', { name: 'سبک', exact: true });
  const category = page.getByRole('combobox', { name: 'نوع محصول', exact: true });
  await occasion.click();
  await expect(page.getByRole('option', { name: 'فارغ‌التحصیلی', exact: true })).toBeVisible();
  await page.getByRole('option', { name: 'تولد', exact: true }).click();
  await recipient.click();
  await page.getByRole('option', { name: 'بانوان', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه' }).click();
  await expect(page.getByRole('heading', { name: 'بودجه', exact: true })).toBeFocused();
  await expect(page.getByRole('button', { name: 'تا یک میلیون تومان' })).toBeVisible();
  await page.getByLabel(/حداکثر بودجه/).fill('۰');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'بودجه را به تومان' })).toBeVisible();
  await page.getByLabel(/حداکثر بودجه/).fill('۶۰۰٬۰۰۰');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await style.click();
  await page.getByRole('option', { name: 'مینیمال', exact: true }).click();
  await category.click();
  await page.getByRole('option', { name: 'انگشتر', exact: true }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'کمترین قیمتِ موجود' })).toContainText(
    /۸۰۰.۰۰۰ تومان/,
  );
  await page.getByRole('button', { name: 'افزایش بودجه' }).click();
  await expect(page.getByLabel(/حداکثر بودجه/)).toHaveValue('800000');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await expect(style).toHaveText('مینیمال');
  await expect(category).toHaveText('انگشتر');
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  const products = page.getByRole('list', { name: 'محصولات پیشنهادی' });
  await expect(products.getByRole('listitem')).toHaveCount(1);
  await expect(products.getByText(/واریانت موجود در بودجه از ۸۰۰.۰۰۰ تومان/)).toBeVisible();
  await expect(products.getByRole('link', { name: 'مشاهده و خرید' })).toHaveAttribute(
    'href',
    /^\/products\/silver-ring\?giftVariant=[a-f0-9-]+$/,
  );
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'تغییر ترجیحات' }).click();
  await expect(occasion).toHaveText('تولد');
  await expect(recipient).toHaveText('بانوان');
  await expect(products).toHaveCount(0);
});

test('allows submitting without a budget and follows the exact gift variant link', async ({
  page,
}) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await page.getByRole('link', { name: 'مشاهده و خرید' }).click();
  await expect(page).toHaveURL(/\/products\/silver-ring\?giftVariant=/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/products\/silver-ring$/,
  );
  await expect(page.getByRole('heading', { name: 'انتخاب و خرید' })).toBeVisible();
  await expect(page.getByText('تنوع پیشنهادی در حال حاضر قابل خرید نیست.')).toHaveCount(0);
});

test('keeps the gift finder available for an archived collection', async ({ page }) => {
  await page.goto('/gift-finder?collection=archived-nowruz');
  await expect(page.getByRole('heading', { name: 'راهنمای انتخاب هدیه' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ آزمایشی' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ادامه' })).toBeEnabled();
});

test('increases only the upper bound after the customer accepts the suggested budget', async ({
  page,
}) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: '۶۰۰ تا ۷۰۰ هزار تومان' }).click();
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await page.getByRole('button', { name: 'افزایش بودجه' }).click();
  await expect(page.getByText('حداقل بودجهٔ انتخابی', { exact: false })).toBeVisible();
  await page.getByRole('button', { name: 'ادامه' }).click();
  const search = page.waitForRequest(
    (request) => request.url().endsWith('/api/catalog/gift-finder') && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  expect((await search).postDataJSON()).toMatchObject({ minBudget: 600_000, budget: 800_000 });
  await expect(page.getByRole('list', { name: 'محصولات پیشنهادی' })).toBeVisible();
});
