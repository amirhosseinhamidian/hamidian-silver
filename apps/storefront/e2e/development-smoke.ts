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

async function signInAdmin(page: Page, path: string, phone = '09120000001') {
  const destination = `${adminOrigin}${path}`;
  await page.goto(destination);
  await waitForClientHydration(page);
  await page.getByLabel(/شماره تلفن همراه/).fill(phone);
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

  await expect(page).toHaveURL(destination);
}

test('admin smoke signs in and filters the mock inventory', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/inventory');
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

test('admin smoke creates and copies a standalone tracking link', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write'], {
    origin: adminOrigin,
  });
  await signInAdmin(page, '/campaigns/links');
  await expect(page.getByRole('heading', { name: 'لینک‌های ردیابی' })).toBeVisible();
  await waitForClientHydration(page);

  await page.getByRole('combobox', { name: 'مقصد لینک' }).click();
  await page.getByRole('option', { name: 'فهرست محصولات' }).click();
  await page.getByLabel('شناسهٔ ثابت کمپین').fill('winter-1');
  await page.getByLabel('نام کمپین در UTM').fill('winter-sale');
  await page.getByLabel('منبع').fill('newsletter');
  await page.getByLabel('کانال').fill('email');
  await page.getByText('تنظیمات پیشرفته', { exact: true }).click();
  await page.getByLabel('محتوا (اختیاری)').fill('hero');
  await page.getByRole('button', { name: 'ساخت لینک' }).click();

  const preview = page.getByLabel('پیش‌نمایش لینک کمپین');
  await expect(preview).toHaveValue(
    /\/products\?utm_source=newsletter.*utm_id=winter-1.*utm_content=hero/,
  );
  await page.getByRole('button', { name: 'کپی لینک' }).click();
  await expect(page.getByText('لینک کپی شد.')).toBeVisible();
  await expect
    .poll(() => page.evaluate(() => navigator.clipboard.readText()))
    .toBe(await preview.inputValue());
  await expectNoHorizontalOverflow(page);
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
    await expectNoHorizontalOverflow(page);
  }
  await recordView(page, testInfo, errors);
});

