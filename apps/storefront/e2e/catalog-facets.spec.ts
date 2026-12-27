import { expect, test } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

test('scopes dimensions to category and edits price locally in RTL', async ({ page }, testInfo) => {
  const size = '52000000-0000-4000-8000-000000000001';
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  await page.goto(`/products?size=${size}&length=185&sort=price-asc`);
  await waitForClientHydration(page);
  await expect(page).toHaveURL(/\/products\?sort=price-asc$/);
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  const filterButton = page.getByRole('button', { name: /^فیلتر(?:\s|$)/ });
  const panel = desktop
    ? page.getByRole('complementary', { name: 'فیلتر محصولات' })
    : page.getByRole('dialog', { name: 'فیلتر محصولات' });
  if (!desktop) await filterButton.click();
  await expect(panel.getByRole('group', { name: 'سایز' })).toHaveCount(0);

  await panel.getByRole('checkbox', { name: /^انگشتر\s*،/ }).check();
  const sizeOption = panel.getByRole('checkbox', { name: /۵۲.*محصول/ });
  await expect(sizeOption).toBeVisible();
  await sizeOption.check();
  await expect(page).toHaveURL(/\/products\?sort=price-asc$/);

  const price = panel.getByRole('group', { name: 'قیمت (تومان)' });
  const upper = price.getByRole('slider', { name: /حداکثر/ });
  const max = price.getByRole('textbox', { name: /حداکثر/ });
  await upper.scrollIntoViewIfNeeded();
  const rect = await upper.boundingBox();
  expect(rect).not.toBeNull();
  const x = rect!.x + 14;
  const y = rect!.y + rect!.height / 2;
  let requests = 0;
  page.on('request', (request) => {
    if (new URL(request.url()).pathname === '/api/catalog/facets') requests++;
  });
  if (testInfo.project.name === 'Mobile Chrome') {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
    await cdp.send('Input.dispatchTouchEvent', {
      type: 'touchMove',
      touchPoints: [{ x: x + rect!.width / 3, y }],
    });
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await cdp.detach();
  } else {
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + rect!.width / 3, y, { steps: 4 });
    await page.mouse.up();
  }
  await expect(max).not.toHaveValue('');
  await upper.focus();
  await page.keyboard.press('End');
  await expect(max).toHaveValue('۱٬۲۰۰٬۰۰۰');
  await expect(price.getByRole('textbox', { name: /حداقل/ })).toHaveCSS('font-weight', '700');
  expect(requests).toBe(0);
  await expect(page).toHaveURL(/\/products\?sort=price-asc$/);
  await price.getByRole('button', { name: 'پاک کردن بازهٔ قیمت' }).click();
  await expect(max).toHaveValue('');
  await expectNoHorizontalOverflow(page);
  await price.screenshot({
    path: testInfo.outputPath('catalog-price-filter.png'),
    animations: 'disabled',
  });

  await panel.getByRole('button', { name: 'اعمال فیلترها' }).click();
  await expect(page).toHaveURL(new RegExp(`category=rings&size=${size}&sort=price-asc`));
  await expect(page.getByRole('button', { name: 'حذف فیلتر ۵۲' })).toBeVisible();
  await page.getByRole('button', { name: 'حذف فیلتر انگشتر', exact: true }).click();
  await expect(page).toHaveURL(/\/products\?sort=price-asc$/);
  await expect(page.getByRole('button', { name: 'حذف فیلتر ۵۲' })).toHaveCount(0);
  await page.goto('/categories/rings');
  if (!desktop) await filterButton.click();
  await expect(panel.getByRole('checkbox', { name: /۵۲.*محصول/ })).toBeVisible();
});

