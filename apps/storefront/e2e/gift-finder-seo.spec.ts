import { expect, test } from '@playwright/test';
import { createProxyServer } from 'next/experimental/testmode/proxy';

const path = '/gift-finder';
const mockGiftControl = 'http://127.0.0.1:4311/__e2e/homepage-gift';
const giftSettingsUrl = 'http://127.0.0.1:4311/api/v1/site-settings/public/gift-finder';
const recommendations = '/api/catalog/gift-finder';

test('serves gift guidance, breadcrumb and catalog links as HTML', async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  let settingsReads = 0;
  const proxy = await createProxyServer({
    onFetch: (_testData, upstream) => {
      if (upstream.method === 'GET' && upstream.url === giftSettingsUrl) settingsReads++;
      return 'continue';
    },
  });
  let html: string;
  try {
    const [source, concurrent] = await Promise.all([
      proxy.fetchWith(new URL(path, baseURL), { headers: { 'user-agent': 'Twitterbot/1.0' } }),
      request.get(`${path}?gift_source=catalog`),
    ]);
    expect(source.status).toBe(200);
    expect(concurrent.status()).toBe(200);
    html = await source.text();
    expect(settingsReads).toBe(1);
  } finally {
    proxy.close();
  }
  expect(html).toMatch(/<h1[^>]*>راهنمای انتخاب هدیه نقره<\/h1>/);
  expect(html).toContain('گیرنده و مناسبت را مشخص کنید');
  expect(html).toMatch(/<a[^>]+href="\/categories\/rings"/);
  const head = html.slice(0, html.indexOf('</head>'));
  expect(head).toMatch(/<meta name="robots" content="index, follow"/);
  expect(head).toMatch(/<link rel="canonical" href="[^"]+\/gift-finder"/);

  const response = await page.goto(path, { waitUntil: 'domcontentloaded' });
  expect(response?.status()).toBe(200);
  await expect(page).toHaveTitle(/راهنمای انتخاب هدیه نقره/);
  await expect(page.locator('meta[name="description"]').first()).toHaveAttribute(
    'content',
    /زیورآلات نقرهٔ موجود/,
  );
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { level: 1 })).toHaveText('راهنمای انتخاب هدیه نقره');
  await expect(main.getByText(/گیرنده و مناسبت را مشخص کنید/)).toBeVisible();
  await expect(main.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' })).toBeVisible();
  const breadcrumb = main.getByRole('navigation', { name: 'مسیر صفحه' });
  await expect(breadcrumb.getByRole('link', { name: 'خانه' })).toHaveAttribute('href', '/');
  await expect(breadcrumb.locator('[aria-current="page"]')).toHaveText('راهنمای انتخاب هدیه نقره');
  const schemas = await main
    .locator('script[type="application/ld+json"]')
    .evaluateAll((scripts) => scripts.map((script) => JSON.parse(script.textContent ?? '{}')));
  const breadcrumbSchema = schemas.find((schema) => schema['@type'] === 'BreadcrumbList');
  expect(
    breadcrumbSchema.itemListElement.map(({ item }: { item: string }) => new URL(item).pathname),
  ).toEqual(['/', path]);

  const catalog = main.getByRole('navigation', { name: 'مرور محصولات و دسته‌ها' });
  await expect(catalog.getByRole('link', { name: 'مشاهده محصولات فروشگاه' })).toHaveAttribute(
    'href',
    '/products',
  );
  await expect(catalog.getByRole('link', { name: 'انگشتر', exact: true })).toHaveAttribute(
    'href',
    '/categories/rings',
  );
  expect((await request.get('/categories/rings')).status()).toBe(200);
  const robots = await request.get('/robots.txt');
  expect(robots.ok()).toBe(true);
  const robotsText = await robots.text();
  expect(robotsText).not.toMatch(/^Disallow:\s*\/gift-finder/m);
  expect(robotsText).toMatch(/^Disallow:\s*\/api\//m);
  expect(robotsText).toMatch(/^Sitemap:\s*.+\/sitemap.xml$/m);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({
    path: testInfo.outputPath('gift-finder-seo.png'),
    style: 'nextjs-portal { display: none; }',
  });
});

test('indexes only the clean gift finder URL and lists it once in the sitemap', async ({
  page,
  request,
}) => {
  expect((await page.goto(path, { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
  const canonical = new URL(path, page.url()).href;
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'index, follow',
  );

  for (const suffix of [
    '?preset=mother',
    '?preset=mother&preset=invalid',
    '?collection=nowruz',
    '?gift_source=homepage&preset=mother',
    '?unknown=1',
    '?unknown=',
  ]) {
    expect((await page.goto(`${path}${suffix}`, { waitUntil: 'domcontentloaded' }))?.status()).toBe(
      200,
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', canonical);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      'noindex, follow',
    );
  }
  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.ok()).toBe(true);
  const locations = Array.from(
    (await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g),
    ([, loc]) => loc,
  );
  expect(locations.filter((url) => url?.includes(path))).toEqual([canonical]);
});

test('keeps recommendation responses private to the request and excludes the disabled guide', async ({
  page,
  request,
}) => {
  const success = await request.post(recommendations, { data: { occasion: 'birthday' } });
  expect(success.status()).toBe(200);
  expect(success.headers()).toMatchObject({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow',
  });
  const invalid = await request.post(recommendations, { data: { extra: true } });
  expect(invalid.status()).toBe(400);
  expect(invalid.headers()).toMatchObject({
    'cache-control': 'no-store',
    'x-robots-tag': 'noindex, nofollow',
  });

  try {
    await request.post(mockGiftControl, { data: { disabled: true } });
    expect((await page.goto(path, { waitUntil: 'domcontentloaded' }))?.status()).toBe(200);
    await expect(page.getByText('راهنمای انتخاب هدیه در حال حاضر در دسترس نیست.')).toBeVisible();
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      'noindex, follow',
    );
    await expect(page.getByRole('button', { name: 'ادامه', exact: true })).toHaveCount(0);
    expect(await (await request.get('/sitemap.xml')).text()).not.toContain(path);
    const disabled = await request.post(recommendations, { data: { occasion: 'birthday' } });
    expect(disabled.status()).toBe(404);
    expect(disabled.headers()).toMatchObject({
      'cache-control': 'no-store',
      'x-robots-tag': 'noindex, nofollow',
    });
  } finally {
    await request.post(mockGiftControl, { data: {} });
  }
});