test('admin smoke shows immediate publication and a localized scheduling conflict', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/marketing?id=70000000-0000-4000-8000-000000000016');
  await expect(page.getByRole('button', { name: 'انتشار فوری' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'زمان‌بندی انتشار', exact: true })).toBeVisible();

  await page.goto(
    `${adminOrigin}/campaigns/festivals?id=70000000-0000-4000-8000-000000000017&step=review`,
  );
  await expect(page.getByText('انتشار زمان‌بندی‌شده متوقف شد', { exact: true })).toBeVisible();
  await expect(
    page.getByText('این بازه با جشنوارهٔ دیگری هم‌پوشانی دارد.', { exact: false }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'بازگشت به پیش‌نویس' })).toBeVisible();
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke submits a festival extension in Tehran time', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000017';
  await signInAdmin(page, `/campaigns/festivals?id=${id}&step=review`);
  await waitForClientHydration(page);
  await page.getByText('تمدید زمان جشنواره', { exact: true }).click();
  const submit = page.getByRole('button', { name: 'ثبت تمدید' });
  await expect(submit).toBeDisabled();
  await page.getByRole('button', { name: 'زمان پایان جدید به وقت تهران' }).click();
  const picker = page.getByRole('dialog', { name: 'زمان پایان جدید به وقت تهران' });
  await picker.getByRole('button', { name: '۲۶ آذر' }).click();
  await picker.getByRole('button', { name: 'تأیید انتخاب' }).click();
  await expect(submit).toBeEnabled();
  await page.route(`**/api/campaigns/${id}/transitions`, (route) =>
    route.fulfill({ json: { id, status: 'PAUSED', revision: 4 } }),
  );
  const [submitted] = await Promise.all([
    page.waitForRequest((request) => request.url().endsWith(`/api/campaigns/${id}/transitions`)),
    submit.click(),
  ]);
  expect(submitted.postDataJSON()).toEqual({
    action: 'EXTEND',
    endsTehran: '1405/09/26 13:00',
    expectedRevision: 3,
    requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke previews and confirms an active campaign edit', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000018';
  await signInAdmin(page, `/campaigns/marketing?id=${id}`);
  await waitForClientHydration(page);
  const endpoint = `/api/campaigns/${id}/live-edit`;
  const previewFingerprint = 'a'.repeat(64);
  await page.route(`**${endpoint}/preview`, (route) =>
    route.fulfill({
      json: {
        previewFingerprint,
        changes: [{ field: 'name', before: 'بازاریابی آزمایشی', after: 'عنوان تازه' }],
      },
    }),
  );
  await page.route(`**${endpoint}`, (route) => route.fulfill({ json: { id, revision: 4 } }));
  await page.getByRole('button', { name: 'ویرایش فعالیت فعال' }).click();
  const dialog = page.getByRole('dialog', { name: 'ویرایش فعالیت فعال' });
  await dialog.getByRole('textbox', { name: 'نام', exact: true }).fill('عنوان تازه');
  await dialog.getByRole('button', { name: 'پیش‌نمایش تغییرات' }).click();
  await expect(dialog.getByText('عنوان تازه')).toBeVisible();
  const publish = dialog.getByRole('button', { name: 'تأیید و انتشار تغییرات' });
  await expect(publish).toBeDisabled();
  await dialog.getByLabel('دلیل انتشار تغییرات').fill('اصلاح عنوان آزمون');
  const [submitted] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'PATCH' && request.url().endsWith(endpoint),
    ),
    publish.click(),
  ]);
  expect(submitted.postDataJSON()).toMatchObject({
    name: 'عنوان تازه',
    reason: 'اصلاح عنوان آزمون',
    previewFingerprint,
    expectedRevision: 3,
  });
  await expect(dialog).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke navigates the six marketing destinations and preserves saved links', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns', '09120000002');
  const openMenu = page.getByRole('button', { name: 'بازکردن منوی مدیریت' });
  const sidebar = page.getByRole('navigation', { name: 'ناوبری اصلی پنل' });
  const mobile = await openMenu.isVisible();
  const marketing = sidebar.getByRole('list', { name: 'بازاریابی و کمپین‌ها' });
  const current = page.getByRole('navigation', { name: 'مسیر صفحه' }).locator('[aria-current]');

  async function showMenu() {
    if (mobile) await openMenu.click();
    await expect(marketing).toBeVisible();
  }

  async function visit(name: string, path: string, heading = name) {
    await showMenu();
    const link = marketing.getByRole('link', { name, exact: true });
    await expect(link).toHaveAttribute('href', path);
    await link.focus();
    await link.press('Enter');
    await expect(page).toHaveURL(`${adminOrigin}${path}`);
    await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
    await expect(current).toHaveText(name);
  }

  await showMenu();
  await expect(marketing.getByRole('link')).toHaveCount(6);
  await expect(marketing.locator('[aria-current]')).toHaveText('نمای کلی بازاریابی');
  if (mobile) await page.getByRole('button', { name: 'بستن منوی مدیریت' }).click();
  await expect(page.getByRole('navigation', { name: 'مسیرهای بازاریابی و رشد' })).toHaveCount(0);

  await visit('جشنواره‌های فروش', '/campaigns/festivals');
  await visit('کمپین‌های فروش', '/campaigns/sales', 'کمپین‌ها و پیشنهادهای فروش');
  await page.goBack();
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/festivals`);
  await expect(current).toHaveText('جشنواره‌های فروش');
  await page.goForward();
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/sales`);
  await expect(current).toHaveText('کمپین‌های فروش');
  await visit('کمپین‌های بازاریابی', '/campaigns/marketing');
  await visit('لینک‌های ردیابی', '/campaigns/links');
  await visit('گزارش‌های بازاریابی و رشد', '/growth', 'داشبورد رشد');

  const query = new URLSearchParams({ q: 'نقره', status: 'ACTIVE', sort: 'oldest', page: '2' });
  await page.goto(`${adminOrigin}/campaigns?view=sales&${query}`);
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/sales?${query}`);
  await expect(page.getByRole('textbox', { name: 'نام پیشنهاد یا کمپین' })).toHaveValue('نقره');
  await expect(page.getByRole('link', { name: 'پیشنهاد نقره' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'صفحهٔ قبل' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'پاک‌کردن فیلترها' })).toHaveAttribute(
    'href',
    '/campaigns/sales',
  );
  await page.getByRole('textbox', { name: 'نام پیشنهاد یا کمپین' }).fill('نام ناموجود');
  await page.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page).toHaveURL(
    (url) =>
      url.pathname === '/campaigns/sales' &&
      url.searchParams.get('q') === 'نام ناموجود' &&
      !url.searchParams.has('page'),
  );
  await expect(page.getByRole('link', { name: 'پیشنهاد نقره' })).toHaveCount(0);
  await page.goto(`${adminOrigin}/campaigns/themes`);
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/festivals/themes`);
  await expect(current).toHaveText('جشنواره‌های فروش');
  await page.goto(`${adminOrigin}/campaigns?id=70000000-0000-4000-8000-000000000017&step=review`);
  await expect(page).toHaveURL(
    `${adminOrigin}/campaigns/festivals?id=70000000-0000-4000-8000-000000000017&step=review`,
  );
  await expect(
    page.getByRole('navigation', { name: 'مراحل جشنواره' }).locator('[aria-current]'),
  ).toHaveText(/انتشار و مدیریت/);
  await showMenu();
  await expect(marketing.locator('[aria-current]')).toHaveText('جشنواره‌های فروش');
  await expectNoHorizontalOverflow(page);
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
    await expectNoHorizontalOverflow(page);
  }
  await recordView(page, testInfo, errors);
});

test('admin smoke restricts the reports destination to authorized accounts', async ({ page }) => {
  await signInAdmin(page, '/campaigns/sales');
  const openMenu = page.getByRole('button', { name: 'بازکردن منوی مدیریت' });
  if (await openMenu.isVisible()) await openMenu.click();
  const sidebar = page.getByRole('navigation', { name: 'ناوبری اصلی پنل' });
  await expect(
    sidebar.getByRole('list', { name: 'بازاریابی و کمپین‌ها' }).getByRole('link'),
  ).toHaveCount(5);
  await expect(sidebar.getByRole('link', { name: 'گزارش‌های بازاریابی و رشد' })).toHaveCount(0);
  await page.goto(`${adminOrigin}/growth`);
  await expect(page).toHaveURL(`${adminOrigin}/access-denied`);
});
