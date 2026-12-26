import { expect, test } from '@playwright/test';
import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const mockApi = 'http://127.0.0.1:4311';

test('sizes the catalog invitation by viewport and aligns desktop navigation labels', async ({
  page,
}, testInfo) => {
  await page.goto('/products');
  await waitForClientHydration(page);
  await page.evaluate(() => document.fonts.ready);
  const prompt = page.getByText('دنبال هدیه می‌گردید؟', { exact: true });
  const invitation = prompt.locator('..');
  const action = invitation.getByRole('link', { name: 'راهنمای انتخاب هدیه' });
  const desktop = (page.viewportSize()?.width ?? 0) >= 1024;

  expect
    .soft((await invitation.boundingBox())?.height)
    .toBe(desktop ? 88 : page.viewportSize()!.width < 640 ? 100 : 68);
  await expect.soft(prompt).toHaveCSS('font-size', desktop ? '16px' : '14px');
  await expect.soft(action).toHaveCSS('min-height', desktop ? '48px' : '44px');
  await invitation.screenshot({ path: testInfo.outputPath('catalog-invitation.png') });

  if (desktop) {
    const navigation = page.getByRole('navigation', { name: 'پیمایش اصلی' });
    const labelCenter = (label: string) =>
      navigation.getByRole('link', { name: label, exact: true }).evaluate((link) => {
        const text = [...link.childNodes].find(
          (node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim(),
        );
        const range = document.createRange();
        range.selectNodeContents(text!);
        const bounds = range.getBoundingClientRect();
        return bounds.top + bounds.height / 2;
      });
    const gift = await labelCenter('انتخاب هدیه');
    const guide = await labelCenter('دانستنی‌ها');
    expect(Math.abs(gift - guide)).toBeLessThanOrEqual(1);
    await navigation.screenshot({ path: testInfo.outputPath('desktop-navigation.png') });
  }
});

test('links the gift finder from visible navigation alongside the festival and from the catalog', async ({
  page,
  request,
}, testInfo) => {
  await request.post(`${mockApi}/__e2e/festival-header`, { data: { state: 'active' } });
  try {
    await page.goto('/products');
    await waitForClientHydration(page);
    const desktop = (page.viewportSize()?.width ?? 0) >= 1024;
    if (!desktop) await page.getByRole('button', { name: 'باز کردن منوی موبایل' }).click();
    const navigation = page.getByRole('navigation', {
      name: desktop ? 'پیمایش اصلی' : 'منوی موبایل',
    });
    const link = navigation.getByRole('link', { name: 'انتخاب هدیه', exact: true });
    await expect(navigation.locator('a[href="/campaigns/festival-nowruz"]')).toBeVisible();
    await expect(link).toBeVisible();
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('gift-entry-navigation.png') });
    await link.click();
    await expect(page).toHaveURL(
      new RegExp(`gift_source=${desktop ? 'desktop-menu' : 'mobile-menu'}`),
    );
    await expect(page.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' })).toBeVisible();

    await page.goto('/products?q=zz-no-gift-fixture');
    await expect(
      page.getByRole('link', { name: 'برای پیدا کردن هدیه کمک بگیرید' }),
    ).toHaveAttribute('href', '/gift-finder?gift_source=empty-search');
    await expect(
      page
        .getByRole('navigation', { name: 'لینک‌های فروشگاه' })
        .getByRole('link', { name: 'راهنمای انتخاب هدیه' }),
    ).toHaveAttribute('href', '/gift-finder?gift_source=footer');
    const catalogLink = page
      .getByRole('main')
      .getByRole('link', { name: 'راهنمای انتخاب هدیه', exact: true });
    await expect(catalogLink).toHaveAttribute('href', '/gift-finder?gift_source=catalog');
    await catalogLink.click();
    await expect(page).toHaveURL(/gift_source=catalog/);
    await page.goto('/guide/gift-guide');
    await expect(
      page.getByRole('main').getByRole('link', { name: 'راهنمای انتخاب هدیه' }),
    ).toHaveAttribute('href', '/gift-finder?gift_source=article');
  } finally {
    await request.post(`${mockApi}/__e2e/festival-header`, { data: {} });
  }
});

