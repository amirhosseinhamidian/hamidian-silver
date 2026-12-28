import { expect, test, type Locator } from '@playwright/test';
import { waitForClientHydration } from './support/accessibility';

const mockApi = 'http://127.0.0.1:4311';

function currentImagePath(image: Locator) {
  return image.evaluate((img: HTMLImageElement) => {
    if (!img.currentSrc) return '';
    const current = new URL(img.currentSrc);
    const original = current.searchParams.get('url');
    return original ? new URL(original, current).pathname : current.pathname;
  });
}

test('shows the festival menu and optional deadline and hides the placements when paused', async ({
  page,
  request,
}, testInfo) => {
  const fixture = `${mockApi}/__e2e/festival-header`;
  expect((await request.post(fixture, { data: { state: 'active' } })).ok()).toBe(true);
  try {
    await page.clock.install();
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/campaigns/festival-nowruz');
    const notice = page.getByRole('complementary', { name: 'جشنوارهٔ آزمایشی' });
    await expect(notice.getByText('پیشنهاد ویژهٔ جشنواره')).toBeVisible();
    const timer = notice.locator('[aria-label="شمارش معکوس"]');
    await expect(timer.getByText('۰۲ ساعت')).toBeVisible();
    await expect(notice.getByRole('link', { name: 'دیدن پیشنهادها' })).toHaveAttribute(
      'href',
      '/products',
    );
    await expect(notice).toHaveCSS('background-color', 'rgb(32, 22, 46)');
    await expect(notice.getByText('پیشنهاد ویژهٔ جشنواره').locator('..')).toHaveCSS(
      'background-color',
      'rgba(0, 0, 0, 0)',
    );

    await waitForClientHydration(page);
    const mobileMenu = page.getByRole('button', { name: 'باز کردن منوی موبایل' });
    const mobile = await mobileMenu.isVisible();
    if (mobile) await mobileMenu.click();
    const navigation = page.getByRole('navigation', {
      name: mobile ? 'منوی موبایل' : 'پیمایش اصلی',
    });
    await expect(navigation).toHaveCSS('direction', 'rtl');
    const link = navigation.getByRole('link', { name: 'پیشنهاد نوروز', exact: true });
    await expect(link).toHaveAttribute('href', '/campaigns/festival-nowruz');
    await expect(link).toHaveCSS('animation-name', 'none');
    await page.screenshot({
      path: testInfo.outputPath('festival-menu-and-announcement.png'),
      animations: 'disabled',
    });
    if (mobile) await page.getByRole('button', { name: 'بستن منوی موبایل' }).click();

    expect(
      (await request.post(fixture, { data: { state: 'active', showCountdown: false } })).ok(),
    ).toBe(true);
    await page.reload();
    await expect(notice).toBeVisible();
    await expect(timer).toHaveCount(0);
    await waitForClientHydration(page);

    expect((await request.post(fixture, { data: { state: 'paused' } })).ok()).toBe(true);
    await page.clock.fastForward(31_000);
    await expect(notice).toHaveCount(0);
    if (mobile) await mobileMenu.click();
    await expect(link).toHaveCount(0);
  } finally {
    await request.post(fixture, { data: {} });
  }
});

