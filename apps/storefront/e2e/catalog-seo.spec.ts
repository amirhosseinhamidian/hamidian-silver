import { expect, test } from '@playwright/test';
import { waitForClientHydration } from './support/accessibility';

test('links a published subcategory with its own introduction, canonical and breadcrumb schema', async ({
  page,
  request,
}) => {
  const childPath = '/categories/women-rings';
  await page.goto('/categories/rings');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
  const child = page.getByRole('navigation', { name: 'زیرمجموعه‌های انگشتر' }).getByRole('link', {
    name: /انگشتر زنانه/,
  });
  await expect(child).toHaveAttribute('href', childPath);
  const canonical = new URL(childPath, page.url()).href;
  await waitForClientHydration(page);
  await child.click();
  await expect(page).toHaveURL(canonical);
  await expect(page).toHaveTitle(/راهنمای انتخاب انگشتر زنانه نقره/);
  await expect(page.getByText(/پهنای حلقه و سایز مدلی/)).toBeVisible();
  await expect
    .poll(
      () =>
        page.evaluate(() => ({
          canonicals: Array.from(
            document.querySelectorAll<HTMLLinkElement>('link[rel="canonical"]'),
            ({ href }) => href,
          ),
          robots: Array.from(
            document.querySelectorAll<HTMLMetaElement>('meta[name="robots"]'),
            ({ content }) => content,
          ),
        })),
      { timeout: 15_000 },
    )
    .toEqual({ canonicals: [canonical], robots: ['index, follow'] });

  const schema = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((scripts) =>
      scripts
        .map((script) => JSON.parse(script.textContent ?? '{}'))
        .find((value) => value['@type'] === 'BreadcrumbList'),
    );
  expect(
    schema?.itemListElement?.map(({ item }: { item: string }) => new URL(item).pathname),
  ).toEqual(['/', '/categories', '/categories/rings', childPath]);

  const response = await request.get(childPath);
  expect(response.status()).toBe(200);
  const html = await response.text();
  const canonicals = [...html.matchAll(/<link rel="canonical" href="([^"]+)"/g)].map(
    ([, href]) => href,
  );
  expect(canonicals).toEqual([canonical]);
});

test('serves clean pagination and keeps parameter variants out of the index', async ({
  request,
}) => {
  const brand = await request.get('/brands/sample?page=2');
  expect(brand.status()).toBe(200);
  expect(await brand.text()).toContain(`<link rel="canonical" href="${brand.url()}"`);
  const cleanContent = await (await request.get('/categories/rings')).text();
  expect(cleanContent).toMatch(/<a\b[^>]*href="\/categories\/rings\?page=2"[^>]*>/);

  for (const query of ['sort=featured&page=2', 'page=2&page=2', 'page=2&availability=']) {
    const response = await request.get(`/categories/rings?${query}`);
    expect(response.status(), query).toBe(200);
    const html = await response.text();
    expect(html).toContain('<meta name="robots" content="noindex, follow"');
    expect(html).toContain(
      `<link rel="canonical" href="${new URL('/categories/rings', response.url()).href}"`,
    );
  }
  const filtered = await (await request.get('/categories/rings?sort=featured')).text();
  const nextLink = filtered.match(
    /<a\b[^>]*href="\/categories\/rings\?sort=featured&amp;page=2"[^>]*>/,
  );
  expect(nextLink?.[0]).toContain('rel="nofollow"');

  const missing = await request.get('/products?sort=featured&page=1001');
  expect([200, 404]).toContain(missing.status());
  const missingHtml = await missing.text();
  if (missing.status() === 200) expect(missingHtml).toContain('NEXT_HTTP_ERROR_FALLBACK;404');
  expect(missingHtml).toMatch(/<meta name="robots" content="noindex\b/);
  expect(missingHtml).not.toContain('<link rel="canonical"');

  const malformedApiPage = await request.get('/api/catalog/facets?page=1&page=2');
  expect(malformedApiPage.status()).toBe(400);
  expect(malformedApiPage.headers()['x-robots-tag']).toBe('noindex, nofollow');
});

test('keeps published out-of-stock products and clean collections discoverable', async ({
  request,
}) => {
  const soldOut = await request.get('/products/sold-out-ring');
  expect(soldOut.status()).toBe(200);
  const html = await soldOut.text();
  expect(html).toContain(`<link rel="canonical" href="${soldOut.url()}"`);
  expect(html).toContain('<meta name="robots" content="index, follow"');
  expect(html).toContain('"availability":"https://schema.org/OutOfStock"');

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  const locations = [...(await sitemap.text()).matchAll(/<loc>([^<]+)<\/loc>/g)].map(
    ([, url]) => new URL(url),
  );
  expect(locations.map(({ pathname }) => pathname)).toEqual(
    expect.arrayContaining([
      '/categories/rings',
      '/categories/women-rings',
      '/brands/sample',
      '/products/sold-out-ring',
    ]),
  );
  expect(locations.every(({ search }) => search === '')).toBe(true);
  expect(locations.some(({ pathname }) => pathname === '/products/silver-ring')).toBe(false);
  expect(locations.some(({ pathname }) => pathname.includes('retired-watch'))).toBe(false);

  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(await robots.text()).toContain(`Sitemap: ${sitemap.url()}`);
});

test('serves a legacy category redirect in one HTTP hop', async ({ request }) => {
  const legacy = await request.get('/categories/rings-legacy', { maxRedirects: 0 });
  expect(legacy.status()).toBe(308);
  expect(legacy.headers()['location']).toBe('/categories/rings');

  const destination = await request.get('/categories/rings', { maxRedirects: 0 });
  expect(destination.status()).toBe(200);
  expect(await destination.text()).toContain(`<link rel="canonical" href="${destination.url()}"`);
});

test('resolves previous product URLs to one live canonical with matching JSON-LD and sitemap', async ({
  request,
}) => {
  for (const previous of ['sold-out-ring-legacy', 'sold-out-ring-revised']) {
    const alias = await request.get(`/products/${previous}`, { maxRedirects: 0 });
    expect(alias.status()).toBe(308);
    expect(alias.headers()['location']).toBe('/products/sold-out-ring');
  }
  const destination = await request.get('/products/sold-out-ring', { maxRedirects: 0 });
  expect(destination.status()).toBe(200);
  const body = await destination.text();
  expect(body).toContain(`<link rel="canonical" href="${destination.url()}"`);
  expect(body).toContain(`"url":"${destination.url()}"`);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`<loc>${destination.url()}</loc>`);
  expect(sitemap).not.toContain('sold-out-ring-legacy');
  expect(sitemap).not.toContain('sold-out-ring-revised');
});