test('applies multiple facets, preserves sort and restores results with browser history', async ({
  page,
}) => {
  await page.goto('/products');
  await waitForClientHydration(page);
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
  const filterButton = page.getByRole('button', { name: /^فیلتر(?:\s|$)/ });
  const sheet = page.getByRole('dialog', { name: 'فیلتر محصولات' });
  const controls = desktop ? page.getByRole('complementary', { name: 'فیلتر محصولات' }) : sheet;

  if (!desktop) {
    await filterButton.click();
    await expect(sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await expect(filterButton).toBeFocused();
    await filterButton.click();
  }
  await controls.getByRole('checkbox', { name: /برند نمونه/ }).check();
  await controls.getByRole('checkbox', { name: /آتلیه/ }).check();
  await controls.getByRole('textbox', { name: /حداکثر قیمت/ }).fill('۹۰۰٬۰۰۰');
  await controls.getByRole('button', { name: 'اعمال فیلترها' }).click();
  await expect(page.getByTestId('catalog-result-count')).toHaveText('۱ محصول');
  expect(new URL(page.url()).searchParams.getAll('brand').sort()).toEqual(['atelier', 'sample']);
  expect(new URL(page.url()).searchParams.get('maxPriceToman')).toBe('900000');
  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', level: 2 })).toBeVisible();
  await expect(page.getByRole('button', { name: 'حذف فیلتر آتلیه' })).toBeVisible();
  // Validate the document crawlers receive for the URL reached by client navigation.
  const filteredDocument = await page.request.get(page.url());
  expect(filteredDocument.ok()).toBe(true);
  const html = await filteredDocument.text();
  expect(html).toContain('<meta name="robots" content="noindex, follow"');
  expect(html).not.toContain('<meta name="robots" content="index, follow"');
  expect(html).toContain(
    `<link rel="canonical" href="${new URL('/products', filteredDocument.url()).href}"`,
  );

  const sort = page.getByRole('combobox', { name: 'مرتب‌سازی محصولات' });
  await sort.click();
  await page.getByRole('option', { name: 'کمترین قیمت' }).click();
  await expect(page).toHaveURL(/sort=price-asc/);
  await expect(sort).toHaveText('کمترین قیمت عادی');
  await page.goBack();
  await expect(page).not.toHaveURL(/sort=/);
  await expect(sort).toHaveText('جدیدترین‌ها');
  await expect(page.getByRole('button', { name: 'حذف فیلتر آتلیه' })).toBeVisible();
  await page.getByRole('button', { name: 'پاک کردن همه فیلترها' }).click();
  await expect(page).toHaveURL(/\/products$/);
  await expect(page.getByRole('region', { name: 'فیلترهای فعال' })).toHaveCount(0);
  await page.goBack();
  await expect(page.getByTestId('catalog-result-count')).toHaveText('۱ محصول');
  await page.goForward();
  await expect(page).toHaveURL(/\/products$/);
  await expectNoHorizontalOverflow(page);
});

test('retains the collection path and explains empty or unavailable results', async ({ page }) => {
  await page.goto('/categories/rings?availability=out-of-stock');
  await waitForClientHydration(page);
  await expect(page.getByTestId('catalog-result-count')).toHaveText('۱ محصول');
  await expect(page.getByRole('heading', { name: 'انگشتر ناموجود نمونه' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'مشاهده محصول', exact: true })).toBeVisible();
  await page.goto('/categories/rings?q=unknown-fixture');
  await waitForClientHydration(page);
  await expect(page.getByRole('heading', { name: 'محصولی پیدا نشد' })).toBeVisible();
  await page.getByRole('button', { name: 'بازگشت به فهرست محصولات' }).click();
  await expect(page).toHaveURL(/\/categories\/rings$/);
  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', level: 2 })).toBeVisible();
  await expectNoHorizontalOverflow(page);
});

test('clarifies when best-selling sort falls back and preserves the collection canonical', async ({
  page,
}) => {
  await page.goto('/categories/rings');
  await waitForClientHydration(page);
  await page.getByRole('combobox', { name: 'مرتب‌سازی محصولات' }).click();
  await page.getByRole('option', { name: 'پرفروش‌ها', exact: true }).click();
  await expect(page).toHaveURL(/\/categories\/rings\?sort=best-selling$/);
  await expect(
    page.getByRole('status').filter({ hasText: 'فروش تأییدشده کافی نیست' }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', level: 2 })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/categories\/rings$/,
  );
});