test('refreshes the landing and its header placements together when the festival ends', async ({
  page,
  request,
}) => {
  const fixture = `${mockApi}/__e2e/festival-header`;
  const time = new Date();
  const endsAt = new Date(+time + 120_000).toISOString();
  expect(
    (await request.post(fixture, { data: { state: 'active', sameFestival: true, endsAt } })).ok(),
  ).toBe(true);
  try {
    await page.clock.install({ time });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.goto('/campaigns/festival-nowruz');
    await waitForClientHydration(page);
    const notice = page.getByRole('complementary', { name: 'جشنوارهٔ آزمایشی' });
    await expect(notice.getByText('پیشنهاد ویژهٔ جشنواره')).toBeVisible();
    await expect(
      page.locator('#festival-section-countdown [aria-label="شمارش معکوس"]'),
    ).toBeVisible();
    const refreshes: string[] = [];
    page.on('request', (pending) => {
      const { pathname, searchParams } = new URL(pending.url());
      const headers = pending.headers();
      if (
        pathname === '/campaigns/festival-nowruz' &&
        searchParams.has('_rsc') &&
        !headers['next-router-prefetch'] &&
        !headers['next-router-segment-prefetch']
      ) {
        refreshes.push(pending.url());
      }
    });

    expect(
      (await request.post(fixture, { data: { state: 'ended', sameFestival: true, endsAt } })).ok(),
    ).toBe(true);
    await page.clock.fastForward(121_000);
    await page.clock.runFor(250);
    await expect(notice).toHaveCount(0);
    await expect(
      page.locator('#festival-section-countdown [aria-label="شمارش معکوس"]'),
    ).toHaveCount(0);
    await expect(page.getByText('این نوبت جشنواره به پایان رسیده است.')).toBeVisible();
    await expect(
      page.getByRole('link', { name: 'مشاهدهٔ محصولات فروشگاه', exact: true }),
    ).toHaveAttribute('href', '/products');
    await expect.poll(() => refreshes.length).toBe(1);
    await page.clock.runFor(500);
    expect(refreshes).toHaveLength(1);
  } finally {
    await request.post(fixture, { data: {} });
  }
});

test('shows the collection without horizontal overflow and normalizes campaign URLs', async ({
  page,
  baseURL,
}) => {
  await page.goto('/campaigns/nowruz?utm_source=newsletter');
  await expect(page.getByRole('heading', { name: 'مجموعهٔ نوروز', level: 1 })).toBeVisible();
  await expect(page.getByRole('link', { name: 'دیدن محصولات مجموعه' })).toHaveAttribute(
    'href',
    '#campaign-products',
  );
  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان' })).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'index, follow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/campaigns/nowruz`,
  );
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    ),
  ).toBeLessThanOrEqual(1);

  await page.getByRole('link', { name: 'صفحهٔ بعد' }).click();
  await expect(page.getByRole('heading', { name: 'زنجیر نقره آتنا' })).toBeVisible();
  await expect(page).toHaveURL(`${baseURL}/campaigns/nowruz?page=2`);
  // Verify the metadata crawlers receive for the URL reached by the client navigation.
  await page.reload();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'noindex, follow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/campaigns/nowruz?page=2`,
  );

  await page.goto('/campaigns/nowruz?minPriceToman=10');
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'noindex, follow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/campaigns/nowruz`,
  );
});

test('moves festival aliases with HTTP 301 and exposes only the reviewed edition to indexing', async ({
  page,
  request,
  baseURL,
}) => {
  for (const slug of ['spring-2025', 'spring-old']) {
    const move = await request.get(`/campaigns/${slug}?utm_source=email&utm_id=spring&id=private`, {
      maxRedirects: 0,
    });
    expect(move.status()).toBe(301);
    const finalUrl = new URL(move.headers().location, baseURL).href;
    expect(finalUrl).toBe(`${baseURL}/campaigns/approved-spring?utm_source=email&utm_id=spring`);
    const final = await request.get(finalUrl, { maxRedirects: 0 });
    expect(final.status()).toBe(200);
  }
  await page.goto('/campaigns/approved-spring?utm_id=spring');
  await expect(page).toHaveTitle(/مجموعهٔ بهار نقره/);
  await expect(page.locator('meta[name="description"]')).toHaveAttribute(
    'content',
    'معرفی مجموعهٔ اختصاصی بهار',
  );
  await expect(page.locator('meta[property="og:image"]')).toHaveAttribute(
    'content',
    /gift-intro-desktop.png$/,
  );
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'index, follow');
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/campaigns/approved-spring`,
  );
  const schema = await page
    .locator('script[type="application/ld+json"]')
    .evaluateAll((scripts) =>
      scripts
        .map((script) => JSON.parse(script.textContent ?? '{}'))
        .find((entry) => entry['@type'] === 'CollectionPage'),
    );
  expect(schema).toMatchObject({
    url: `${baseURL}/campaigns/approved-spring`,
    mainEntity: { itemListElement: [{ url: `${baseURL}/products/silver-ring` }] },
  });
  expect(JSON.stringify(schema)).not.toContain('"Offer"');
  await page.goto('/campaigns/approved-spring?category=rings');
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');

  const starts = await page.goto('/campaigns/spring-upcoming');
  expect(starts?.status()).toBe(200);
  await expect(page.getByText('آغاز جشنواره')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'جشنوارهٔ بهار' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'محصولات مجموعه' })).toHaveCount(0);
  await expect(page.getByText('این نوبت جشنواره به پایان رسیده است.')).toHaveCount(0);
  await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', 'noindex, follow');
  await page.screenshot({ path: test.info().outputPath('festival-prelaunch.png') });
  expect((await request.get('/campaigns/private-spring')).status()).toBe(404);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).toContain(`<loc>${baseURL}/campaigns/approved-spring</loc>`);
  expect(sitemap).not.toMatch(/spring-upcoming|spring-2025|spring-old|private-spring/);
});

test('keeps festival, temporary, archived and empty pages out of the index', async ({
  page,
  request,
}) => {
  for (const slug of ['festival-nowruz', 'weekend', 'archived-nowruz', 'empty-collection']) {
    const response = await page.goto(`/campaigns/${slug}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      'noindex, follow',
    );
  }
  await expect(
    page.getByText('در حال حاضر محصول قابل خریدی در این مجموعه موجود نیست.'),
  ).toBeVisible();
  expect((await request.get('/campaigns/expired-temporary')).status()).toBe(404);
  expect((await request.get('/campaigns/nowruz?page=3')).status()).toBe(404);
});

