import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const mockApi = 'http://127.0.0.1:4311';
const introTitle = 'برای آدم‌های خاص، هدیه‌ای خاص';
const screenshotStyle = 'nextjs-portal { display: none; }';

test('shows the configurable gift section between the existing homepage sections', async ({
  page,
  request,
}, testInfo) => {
  const control = `${mockApi}/__e2e/homepage-gift`;
  const placements = `${mockApi}/__e2e/campaign-placements`;
  await request.post(placements, { data: { enabled: true } });
  try {
    const disabled = await (await request.post(control, { data: { adjacent: true } })).json();
    await page.goto('/');
    await waitForClientHydration(page);
    await expect(page.getByRole('region', { name: introTitle })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'جشنوارهٔ نوروز' })).toBeVisible();
    expect(await (await request.get(control)).json()).toEqual(disabled);
    await page.screenshot({
      path: testInfo.outputPath('homepage-before.png'),
      fullPage: true,
      style: screenshotStyle,
    });

    await page.addInitScript(() => {
      localStorage.setItem('hamidian-analytics-consent-v1', String(Date.now()));
      const events: unknown[][] = [];
      Object.assign(window, {
        giftHomeEvents: events,
        gtag: (...args: unknown[]) => events.push(args),
      });
    });
    await request.post(control, { data: { enabled: true, adjacent: true, withIdeas: true } });
    await page.reload();
    await waitForClientHydration(page);
    const section = page.getByRole('region', { name: introTitle });
    const cta = section.getByRole('link', { name: 'پیدا کردن هدیه مناسب' });
    const ideas = page.getByRole('region', { name: 'ایده‌هایی برای انتخاب هدیه' });
    await expect(cta).toHaveAttribute('href', '/gift-finder?gift_source=homepage');
    const layout = await section.evaluate((element) => ({
      previous: element.previousElementSibling?.getAttribute('aria-label'),
      next: element.nextElementSibling?.getAttribute('aria-labelledby'),
    }));
    expect(layout).toEqual({ previous: 'دسته‌بندی‌های منتخب', next: 'popular-products-title' });
    await expect(page.getByRole('heading', { name: 'جشنوارهٔ نوروز' })).toBeVisible();
    await expect(ideas.getByRole('listitem')).toHaveCount(4);
    expect(await (await request.get(control)).json()).toEqual(disabled);
    await expect(ideas.getByRole('link', { name: 'هدیه برای مادر' })).toHaveAttribute(
      'href',
      '/gift-finder?gift_source=homepage&preset=mother',
    );
    const viewport = page.viewportSize()!;
    const columns = viewport.width >= 1024 ? 4 : 2;
    expect(
      await ideas
        .getByRole('list')
        .evaluate((list) => getComputedStyle(list).gridTemplateColumns.split(' ').length),
    ).toBe(columns);
    await expectNoHorizontalOverflow(page);
    const photo = section.locator('picture img');
    await expect(photo).toHaveAttribute('loading', 'lazy');
    await expect(section.locator('picture source').first()).toHaveAttribute('sizes', /55vw/);
    await photo.scrollIntoViewIfNeeded();
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain('intro-silver.webp');
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    const photoBox = (await photo.boundingBox())!;
    const headingBox = (await section.getByRole('heading', { name: introTitle }).boundingBox())!;
    if (columns === 4) {
      expect(photoBox.x + photoBox.width).toBeLessThan(headingBox.x);
      expect(photoBox.height).toBeGreaterThanOrEqual(280);
      expect(photoBox.height).toBeLessThanOrEqual(320);
    } else {
      expect(photoBox.y + photoBox.height).toBeLessThan(headingBox.y);
      expect((await cta.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    }
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { giftHomeEvents: unknown[][] }).giftHomeEvents.filter(
            ([, name]) => name === 'gift_finder_home_view',
          ),
        ),
      )
      .toHaveLength(1);
    for (const ideaImage of await ideas.locator('img').all()) {
      await ideaImage.scrollIntoViewIfNeeded();
      await expect
        .poll(() => ideaImage.evaluate((img: HTMLImageElement) => img.naturalWidth))
        .toBeGreaterThan(0);
    }
    await expect(ideas.getByRole('link', { name: 'هدیهٔ تولد' }).locator('img')).toHaveAttribute(
      'src',
      /birthday-silver.webp/,
    );
    await section.screenshot({
      path: testInfo.outputPath('gift-homepage-section.png'),
      style: `${screenshotStyle} header.sticky { visibility: hidden; }`,
    });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({
      path: testInfo.outputPath('homepage-after.png'),
      fullPage: true,
      style: screenshotStyle,
    });

    const more = ideas.getByRole('button', { name: 'مشاهده ایده‌های بیشتر' });
    await more.click();
    await expect(ideas.getByRole('listitem')).toHaveCount(5);
    await expect(ideas.getByRole('button', { name: 'نمایش ایده‌های کمتر' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    const [recommendations] = await Promise.all([
      page.waitForRequest((request) => request.url().endsWith('/api/catalog/gift-finder')),
      ideas.getByRole('link', { name: 'هدیه برای مادر' }).click(),
    ]);
    expect(recommendations.postDataJSON()).toEqual({
      recipient: 'recipient:mother',
      occasion: 'birthday',
      categories: ['rings'],
      styles: ['minimal'],
      budget: 900_000,
      minBudget: 600_000,
      page: 1,
      sort: 'relevance',
    });
    await expect(page.getByRole('heading', { name: 'پیشنهادهای هدیه برای شما' })).toBeVisible();
    await expect(page.getByRole('link', { name: 'انگشتر نقره حمیدیان' }).first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'ویرایش گیرندهٔ هدیه، مادر' })).toBeVisible();
    await expect
      .poll(() =>
        page.evaluate(() =>
          (window as unknown as { giftHomeEvents: unknown[][] }).giftHomeEvents.find(
            ([, name]) => name === 'gift_finder_home_click',
          ),
        ),
      )
      .toMatchObject([
        'event',
        'gift_finder_home_click',
        { action: 'preset', preset_id: 'mother' },
      ]);

    await request.post(control, { data: { enabled: true, images: true, noIdeas: true } });
    await page.goto('/');
    await photo.scrollIntoViewIfNeeded();
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.currentSrc))
      .toContain(viewport.width >= 1024 ? 'gift-intro-desktop.png' : 'gift-intro-mobile.png');
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => img.naturalWidth))
      .toBeGreaterThan(0);
    await expect(ideas).toHaveCount(0);
    await expect(cta).toBeVisible();
  } finally {
    await request.post(control, { data: {} });
    await request.post(placements, { data: { enabled: false } });
  }
});

