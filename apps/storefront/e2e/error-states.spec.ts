import { expect, test } from '@playwright/test';

const mockApiOrigin = 'http://127.0.0.1:4311';

test.beforeEach(async ({ request }) => {
  expect((await request.post(`${mockApiOrigin}/__e2e/reset`)).ok()).toBeTruthy();
});

test.afterEach(async ({ request }) => {
  expect((await request.post(`${mockApiOrigin}/__e2e/reset`)).ok()).toBeTruthy();
});

test('an unknown URL uses the storefront 404 page', async ({ page }) => {
  const unknown = await page.goto('/a-route-that-does-not-exist');
  expect(unknown?.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'صفحه موردنظر پیدا نشد' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'مشاهده محصولات' })).toBeVisible();
});

for (const { path, heading } of [
  { path: '/products/deleted-silver-ring', heading: 'این محصول پیدا نشد' },
  { path: '/products/retired-watch', heading: 'این محصول پیدا نشد' },
  { path: '/categories/retired-watches', heading: 'دسته‌بندی پیدا نشد' },
  { path: '/brands/retired-watch-brand', heading: 'برند پیدا نشد' },
]) {
  test(`${path} returns HTTP 404 and its storefront error page`, async ({ page, request }) => {
    const response = await request.get(path, { maxRedirects: 0 });
    expect(response.status()).toBe(404);
    expect(response.headers()['location']).toBeUndefined();
    expect(await response.text()).not.toContain('<link rel="canonical"');

    const pageResponse = await page.goto(path);
    expect(pageResponse?.status()).toBe(404);
    await expect(page.getByRole('heading', { name: heading })).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);
  });
}

test('missing media uses the local placeholder without hiding the product', async ({ page }) => {
  const imageUrl = `${mockApiOrigin}/media/silver-ring.png`;
  await page.route(
    (url) =>
      url.href === imageUrl ||
      (url.pathname === '/_next/image' && url.searchParams.get('url') === imageUrl),
    (route) => route.fulfill({ status: 404 }),
  );
  await page.goto('/products/silver-ring');

  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان' })).toBeVisible();
  const placeholder = page.locator(
    'section[aria-label="رسانه محصول"] img[src="/images/image-unavailable.svg"]:visible',
  );
  await expect(placeholder).toBeVisible();
  await expect
    .poll(() => placeholder.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
});

test('an unverified gateway callback never claims payment was successful or failed', async ({
  page,
}) => {
  await page.goto('/payment/result?status=success&orderId=unknown-order');
  await expect(page.getByRole('heading', { name: 'نتیجه پرداخت در حال بررسی است' })).toBeVisible();
  await expect(page.getByText(/پرداخت را تکرار نکنید/)).toBeVisible();
});

test('a storefront failure during an API outage shows a recovery page without leaking errors', async ({
  page,
  request,
}) => {
  expect(
    (
      await request.post(`${mockApiOrigin}/__e2e/api-unavailable`, { data: { enabled: true } })
    ).ok(),
  ).toBeTruthy();

  const response = await page.goto('/products/silver-ring');
  expect(response?.status()).toBe(503);
  await expect(page.getByRole('heading', { name: 'به‌زودی بازمی‌گردیم' })).toBeVisible();
  await expect(page.getByText('Mock API is unavailable.')).toHaveCount(0);
});