test('keeps public festival URLs crawlable without indexing and serves the ended edition without offers', async ({
  page,
  request,
  baseURL,
}) => {
  for (const [suffix, canonical] of [
    ['?page=2', '?page=2'],
    ['?category=rings&sort=price-asc', ''],
  ]) {
    const response = await page.goto(`/campaigns/festival-nowruz${suffix}`);
    expect(response?.status()).toBe(200);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
      'content',
      'noindex, follow',
    );
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
      'href',
      `${baseURL}/campaigns/festival-nowruz${canonical}`,
    );
  }
  const ended = await page.goto(
    '/campaigns/festival-ended?utm_source=newsletter&utm_medium=email&utm_campaign=festival&utm_id=fest-1',
  );
  expect(ended?.status()).toBe(200);
  await expect(page.getByText('این نوبت جشنواره به پایان رسیده است.')).toBeVisible();
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'noindex, follow',
  );
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    `${baseURL}/campaigns/festival-ended`,
  );
  await expect(page.getByRole('link', { name: 'مشاهده و خرید' })).toHaveCount(0);
  for (const suffix of [
    'festival-draft',
    'festival-scheduled',
    'festival-paused',
    'festival-archived',
    'festival-ended?page=2',
  ]) {
    expect((await request.get(`/campaigns/${suffix}`)).status()).toBe(404);
  }
  expect((await request.get('/api/campaigns/festival-ended/products?page=1')).status()).toBe(404);

  const rsc = await request.get('/campaigns/festival-nowruz', { headers: { RSC: '1' } });
  expect(rsc.status()).toBe(200);
  expect(rsc.headers()['cache-control']).toMatch(/\bno-store\b|^no-cache, must-revalidate$/);
  const robots = await (await request.get('/robots.txt')).text();
  expect(robots).toMatch(/^Allow: \/$/m);
  expect(robots).not.toMatch(/^Disallow: \/campaigns/m);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).not.toContain('/campaigns/festival-');
});