test('opens a managed preset, keeps marketing attribution and sends edited choices only on submit', async ({
  page,
}, testInfo) => {
  await page.addInitScript(() => {
    const consentKey = 'hamidian-analytics-consent-v1';
    if (localStorage.getItem(consentKey) === null) {
      localStorage.setItem(consentKey, String(Date.now()));
    }
    const events: unknown[][] = [];
    Object.assign(window, {
      giftEntryEvents: events,
      gtag: (...args: unknown[]) => events.push(args),
    });
  });
  const newsletterAttribution = () =>
    expect
      .poll(() =>
        page.evaluate(() => JSON.parse(localStorage.getItem('hamidian-attribution-v1') ?? '[]')),
      )
      .toMatchObject([{ source: 'newsletter', medium: 'email' }]);
  await page.goto('/gift-finder?collection=nowruz&utm_source=newsletter&utm_medium=email');
  await newsletterAttribution();
  const shortcut = page.getByRole('link', { name: 'هدیه برای مادر' });
  const presetPath = '/gift-finder?gift_source=quick-route&preset=mother&collection=nowruz';
  const presetUrl = new URL(presetPath, page.url()).href;
  await expect(shortcut).toHaveAttribute('href', presetPath);
  const [presetResponse] = await Promise.all([
    page.waitForResponse(
      (response) => response.url() === presetUrl && response.request().isNavigationRequest(),
    ),
    shortcut.click(),
  ]);
  expect(presetResponse.status()).toBe(200);
  await expect(page.getByText('انتخاب‌های «هدیه برای مادر» از قبل وارد شده‌اند.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ نوروز' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'تولد', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  const canonical = page.locator('link[rel="canonical"]');
  await expect(canonical).toHaveCount(1);
  await expect(canonical).toHaveAttribute('href', new URL('/gift-finder', presetUrl).href);
  const robots = page.locator('meta[name="robots"]');
  await expect(robots).toHaveCount(1);
  await expect(robots).toHaveAttribute('content', 'noindex, follow');
  await newsletterAttribution();
  await expect
    .poll(() =>
      page.evaluate(() =>
        (window as unknown as { giftEntryEvents: unknown[][] }).giftEntryEvents.filter(
          ([kind, name]) => kind === 'event' && name === 'gift_finder_entry',
        ),
      ),
    )
    .toContainEqual([
      'event',
      'gift_finder_entry',
      {
        entry_source: 'quick-route',
        preset_id: 'mother',
        page_location: `${new URL(page.url()).origin}/gift-finder`,
        page_referrer: '',
      },
    ]);
  await page.screenshot({ path: testInfo.outputPath('gift-entry-preset.png') });
  const requests: unknown[] = [];
  page.on('request', (request) => {
    if (request.url().endsWith('/api/catalog/gift-finder')) requests.push(request.postDataJSON());
  });
  await page.getByRole('button', { name: 'پدر', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByLabel('حداقل بودجه (تومان)', { exact: true })).toHaveValue('۶۰۰٬۰۰۰');
  await page.getByLabel('حداکثر بودجه (تومان)', { exact: true }).fill('۹۵۰٬۰۰۰');
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('button', { name: 'انگشتر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await expect(page.getByRole('button', { name: 'مینیمال', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(requests).toEqual([]);
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await expect(page.getByRole('heading', { name: 'بهترین انتخاب‌ها برای شما' })).toBeVisible();
  expect(requests).toMatchObject([
    {
      recipient: 'recipient:father',
      occasion: 'birthday',
      categories: ['rings'],
      styles: ['minimal'],
      minBudget: 600_000,
      budget: 950_000,
    },
  ]);
  await page.getByRole('button', { name: 'شروع دوباره' }).click();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
  await page.getByRole('link', { name: 'هدیه برای مادر' }).click();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('falls back to the base form for unknown, inactive or repeated preset identifiers', async ({
  page,
}) => {
  for (const suffix of [
    'preset=disabled&collection=archived-nowruz',
    'preset=mother&preset=unknown',
    'preset=https%3A%2F%2Fexample.invalid',
  ]) {
    await page.goto(`/gift-finder?${suffix}`);
    await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    await expect(page.getByText('از قبل وارد شده‌اند.')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ آزمایشی' })).toHaveCount(0);
  }
});
