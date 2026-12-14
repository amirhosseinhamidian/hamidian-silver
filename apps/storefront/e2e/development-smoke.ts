import { writeFile } from 'node:fs/promises';
import { expect, test, type Page, type TestInfo } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const adminOrigin = 'http://localhost:4312';
const mockApiOrigin = 'http://127.0.0.1:4311';
const smokeOrigins = new Set(['http://localhost:4310', mockApiOrigin, adminOrigin]);

async function observePage(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => {
    if (message.type() !== 'error') return;
    const url = message.location().url.split(/[?#]/, 1)[0];
    errors.push(url ? `${url}: ${message.text()}` : message.text());
  });
  await page.context().route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    if (smokeOrigins.has(url.origin)) return route.continue();
    if (
      url.origin === 'https://trustseal.enamad.ir' &&
      url.pathname === '/logo.aspx' &&
      request.resourceType() === 'image'
    ) {
      const fixture = await route.fetch({
        url: `${mockApiOrigin}/media/silver-ring.png`,
        maxRedirects: 0,
      });
      return route.fulfill({ response: fixture });
    }
    return route.abort();
  });
  return errors;
}

async function recordView(page: Page, testInfo: TestInfo, errors: string[]) {
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  const screenshot = testInfo.outputPath('screen.png');
  await page.screenshot({ path: screenshot, animations: 'disabled' });
  const consoleLog = testInfo.outputPath('browser-errors.json');
  await writeFile(consoleLog, JSON.stringify(errors, null, 2));
  await testInfo.attach('screen', { path: screenshot, contentType: 'image/png' });
  await testInfo.attach('browser errors', { path: consoleLog, contentType: 'application/json' });
  expect(errors).toEqual([]);
}

test('storefront smoke renders the mock product on a responsive page', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const [estimate] = await Promise.all([
    page.waitForResponse(
      (response) =>
        new URL(response.url()).pathname === '/api/wallet/purchase-reward-estimate' &&
        response.request().method() === 'POST',
    ),
    page.goto('/products/silver-ring'),
  ]);
  expect(estimate.status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'انگشتر نقره حمیدیان' })).toBeVisible();
  await waitForClientHydration(page);
  await expect(
    page.getByRole('button', { name: 'افزودن به سبد خرید' }).filter({ visible: true }).first(),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  const trustSeal = page.getByRole('img', { name: 'نماد اعتماد الکترونیکی گالری حمیدیان' });
  await trustSeal.scrollIntoViewIfNeeded();
  await expect
    .poll(() => trustSeal.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
  await recordView(page, testInfo, errors);
});

test('admin smoke signs in and filters the mock inventory', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  await page.goto(`${adminOrigin}/inventory`);
  await waitForClientHydration(page);
  await page.getByLabel(/شماره تلفن همراه/).fill('09120000001');
  await Promise.all([
    page
      .waitForResponse(
        (response) =>
          new URL(response.url()).pathname === '/api/auth/otp/request' &&
          response.request().method() === 'POST',
      )
      .then((response) => expect(response.ok()).toBe(true)),
    page.getByRole('button', { name: 'ارسال کد تأیید' }).click(),
  ]);
  const otp = page.getByLabel(/رقم . از ۵/);
  await expect(otp).toHaveCount(5);
  for (const [index, digit] of Array.from('12345').entries()) await otp.nth(index).fill(digit);

  await expect(page).toHaveURL(`${adminOrigin}/inventory`);
  await expect(page.getByRole('heading', { name: 'مدیریت انبار و موجودی' })).toBeVisible();
  const low = page.getByText(/RING-۵۲/).filter({ visible: true });
  const healthy = page.getByText(/RING-۵۴/).filter({ visible: true });
  await expect(low.first()).toBeVisible();
  await expect(healthy.first()).toBeVisible();

  await page.getByRole('combobox', { name: 'فیلتر وضعیت موجودی' }).click();
  await page.getByRole('option', { name: 'کم‌موجود' }).click();
  await expect(low.first()).toBeVisible();
  await expect(healthy).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});