test('shows historical festival products as ordinary cards with clean server pagination', async ({
  page,
  request,
  baseURL,
}) => {
  const historical = '/campaigns/festival-history';
  expect((await page.goto(historical))?.status()).toBe(200);
  await expect(page.getByText('این نوبت جشنواره به پایان رسیده است.')).toBeVisible();
  const collection = page.getByRole('region', { name: 'محصولات این دوره' });
  await expect(collection.getByText(/۹۲۵[,٬]۰۰۰/)).toBeVisible();
  await expect(collection.getByText('ناموجود', { exact: true })).toBeVisible();
  await expect(
    collection.getByRole('link').filter({ hasText: 'مشاهده و خرید' }).first(),
  ).toHaveAttribute('href', '/products/silver-ring');
  await expect(page.getByLabel('شمارش معکوس')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'اسلایدهای جشنواره' })).toHaveCount(0);
  await collection.scrollIntoViewIfNeeded();
  await page.screenshot({ path: test.info().outputPath('festival-historical-products.png') });
  const next = collection.getByRole('link', { name: 'صفحهٔ بعد' });
  await expect(next).toHaveAttribute('href', `${historical}?page=2`);
  const second = await request.get(`${historical}?page=2`);
  expect(second.status()).toBe(200);
  const html = await second.text();
  expect(html).toContain('زنجیر دورهٔ پیشین');
  expect(html).toContain(`href="${historical}"`);
  expect(html).toContain(`href="${baseURL}${historical}?page=2"`);
  expect(html).toContain('noindex, follow');
  expect((await request.get(`${historical}?page=3`)).status()).toBe(404);

  await page.goto('/campaigns/festival-history-paused');
  await expect(page.getByText('این نوبت جشنواره متوقف شده است.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'محصولات این دوره' })).toBeVisible();
});

test('renders merchant groups and progressively loads the festival without a filter bar', async ({
  page,
  baseURL,
}) => {
  const pages: URLSearchParams[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.pathname === '/api/campaigns/festival-nowruz/products') pages.push(url.searchParams);
  });

  await page.goto('/campaigns/festival-nowruz');
  await expect(page.getByRole('heading', { name: 'مزایای جشنواره' })).toBeVisible();
  await expect(page.getByText('راهنمای خرید در جشنواره')).toBeVisible();
  await expect(page.getByRole('img', { name: 'تصویر مزایای جشنواره' })).toBeVisible();
  const products = page.locator('#campaign-products');
  await expect(products.getByRole('combobox')).toHaveCount(0);
  await expect(products.getByRole('spinbutton')).toHaveCount(0);
  await expect(products.getByRole('button', { name: 'اعمال فیلتر' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: /هدیهٔ اقتصادی/ })).toHaveAttribute(
    'href',
    '/campaigns/festival-nowruz?maxPriceToman=900000#campaign-products',
  );
  const categories = page.locator('#festival-section-categories');
  await categories.getByRole('link', { name: 'انگشتر', exact: true }).click();
  await expect(page).toHaveURL(/category=rings#campaign-products$/);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    'noindex, follow',
  );
  const canonical = page.locator('link[rel="canonical"]');
  await expect
    .poll(() =>
      canonical.evaluateAll((links) => [
        ...new Set(links.map((link) => link.getAttribute('href'))),
      ]),
    )
    .toEqual([`${baseURL}/campaigns/festival-nowruz`]);
  await expect(page.getByRole('link', { name: 'صفحهٔ بعد', exact: true })).toHaveAttribute(
    'href',
    '/campaigns/festival-nowruz?category=rings&page=2',
  );

  await waitForClientHydration(page);
  await page.locator('#campaign-list-end').scrollIntoViewIfNeeded();
  const appended = products
    .locator('li[data-festival-card]')
    .getByRole('link', { name: 'زنجیر نقره آتنا', exact: true })
    .last();
  await expect(appended).toBeVisible();
  expect(pages.some((query) => query.toString() === 'category=rings&page=2')).toBe(true);
  expect(new URL(page.url()).searchParams.get('page')).toBeNull();

  await appended.click();
  await expect(page).toHaveURL(/\/products\/athena-gold-silver-chain-45cm-model-2$/);
  await page.goBack();
  await expect(appended).toBeInViewport();
  await expect(
    products.getByRole('link', { name: 'بازگشت به همهٔ محصولات جشنواره' }),
  ).toHaveAttribute('href', '/campaigns/festival-nowruz#campaign-products');
  await page.getByRole('link', { name: 'رفتن به پاورقی فروشگاه' }).click();
  await expect(page).toHaveURL(/#storefront-footer$/);
  await expect(page.locator('#storefront-footer')).toBeInViewport();
});