test('a single occasion opens recommendations and restarting clears the preset after reload', async ({
  page,
  request,
}) => {
  const control = `${mockApi}/__e2e/homepage-gift`;
  const recommendations: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/catalog/gift-finder'))
      recommendations.push(request.postDataJSON());
  });
  const product = page
    .getByRole('region', { name: 'بهترین انتخاب‌ها برای شما' })
    .getByRole('link', { name: 'انگشتر نقره حمیدیان' })
    .first();
  const recipientStep = page.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' });
  try {
    await request.post(control, { data: { enabled: true, withIdeas: true } });
    await page.goto('/');
    await waitForClientHydration(page);
    await page.getByRole('link', { name: 'هدیهٔ تولد', exact: true }).click();
    await expect(product).toBeVisible();
    await expect(recipientStep).toHaveCount(0);
    expect(recommendations).toEqual([{ occasion: 'birthday', page: 1, sort: 'relevance' }]);
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/gift-finder$/);
    await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute('content', /noindex/);

    await page.reload();
    await expect(product).toBeVisible();
    expect(recommendations).toHaveLength(2);
    await expect(page.getByRole('button', { name: 'ویرایش مناسبت، تولد' })).toBeVisible();
    await page.getByRole('button', { name: 'شروع دوباره', exact: true }).click();
    await page.reload();
    await expect(recipientStep).toBeVisible();
    await expect(page.getByRole('button', { name: 'تولد', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(recommendations).toHaveLength(2);

    await page.goto('/gift-finder?gift_source=homepage&preset=unavailable');
    await expect(recipientStep).toBeVisible();
    expect(recommendations).toHaveLength(2);
  } finally {
    await request.post(control, { data: {} });
  }
});