test('renders the responsive festival hero and timer with reduced motion', async ({
  page,
}, testInfo) => {
  const width = page.viewportSize()!.width;
  const widths = width < 500 ? [320, 390] : [width];
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.clock.install();
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/campaigns/festival-nowruz');
    const hero = page.getByRole('region', { name: 'اسلایدهای جشنواره' });
    await waitForClientHydration(page);
    const art = width < 640 ? 'تصویر موبایل جشنواره' : 'تصویر دسکتاپ جشنواره';
    const image = hero.getByRole('img', { name: art });
    await expect(image).toBeVisible();
    await expect(image).toHaveAttribute('fetchpriority', 'high');
    await expect(hero.locator('img[fetchpriority="high"]')).toHaveCount(1);
    await expect
      .poll(() => currentImagePath(image))
      .toBe(width < 640 ? '/media/gift-intro-mobile.png' : '/media/gift-intro-desktop.png');
    await expect(hero.getByRole('heading', { level: 1, name: 'جشنوارهٔ فروش نقره' })).toBeVisible();
    await expect(hero.getByRole('link', { name: 'دیدن همهٔ محصولات' })).toHaveAttribute(
      'href',
      '#campaign-products',
    );
    await expect(hero.locator('div[class~="bg-black/60"]')).toBeVisible();
    await expect(
      page.locator('#festival-section-countdown [aria-label="شمارش معکوس"]'),
    ).toBeVisible();
    await expect(page.locator('#storefront-footer')).toBeAttached();
    const headerCart = page
      .getByRole('link', { name: /^سبد خرید/ })
      .and(page.locator('a:not([data-storefront-bottom-nav] a)'));
    if (width < 1024) {
      await expect(headerCart).toHaveCount(0);
      await expect(
        page
          .getByRole('navigation', { name: 'ناوبری پایین فروشگاه' })
          .getByRole('link', { name: 'سبد خرید', exact: true }),
      ).toHaveAttribute('href', '/cart');
    } else {
      const cart = await headerCart.boundingBox();
      expect(cart).not.toBeNull();
      expect(cart!.x).toBeGreaterThanOrEqual(0);
      expect(cart!.x + cart!.width).toBeLessThanOrEqual(width);
    }
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      ),
    ).toBeLessThanOrEqual(1);
    await page.screenshot({
      path: testInfo.outputPath(`festival-landing-${width}.png`),
      animations: 'disabled',
      fullPage: true,
    });

    await page.clock.fastForward(7000);
    await expect(hero.getByRole('button', { name: 'نمایش اسلاید 1', exact: true })).toHaveAttribute(
      'aria-current',
      'true',
    );
    await hero.getByRole('button', { name: 'اسلاید بعدی' }).press('Enter');
    await expect(hero.getByRole('heading', { level: 1, name: 'تصویر دارای متن' })).toHaveClass(
      'sr-only',
    );
    await expect(hero.getByText('متن تکرارشونده')).toHaveCount(0);
    await expect(hero.getByRole('link')).toHaveCount(0);
  }
});

test('shows a placeholder when the festival hero image fails', async ({ page }) => {
  await page.route(
    (url) =>
      /\/media\/gift-intro-(?:mobile|desktop)\.png$/.test(
        url.searchParams.get('url') ?? url.pathname,
      ),
    (route) => route.abort(),
  );
  await page.goto('/campaigns/festival-nowruz');
  const hero = page.getByRole('region', { name: 'اسلایدهای جشنواره' });
  await expect(hero.getByRole('heading', { name: 'جشنوارهٔ فروش نقره' })).toBeVisible();
  const image = hero.locator('img');
  await expect(image).toHaveAttribute('src', '/images/image-unavailable.svg');
  await expect
    .poll(() => image.evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
});

test.describe('server-rendered festival paging', () => {
  test.use({ javaScriptEnabled: false });

  test('follows clean HTML next and previous links and reaches the footer', async ({
    page,
    request,
  }) => {
    await page.goto('/campaigns/festival-nowruz', { waitUntil: 'domcontentloaded' });
    const collection = page.locator('#campaign-products');
    const next = collection.getByRole('link', { name: 'صفحهٔ بعد' });
    await expect(next).toHaveAttribute('href', '/campaigns/festival-nowruz?page=2');
    await expect(next).not.toHaveAttribute('rel', 'nofollow');
    await next.click();
    await expect(
      collection.getByRole('heading', { name: 'زنجیر نقره آتنا', exact: true }),
    ).toBeVisible();
    await expect(collection.getByRole('link', { name: 'صفحهٔ قبل' })).toHaveAttribute(
      'href',
      '/campaigns/festival-nowruz',
    );
    await collection.getByRole('link', { name: 'رفتن به پاورقی فروشگاه' }).click();
    await expect(page.locator('#storefront-footer')).toBeInViewport();
    expect((await request.get('/campaigns/festival-nowruz?page=3')).status()).toBe(404);
  });
});

test('applies festival card colors to real prices and quotas only inside the designed landing', async ({
  page,
}, testInfo) => {
  await page.goto('/campaigns/festival-nowruz');
  await expect(page.getByRole('heading', { name: 'منتخب جشنواره' })).toBeVisible();
  const rings = page.locator('li[data-festival-card]').filter({
    has: page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', exact: true }),
  });
  await expect(rings).toHaveCount(2);
  const card = page
    .locator('#campaign-products')
    .locator('li[data-festival-card]')
    .filter({
      has: page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', exact: true }),
    });
  await card.screenshot({ path: testInfo.outputPath('festival-product-card.png') });
  await expect(card).toHaveCSS('background-color', 'rgb(33, 22, 45)');
  await expect(card).toHaveCSS('transition-property', 'border-color');
  await expect(card.getByText('جشنوارهٔ نوروز', { exact: true })).toHaveCSS(
    'background-color',
    'rgb(255, 212, 154)',
  );
  await expect(card.getByText('۱۰٪', { exact: true })).toHaveCSS(
    'background-color',
    'rgb(255, 200, 234)',
  );
  await expect(card.getByText('۷۲۰,۰۰۰ تومان', { exact: true })).toHaveCSS(
    'color',
    'rgb(255, 221, 168)',
  );
  await expect(
    card.getByRole('progressbar', { name: 'فروش سهمیهٔ جشنوارهٔ نوروز' }),
  ).toHaveAttribute('value', '2');
  await expect(card.getByRole('progressbar')).toHaveCSS('border-top-color', 'rgb(158, 208, 192)');
  await expect(card.getByRole('link', { name: 'مشاهده و خرید' })).toHaveAttribute(
    'href',
    '/products/silver-ring',
  );
  await expect(card.getByRole('link', { name: 'مشاهده و خرید' })).toHaveCSS(
    'background-color',
    'rgb(208, 185, 255)',
  );
  const wishlist = card.getByRole('button', { name: 'افزودن به علاقه‌مندی‌ها' });
  await expect(wishlist).toHaveAttribute('aria-pressed', 'false');
  await expect(card.getByText('انگشتر نقره برای آزمون کامل فرایند خرید.')).toBeHidden();
  const action = card.locator('.sf-catalog-card__action');
  const image = card.locator('.sf-catalog-card__media img').first();
  if (await page.evaluate(() => matchMedia('(hover: hover) and (pointer: fine)').matches)) {
    const alternate = card.locator('.sf-catalog-card__secondary');
    await expect(card.locator('xpath=ancestor::main')).toHaveAttribute(
      'data-festival-card-hover',
      'quiet',
    );
    await expect(alternate).toHaveCSS('opacity', '0');
    await expect(image).toHaveCSS('transform', 'none');
    await expect(action).toHaveCSS('opacity', '0');
    await expect(action).toHaveCSS('transition-duration', '0.56s, 0.56s');
    await expect(wishlist).toHaveCSS('opacity', '0');
    await expect(wishlist).toHaveCSS('transition-duration', '0.42s, 0.42s, 0.3s');
    const border = await card.evaluate((element) => getComputedStyle(element).borderColor);
    await card.hover();
    await expect(image).toHaveCSS('transform', 'matrix(1.15, 0, 0, 1.15, 0, 0)');
    await expect(action).toHaveCSS('opacity', '1');
    await expect(wishlist).toHaveCSS('opacity', '1');
    await expect(card).toHaveCSS('border-color', border);
    await expect(alternate).toHaveCSS('opacity', '1');
    await expect
      .poll(() =>
        alternate.locator('img').evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
    await card.screenshot({ path: testInfo.outputPath('festival-product-card-hover.png') });
    await page.mouse.move(0, 0);
    await expect(action).toHaveCSS('opacity', '0');
    await page.keyboard.press('Tab');
    await card.getByRole('link').first().focus();
    await expect(alternate).toHaveCSS('opacity', '1');
    await expect(action).toHaveCSS('opacity', '1');
    await expect(wishlist).toHaveCSS('opacity', '1');

    await page.emulateMedia({ reducedMotion: 'reduce' });
    expect(
      await image.evaluate((element) => parseFloat(getComputedStyle(element).transitionDuration)),
    ).toBeLessThan(0.001);
  } else {
    await expect(action).toHaveCSS('opacity', '1');
    await expect(wishlist).toHaveCSS('opacity', '1');
    await expect(image).toHaveCSS('transform', 'none');
  }

  await page.goto('/campaigns/nowruz');
  await expect(
    page.getByRole('heading', { name: 'انگشتر نقره حمیدیان', exact: true }),
  ).toBeVisible();
  await expect(page.locator('li[data-festival-card]')).toHaveCount(0);
});

test('shows real festival prices and distinguishes variant quota from ordinary stock', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  await page.goto('/products/festival-offer-ring');
  await waitForClientHydration(page);
  const offer = page.getByRole('region', { name: 'پیشنهاد کمپین برای انتخاب فعلی' });
  const buy = page.getByRole('button', { name: 'افزودن به سبد خرید' }).filter({ visible: true });
  await expect(offer).toHaveCount(0);

  const variant = page.getByRole('radio', { name: 'طرح دارای سهمیه' });
  await variant.focus();
  await variant.press('Space');
  await expect(variant).toBeChecked();
  await expect(offer.getByText('جشنوارهٔ نوروز', { exact: true })).toBeVisible();
  await expect(offer.getByRole('progressbar')).toHaveAttribute('value', '1');
  await expect(offer.getByRole('progressbar')).toHaveCSS('border-radius', '9999px');
  await expect(offer.locator('[aria-label="شمارش معکوس"]')).toBeVisible();
  await expect(
    page.getByText('۷۲۰,۰۰۰ تومان', { exact: true }).filter({ visible: true }),
  ).toHaveCount(1);
  await expect(buy).toBeEnabled();
  await offer.scrollIntoViewIfNeeded();
  const screenshot = testInfo.outputPath('festival-variant-offer.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('festival-variant-offer', { path: screenshot, contentType: 'image/png' });

  await page.getByText('طرح سهمیه‌تمام', { exact: true }).click();
  await expect(offer.getByText('سهمیهٔ کمپین تمام شده است', { exact: true })).toBeVisible();
  await expect(offer.getByText('خرید با قیمت عادی در دسترس است.')).toBeVisible();
  await expect(page.getByText('۷۲۰,۰۰۰ تومان', { exact: true })).toHaveCount(0);
  await expect(buy).toBeEnabled();

  await page.getByText('طرح بدون موجودی', { exact: true }).click();
  await expect(page.getByText('این تنوع در حال حاضر ناموجود است.')).toBeVisible();
  await expect(offer).toHaveCount(0);
  await expect(buy).toBeDisabled();

  await page.getByText('طرح کوپنی', { exact: true }).click();
  await expect(
    offer.getByText('مبلغ پیشنهاد پس از بررسی شرایط در سبد خرید مشخص می‌شود.'),
  ).toBeVisible();
  await expect(offer.locator('[aria-label="شمارش معکوس"]')).toHaveCount(0);
  await expect(page.getByText('۷۲۰,۰۰۰ تومان', { exact: true })).toHaveCount(0);
  await expect(buy).toBeEnabled();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
    (page.viewportSize()?.width ?? 0) + 1,
  );
});

test('uses the standard home slideshow, links catalog banners and lists the eligible landing', async ({
  page,
  request,
  baseURL,
}, testInfo) => {
  const enabled = await request.post(`${mockApi}/__e2e/campaign-placements`, {
    data: { enabled: true },
  });
  expect(enabled.ok()).toBe(true);
  try {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await page.clock.install();
    await page.goto('/');
    const slideshow = page.getByRole('region', { name: 'اسلایدهای اصلی فروشگاه' });
    await expect(slideshow.getByRole('link', { name: 'مشاهدهٔ جشنواره' })).toHaveAttribute(
      'href',
      '/campaigns/nowruz',
    );
    await expect(page.getByRole('complementary', { name: 'کمپین نوروز' })).toHaveCount(0);
    const next = slideshow.getByRole('button', { name: 'اسلاید بعدی' });
    await next.focus();
    await next.press('Enter');
    const festival = slideshow.getByRole('heading', { name: 'اسلاید اختصاصی نوروز' });
    await expect(festival).toBeVisible();
    await expect(festival.locator('..')).toHaveCSS('background-color', 'rgba(0, 34, 68, 0.5)');
    const media = slideshow.locator('picture img');
    const imageName = (page.viewportSize()?.width ?? 0) < 640 ? 'mobile' : 'desktop';
    await expect.poll(() => currentImagePath(media)).toBe(`/media/gift-intro-${imageName}.png`);
    await expect(slideshow.getByRole('link', { name: 'دیدن جشنوارهٔ نوروز' })).toHaveAttribute(
      'href',
      '/campaigns/festival-nowruz',
    );
    await page.screenshot({ path: testInfo.outputPath('festival-home-slide.png') });
    await next.click();
    await expect(slideshow.getByRole('heading', { name: 'اسلاید عادی دوم' })).toBeVisible();
    await slideshow.getByRole('button', { name: 'اسلاید قبلی' }).click();
    await expect(festival).toBeVisible();
    await page.clock.fastForward(91_000);
    await expect(festival).toHaveCount(0);
    await next.click();
    await expect(slideshow.getByRole('heading', { name: 'اسلاید عادی دوم' })).toBeVisible();

    expect(
      (
        await request.post(`${mockApi}/__e2e/campaign-placements`, { data: { enabled: true } })
      ).ok(),
    ).toBe(true);
    await page.clock.setSystemTime(new Date());
    await page.goto('/products');
    await expect(page.getByRole('complementary', { name: 'پیشنهاد کاتالوگ نوروز' })).toBeVisible();
    await page.screenshot({
      path: testInfo.outputPath('festival-catalog-placement.png'),
      animations: 'disabled',
    });
    await page.goto('/campaigns/festival-nowruz');
    await expect(page.getByRole('heading', { name: 'اسلاید اختصاصی نوروز' })).toHaveCount(0);
    for (const path of ['/categories/rings', '/products/silver-ring']) {
      const link = page
        .getByRole('complementary', { name: 'کمپین نوروز' })
        .getByRole('link', { name: 'دیدن مجموعه' });
      // Placements come from each server render, so a failed read needs a fresh navigation.
      await expect(async () => {
        await page.goto(path, { waitUntil: 'domcontentloaded' });
        await expect(link).toHaveAttribute('href', '/campaigns/nowruz', { timeout: 2_500 });
      }).toPass({ timeout: 20_000 });
    }
    await page.goto('/categories/women-rings');
    await expect(page.getByRole('complementary', { name: 'کمپین نوروز' })).toHaveCount(0);
    const response = await request.get('/sitemap.xml');
    expect(response.ok()).toBe(true);
    const sitemap = await response.text();
    expect(sitemap).toContain(`<loc>${baseURL}/campaigns/nowruz</loc>`);
    expect(sitemap).not.toContain('/campaigns/weekend');
    expect(sitemap).not.toContain('/campaigns/empty-collection');
  } finally {
    await request.post(`${mockApi}/__e2e/campaign-placements`, { data: { enabled: false } });
  }
});
