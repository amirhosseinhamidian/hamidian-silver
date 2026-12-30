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
  await page.screenshot({ path: screenshot, animations: 'disabled', caret: 'initial' });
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

test('admin smoke uses the festival operations dashboard, product table and linked offer', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000025';
  const offerId = '70000000-0000-4000-8000-000000000026';
  await signInAdmin(page, `/campaigns/festivals/${id}`, '09120000002');
  await waitForClientHydration(page);
  await page.setViewportSize({
    width:
      testInfo.project.name === 'Mobile Chrome'
        ? 320
        : testInfo.project.name === 'Tablet Chrome'
          ? 768
          : 1440,
    height: 900,
  });
  const nav = page.getByRole('navigation', { name: 'مدیریت جشنواره', exact: true });
  await expect(nav.getByRole('link', { name: 'نمای کلی' })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByRole('navigation', { name: 'مراحل جشنواره' })).toHaveCount(0);
  const order = page.getByRole('link', { name: 'HS-T37-001' });
  await expect(order).toHaveAttribute(
    'href',
    '/orders?orderId=30000000-0000-4000-8000-000000000001',
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('festival-operations-overview.png') });
  await nav.getByRole('link', { name: 'سفارش‌ها', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'سفارش‌ها و پرداخت‌ها' })).toBeVisible();
  await page.getByRole('combobox', { name: 'وضعیت سفارش یا مهلت رزرو' }).click();
  await page.getByRole('option', { name: 'خرید تأییدشده', exact: true }).click();
  await page.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page).toHaveURL(
    new RegExp(`/festivals/${id}\\?.*step=orders.*orderState=CONFIRMED`),
  );
  await expect(order).toBeVisible();
  await nav.getByRole('link', { name: 'محصولات', exact: true }).click();
  const table = page.getByRole('table', { name: 'محصولات عضو جشنواره' });
  await expect(table.getByRole('row')).toHaveCount(13);
  await page.getByRole('button', { name: 'صفحهٔ بعد', exact: true }).click();
  await expect(table.getByRole('row')).toHaveCount(4);
  await page.getByRole('searchbox').fill('انگشتر آزمون 70');
  await expect(page.getByText('محصولی با این فیلترها در جشنواره پیدا نشد.')).toBeVisible();
  await page.getByRole('searchbox').fill('انگشتر آزمون 1');
  await expect(table.getByRole('rowheader', { name: 'انگشتر آزمون 1', exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'موجودی قابل فروش' }).click();
  await page.getByRole('option', { name: 'موجود', exact: true }).click();
  await expect(table.getByRole('rowheader', { name: 'انگشتر آزمون 10', exact: true })).toHaveCount(
    0,
  );
  const variants = page.getByRole('button', { name: 'واریانت‌های انگشتر آزمون 1', exact: true });
  await variants.press('Enter');
  await expect(variants).toHaveAttribute('aria-expanded', 'true');
  await expect(page.getByText('WIZARD-RING-1', { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('festival-operations-products.png') });
  await nav.getByRole('link', { name: 'پیشنهادهای فروش', exact: true }).click();
  await page.getByRole('link', { name: 'پیشنهاد متصل آزمایشی' }).click();
  await expect(page).toHaveURL(new RegExp(`/festivals/${id}\\?.*activity=${offerId}`));
  await page.getByRole('link', { name: 'سهمیه و پیش‌نمایش قیمت' }).click();
  await expect(page.getByRole('heading', { name: 'ثبت گروهی سهمیه' })).toBeVisible();
  if (testInfo.project.name === 'Desktop Chrome') {
    await page.setViewportSize({ width: 768, height: 900 });
    await expectNoHorizontalOverflow(page);
    await page.screenshot({ path: testInfo.outputPath('festival-operations-linked-quota.png') });
  }
  await recordView(page, testInfo, errors);
});

test('admin smoke edits festival SEO and requires confirmation for a public path change', async ({
  page,
}, testInfo) => {
  const id = '70000000-0000-4000-8000-000000000025';
  const base = `/campaigns/festivals/${id}`;
  await signInAdmin(page, base, '09120000002');
  await page.setViewportSize({
    width:
      testInfo.project.name === 'Mobile Chrome'
        ? 320
        : testInfo.project.name === 'Tablet Chrome'
          ? 768
          : 1440,
    height: 900,
  });
  await page.getByRole('link', { name: 'صفحهٔ عمومی و سئو' }).click();
  await expect(page).toHaveURL(`${adminOrigin}${base}/seo`);
  await page.getByLabel('نامک عمومی').fill('approved-spring-new');
  const save = page.getByRole('button', { name: 'ذخیره تنظیمات صفحهٔ عمومی' });
  await expect(save).toBeDisabled();
  await page.getByLabel('انتقال دائمی نشانی فعلی را تأیید می‌کنم').check();
  await page.getByLabel('عنوان SEO').fill('عنوان عمومی بهار');
  await page.getByLabel('نمایش معرفی پیش از آغاز').check();
  await page.getByLabel('محتوا و شرایط ایندکس این نسخه را تأیید می‌کنم').check();
  await save.click();
  await expect(page.getByText('تنظیمات صفحهٔ عمومی ذخیره شد.')).toBeVisible();
  await expect(page.getByRole('link', { name: 'باز کردن صفحهٔ عمومی' })).toHaveAttribute(
    'href',
    /\/campaigns\/approved-spring-new$/,
  );
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('festival-seo-settings.png') });
  await page.context().clearCookies();
  await signInAdmin(page, `${base}/seo`, '09120000003');
  await expect(page.getByRole('heading', { name: 'صفحهٔ عمومی و سئو' })).toBeVisible();
  await expect(page.getByLabel('عنوان SEO')).toBeDisabled();
  const endpoint = `${adminOrigin}/api/campaigns/${id}/public-page`;
  expect((await page.request.put(endpoint, { data: {} })).status()).toBe(403);
});

test('admin smoke shows distinct festival sales and dated adjustments', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000025';
  const report = `/growth/festivals/${id}?from=2026-12-10&to=2026-12-19`;
  const exportUrl = `${adminOrigin}/api/growth/festivals/${id}/export`;
  expect((await page.request.get(exportUrl)).status()).toBe(401);
  await signInAdmin(page, report, '09120000002');
  await page.setViewportSize({
    width:
      testInfo.project.name === 'Mobile Chrome'
        ? 320
        : testInfo.project.name === 'Tablet Chrome'
          ? 768
          : 1440,
    height: 900,
  });
  const metric = (label: string) => page.getByText(label, { exact: true }).locator('..');
  await expect(metric('ارزش اقلام عضو جشنواره')).toContainText('۳٬۰۰۰٬۰۰۰');
  await expect(metric('ارزش کل کالاهای سفارش‌های مرتبط')).toContainText('۵٬۰۰۰٬۰۰۰');
  await expect(metric('حاشیهٔ سود ثبت‌شده پیش از هزینهٔ خدمات')).toContainText(
    'داده در دسترس نیست',
  );
  await expect(metric('هزینهٔ تبلیغ ثبت‌شده')).toContainText('۰ تومان');
  await expect(metric('خالص وصول در بازه')).toContainText('۴٬۴۷۵٬۰۰۰');
  await expectNoHorizontalOverflow(page);
  await metric('ارزش اقلام عضو جشنواره').scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('festival-sales-breakdown.png') });
  await expect(metric('مشتری با نخستین خرید قطعی')).toContainText('۱');
  await expect(metric('بازده هزینهٔ تبلیغ (ROAS)')).toContainText('داده در دسترس نیست');
  await page.getByRole('combobox', { name: 'فعالیت برای مقایسه' }).click();
  await page.getByRole('option', { name: 'جشنواره · جشنوارهٔ بهار' }).click();
  await page.getByRole('button', { name: 'مقایسه', exact: true }).click();
  const comparison = page.getByRole('table', { name: 'خلاصهٔ مقایسه' });
  await expect(comparison.getByText('۲٬۵۰۰٬۰۰۰ تومان').first()).toBeVisible();
  await page.getByText('وصول قطعی و خرید به تفکیک روز').click();
  await expect(page.getByRole('table', { name: 'مقایسهٔ روزانه' })).toBeVisible();
  await comparison.scrollIntoViewIfNeeded();
  await page.screenshot({ path: testInfo.outputPath('festival-comparison.png') });
  const nav = page.getByRole('navigation', { name: 'بخش‌های گزارش' });
  await nav.getByRole('link', { name: 'واریانت‌ها' }).click();
  await expect(page.getByText('REPORT-RING-52')).toBeVisible();
  await page.getByRole('link', { name: 'ارزش', exact: true }).click();
  await expect(page).toHaveURL(/sortBy=amount/);
  const csvHref = await page
    .getByRole('link', { name: 'دانلود CSV نتایج فیلترشده' })
    .getAttribute('href');
  expect(csvHref).toContain('section=variants');
  expect(csvHref).toContain('sortBy=amount');
  const csv = await page.request.get(new URL(csvHref!, adminOrigin).href);
  expect(csv.status()).toBe(200);
  expect(csv.headers()['cache-control']).toBe('private, no-store');
  expect(await csv.text()).toContain('REPORT-RING-52');
  expect(await csv.text()).toContain('3000000');
  const formulaCsv = await page.request.get(`${exportUrl}?section=variants&product=csv-formula`);
  expect(await formulaCsv.text()).toContain(`"'=SUM(1,2)"`);
  expect((await page.request.get(`${exportUrl}?product=csv-too-many`)).status()).toBe(422);

  const dailyHref = await page
    .getByRole('link', { name: 'دانلود CSV روند روزانه' })
    .getAttribute('href');
  const dailyCsv = await page.request.get(new URL(dailyHref!, adminOrigin).href);
  expect(await dailyCsv.text()).toContain('"2026-12-19",0,0,125000');

  await nav.getByRole('link', { name: 'سفارش‌ها', exact: true }).click();
  await expect(page.getByRole('link', { name: 'HS-T39-001' })).toHaveAttribute(
    'href',
    '/orders?orderId=30000000-0000-4000-8000-000000000001',
  );
  await expect(page.getByRole('columnheader', { name: 'ارزش اقلام مرتبط' })).toBeVisible();
  await nav.getByRole('link', { name: 'مرجوعی و بازپرداخت' }).click();
  await expect(page.getByText('تأیید بازپرداخت')).toBeVisible();
  await expect(page.getByText('۱۲۵٬۰۰۰ تومان').last()).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
  await page.context().clearCookies();
  await signInAdmin(page, '/campaigns/festivals', '09120000003');
  expect((await page.request.get(exportUrl)).status()).toBe(403);
});

test('admin smoke refreshes festival alerts and keeps the last successful data on error', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000025';
  const base = `/campaigns/festivals/${id}`;
  const endpoint = `/api/campaigns/${id}/operations/health`;
  let mode: 'backend' | 'failure' | 'resolved' = 'backend';
  let requests = 0;
  await page.clock.install();
  await page.route(
    (url) => url.pathname === endpoint,
    (route) => {
      requests++;
      if (mode === 'backend') return route.continue();
      if (mode === 'failure') return route.fulfill({ status: 502, json: {} });
      return route.fulfill({
        json: {
          checkedAt: '2026-12-19T13:00:00Z',
          canReadBudget: true,
          alerts: [{ code: 'QUOTA_LOW', severity: 'BUSINESS', count: 1 }],
        },
      });
    },
  );
  await signInAdmin(page, base, '09120000002');
  await page.setViewportSize({
    width:
      testInfo.project.name === 'Mobile Chrome'
        ? 320
        : testInfo.project.name === 'Tablet Chrome'
          ? 768
          : 1440,
    height: 900,
  });
  const list = page.getByRole('list', { name: 'هشدارهای اولویت‌دار فعالیت' });
  const reconciliation = list.getByRole('listitem').filter({ hasText: 'نیازمند تطبیق پرداخت' });
  await expect(reconciliation.getByText('بحرانی', { exact: true })).toBeVisible();
  await expect(reconciliation.getByRole('link')).toHaveAttribute(
    'href',
    `${base}?step=orders&orderState=RECONCILIATION#campaign-orders`,
  );
  const quota = list.getByRole('listitem').filter({ hasText: 'سهمیه رو به اتمام است' });
  await expect(quota.getByRole('link')).toHaveAttribute(
    'href',
    `${base}?step=promotion&activity=70000000-0000-4000-8000-000000000026&offerStep=quota`,
  );
  await page.getByText('آستانه‌های هشدار در این مرورگر').click();
  await page.getByRole('combobox', { name: 'آستانهٔ ماندهٔ سهمیه' }).click();
  const configured = page.waitForRequest((request) => {
    const url = new URL(request.url());
    return url.pathname === endpoint && url.searchParams.get('quotaPercent') === '30';
  });
  await page.getByRole('option', { name: '۳۰٪', exact: true }).click();
  await configured;
  const refresh = page.getByRole('button', { name: 'به‌روزرسانی هشدارها' });
  await expect(refresh).toBeEnabled();
  const checkedAt = page
    .getByRole('status')
    .filter({ hasText: 'آخرین دریافت موفق' })
    .locator('time');
  const previous = await checkedAt.getAttribute('datetime');
  mode = 'failure';
  const before = requests;
  await page.clock.fastForward(106_000);
  await expect(page.getByText('دادهٔ کهنه', { exact: true })).toBeVisible();
  expect(requests - before).toBe(1);
  await expect(reconciliation).toBeVisible();
  await expect(checkedAt).toHaveAttribute('datetime', previous!);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('festival-health-stale.png') });
  mode = 'resolved';
  await refresh.click();
  await expect(reconciliation).toHaveCount(0);
  await expect(quota).toBeVisible();
  await expect(page.getByText('دادهٔ کهنه', { exact: true })).toHaveCount(0);
  await expect(checkedAt).toHaveAttribute('datetime', '2026-12-19T13:00:00Z');
  await recordView(
    page,
    testInfo,
    errors.filter((error) => !error.includes(endpoint) || !error.includes('502')),
  );
});

test('admin smoke keeps festival operations private for settings-only readers', async ({
  page,
}) => {
  const id = '70000000-0000-4000-8000-000000000025';
  const offerId = '70000000-0000-4000-8000-000000000026';
  const path = `/campaigns/festivals/${id}`;
  await signInAdmin(page, '/campaigns/festivals', '09120000003');
  await page.getByRole('link', { name: 'جشنوارهٔ آزمایشی', exact: true }).click();
  await expect(page).toHaveURL(
    `${adminOrigin}/campaigns/festivals/70000000-0000-4000-8000-000000000017`,
  );
  await expect(page.getByRole('link', { name: 'نمای کلی', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.goto(`${adminOrigin}${path}`);
  const health = await page.request.get(`${adminOrigin}/api/campaigns/${id}/operations/health`);
  expect(health.status()).toBe(403);
  await expect(page.getByRole('link', { name: 'نمای کلی', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('link', { name: 'سفارش‌ها', exact: true })).toHaveCount(0);
  await expect(page.getByText('HS-T37-001')).toHaveCount(0);
  await page.goto(`${adminOrigin}${path}?step=orders`);
  await expect(
    page.getByText('مشاهدهٔ مرکز عملیات به دسترسی خواندن سفارش‌ها نیاز دارد.'),
  ).toBeVisible();
  await page.goto(`${adminOrigin}${path}?step=promotion&activity=${offerId}&offerStep=quota`);
  await expect(page.getByRole('link', { name: 'سهمیه و پیش‌نمایش قیمت' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ثبت گروهی سهمیه' })).toHaveCount(0);
  await page.goto(
    `${adminOrigin}${path}?step=promotion&activity=70000000-0000-4000-8000-000000000016`,
  );
  await expect(
    page.getByText('این پیشنهاد در فهرست پیشنهادهای متصل به جشنواره در دسترس نیست.'),
  ).toBeVisible();
});

test('admin smoke submits a festival extension in Tehran time', async ({ page }, testInfo) => {
  const errors = await observePage(page);
  const id = '70000000-0000-4000-8000-000000000017';
  await signInAdmin(page, `/campaigns/festivals/${id}?step=review`);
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
  const themeAlias = await page.request.get(`${adminOrigin}/campaigns/themes`, { maxRedirects: 0 });
  const themeLocation = themeAlias.headers().location;
  if (themeLocation) {
    expect(themeAlias.status()).toBe(307);
    expect(new URL(themeLocation, adminOrigin).pathname).toBe('/campaigns/festivals/themes');
  } else {
    expect(themeAlias.status()).toBe(200);
    expect(await themeAlias.text()).toContain(
      'NEXT_REDIRECT;replace;/campaigns/festivals/themes;307;',
    );
  }
  await page.goto(`${adminOrigin}/campaigns/festivals/themes`);
  await expect(current).toHaveText('جشنواره‌های فروش');
  await page.goto(`${adminOrigin}/campaigns?id=70000000-0000-4000-8000-000000000017&step=review`);
  await expect(page).toHaveURL(
    `${adminOrigin}/campaigns/festivals/70000000-0000-4000-8000-000000000017?step=review`,
  );
  await expect(
    page.getByRole('navigation', { name: 'مدیریت جشنواره' }).locator('[aria-current]'),
  ).toHaveText('انتشار و تاریخچه');
  await expect(page.getByText('شرایط «زمان‌بندی دوباره» برقرار است.')).toBeVisible();
  await waitForClientHydration(page);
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

test('admin smoke manages campaign rows and reads version history without raw records', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const draftId = '70000000-0000-4000-8000-000000000020';
  const endedId = '70000000-0000-4000-8000-000000000021';
  await signInAdmin(page, '/campaigns/sales');
  await waitForClientHydration(page);
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  if (testInfo.project.name === 'Mobile Chrome') {
    await expect(page.getByRole('region', { name: 'کارت‌های فعالیت کمپین' })).toBeVisible();
  } else {
    await expect(page.getByRole('table', { name: 'فعالیت‌های کمپین' })).toBeVisible();
  }
  await expect(page.getByRole('term').filter({ hasText: 'کل نتایج' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'اقدامات پیشنهاد نقره' }).click();
  await expect(page.getByRole('menuitem', { name: 'ویرایش فعالیت فعال' })).toHaveAttribute(
    'href',
    '/campaigns/sales?id=70000000-0000-4000-8000-000000000019#campaign-live-edit',
  );
  await page.keyboard.press('Escape');
  const draftActions = page.getByRole('button', { name: 'اقدامات پیش‌نویس بدون وابستگی' });
  await draftActions.focus();
  await draftActions.press('Enter');
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem', { name: 'ویرایش پیش‌نویس' })).toHaveAttribute(
    'href',
    `/campaigns/sales?id=${draftId}&edit=1`,
  );
  await expect(menu.getByRole('menuitem', { name: 'بایگانی فعالیت' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'تکثیر به پیش‌نویس' }).click();
  const copy = page.getByRole('dialog', { name: 'تکثیر به پیش‌نویس' });
  await expect(copy.getByRole('button', { name: 'زمان آغاز نسخهٔ تازه' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(copy).toHaveCount(0);
  await expect(draftActions).toBeFocused();

  await draftActions.click();
  await menu.getByRole('menuitem', { name: 'کنارگذاری پیش‌نویس' }).click();
  const discard = page.getByRole('dialog', { name: 'کنارگذاری پیش‌نویس' });
  await discard.getByRole('textbox', { name: 'دلیل کنارگذاری' }).fill('پیش‌نویس آزمایشی');
  const draftEndpoint = `/api/campaigns/${draftId}`;
  await page.route(`**${draftEndpoint}`, (route) => route.fulfill({ json: { id: draftId } }));
  const [discardRequest] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'DELETE' && request.url().endsWith(draftEndpoint),
    ),
    discard.getByRole('button', { name: 'تأیید کنارگذاری' }).click(),
  ]);
  expect(discardRequest.postDataJSON()).toMatchObject({
    reason: 'پیش‌نویس آزمایشی',
    expectedRevision: 3,
    requestId: expect.stringMatching(/^[0-9a-f-]{36}$/),
  });
  await expect(discard).toHaveCount(0);

  await page.getByRole('button', { name: 'اقدامات پیشنهاد پایان‌یافته' }).click();
  await expect(menu.getByRole('menuitem', { name: 'ویرایش پیش‌نویس' })).toHaveCount(0);
  await expect(menu.getByRole('menuitem', { name: 'مدیریت وضعیت' })).toHaveCount(0);
  await menu.getByRole('menuitem', { name: 'بایگانی فعالیت' }).click();
  const archive = page.getByRole('dialog', { name: 'بایگانی فعالیت' });
  const archiveEndpoint = `/api/campaigns/${endedId}/transitions`;
  await page.route(`**${archiveEndpoint}`, (route) => route.fulfill({ json: { id: endedId } }));
  const [archiveRequest] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith(archiveEndpoint),
    ),
    archive.getByRole('button', { name: 'تأیید بایگانی' }).click(),
  ]);
  expect(archiveRequest.postDataJSON()).toMatchObject({ action: 'ARCHIVE', expectedRevision: 3 });
  await expect(archive).toHaveCount(0);
  await recordView(page, testInfo, errors);

  await page.goto(`${adminOrigin}/campaigns/festivals?status=PAUSED&page=2`);
  const festival = page.getByRole('link', { name: 'جشنوارهٔ آزمایشی' });
  await expect(festival).toBeVisible();
  await festival.click();
  await expect(page.getByRole('link', { name: 'بازگشت به جشنواره‌های فروش' })).toHaveAttribute(
    'href',
    '/campaigns/festivals?status=PAUSED&page=2',
  );
  await page
    .getByRole('navigation', { name: 'مدیریت جشنواره', exact: true })
    .getByRole('link', { name: 'انتشار و تاریخچه' })
    .click();
  await page.locator('#campaign-history summary').click();
  const history = page.locator('#campaign-history');
  await expect(history.getByText('اعمال‌کننده مدیر آزمایشی')).toBeVisible();
  await expect(history.getByText('قبل زمان‌بندی‌شده')).toBeVisible();
  await expect(history.getByText('بعد متوقف')).toBeVisible();
  await expect(history.getByText('شناسه فنی آزمایشی')).toHaveCount(0);
  await expect(history.getByText('جزئیات فنی نسخه')).toHaveCount(0);
});

test('admin smoke filters management lists and hides write actions from a reader', async ({
  page,
}) => {
  await signInAdmin(page, '/campaigns/sales', '09120000003');
  await waitForClientHydration(page);
  await expect(page.getByRole('link', { name: 'پیشنهاد فروش جدید' })).toHaveCount(0);
  await page.getByRole('button', { name: 'اقدامات پیش‌نویس بدون وابستگی' }).click();
  const menu = page.getByRole('menu');
  await expect(menu.getByRole('menuitem')).toHaveCount(1);
  await expect(menu.getByRole('menuitem', { name: 'مشاهدهٔ جزئیات' })).toBeVisible();
  await page.keyboard.press('Escape');

  const reversed = new URLSearchParams({
    fromTehran: '1405/09/25 13:00',
    toTehran: '1405/09/24 13:00',
  });
  await page.goto(`${adminOrigin}/campaigns/marketing?${reversed}`);
  await expect(
    page.getByText('فیلترها را بررسی کنید. پایان بازه باید پس از آغاز آن باشد.'),
  ).toBeVisible();
  const later = new URLSearchParams({ fromTehran: '1499/01/01 00:00' });
  await page.goto(`${adminOrigin}/campaigns/festivals?${later}`);
  await expect(
    page.getByRole('heading', { name: 'فعالیتی مطابق این فیلترها پیدا نشد' }),
  ).toBeVisible();
  await expect(page.getByRole('link', { name: 'نمایش همهٔ فعالیت‌ها' })).toBeVisible();
  const broken = new URLSearchParams({ q: 'خطای آزمایشی' });
  await page.goto(`${adminOrigin}/campaigns/marketing?${broken}`);
  await expect(page.getByText('دریافت فهرست کمپین‌ها ممکن نشد.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'تلاش دوباره' })).toBeVisible();
});

test('admin smoke uses the marketing overview, monthly calendar and finance report', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  const base = '/campaigns?day=2026-12-16';
  await signInAdmin(page, base, '09120000002');
  await waitForClientHydration(page);
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  await expect(page.getByRole('link', { name: '۳۰ روز اخیر' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await page.getByRole('button', { name: 'ایجاد فعالیت' }).click();
  await expect(page.getByRole('menuitem', { name: 'پیشنهاد فروش جدید' })).toHaveAttribute(
    'href',
    '/campaigns/sales?create=sales',
  );
  await page.keyboard.press('Escape');
  await expect(page.getByText('۰ تومان', { exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'هشدارهای اولویت‌دار' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'بررسی وضعیت جشنوارهٔ آزمایشی' })).toHaveAttribute(
    'href',
    '/campaigns/festivals?id=70000000-0000-4000-8000-000000000017&step=review#campaign-actions',
  );
  await expect(page.getByText('فعالیت‌های مرتبط', { exact: true })).toBeVisible();
  await page.getByRole('combobox', { name: 'شاخص روند' }).click();
  await page.getByRole('option', { name: 'هزینهٔ تبلیغات ثبت‌شده' }).click();
  await page.getByText('جدول داده‌های روند', { exact: true }).click();
  await expect(page.getByRole('table').getByText('۰ تومان', { exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'تقویم کامل' }).click();
  await expect(page.getByRole('heading', { name: 'تقویم کامل فعالیت‌ها' })).toBeVisible();
  await page.getByRole('link', { name: 'ماهانه' }).click();
  await expect(page.getByRole('list', { name: 'روزهای ماه' })).toBeVisible();
  await page.getByRole('combobox', { name: 'نوع فعالیت' }).click();
  await page.getByRole('option', { name: 'کمپین‌های بازاریابی' }).click();
  await page.getByRole('button', { name: 'اعمال فیلتر تقویم' }).click();
  await expect(
    page.getByText('در این بازه، فعالیتی با فیلترهای انتخابی ثبت نشده است.'),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.goto(`${adminOrigin}${base}&period=custom&from=2026-10-02&to=2026-10-02`);
  await expect(page.getByText('هزینه‌ای ثبت نشده', { exact: true })).toBeVisible();
  await page.goto(`${adminOrigin}${base}&period=custom&from=2026-10-01&to=2026-10-01`);
  await expect(page.getByText('گزارش عملکرد در دسترس نیست.')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'تقویم فعالیت‌ها' })).toBeVisible();
  await page.goto(`${adminOrigin}${base}`);
  await waitForClientHydration(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke keeps calendar access for campaign readers without finance', async ({ page }) => {
  await signInAdmin(page, '/campaigns?day=2026-12-16', '09120000003');
  await expect(
    page.getByText('نمایش شاخص‌های مالی به مجوز مشاهدهٔ گزارش مالی نیاز دارد.'),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'تقویم فعالیت‌ها' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'گزارش تفصیلی همین بازه' })).toHaveCount(0);
});

test('admin smoke manages festival theme cards and immutable library versions', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/festivals/themes');
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  for (const preset of ['بلک فرایدی', 'یلدا', 'نوروز', 'مناسبت ویژه']) {
    await expect(page.getByRole('heading', { name: preset, exact: true })).toBeVisible();
    await expect(page.getByRole('img', { name: `پیش‌نمایش رنگ‌های ${preset}` })).toBeVisible();
  }
  await page.screenshot({
    path: testInfo.outputPath('festival-theme-cards.png'),
    animations: 'disabled',
  });
  const baseTheme = page.getByRole('button', { name: 'مشاهده نوروز', exact: true });
  await baseTheme.focus();
  await baseTheme.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('heading', { name: 'نوروز' })).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'حذف تم' })).toHaveCount(0);
  await expect(dialog.getByRole('button', { name: 'بایگانی تم' })).toHaveCount(0);
  await dialog.getByRole('button', { name: 'تکثیر تم' }).click();
  const editor = dialog.getByRole('region', { name: 'ویرایشگر تم' });
  const canvas = editor.getByLabel('پس‌زمینه', { exact: true });
  const foreground = editor.getByLabel('متن', { exact: true });
  const initialBackground = await canvas.inputValue();
  const originalShell = await page
    .locator('main')
    .evaluate((node) => getComputedStyle(node).backgroundColor);
  const desktops = editor.locator('[data-theme-sample="desktop"]');
  const mobiles = editor.locator('[data-theme-sample="mobile"]');
  await foreground.fill(initialBackground);
  await expect(editor.getByRole('alert')).toContainText('برای ذخیره، کنتراست را اصلاح کنید');
  await expect(dialog.getByRole('button', { name: 'ذخیرهٔ تم', exact: true })).toBeDisabled();
  await editor.getByRole('button', { name: 'بازنشانی تم' }).click();
  await expect(editor.getByRole('alert')).toHaveCount(0);
  await canvas.fill('#ddeedd');
  for (const sample of [desktops, mobiles])
    await expect(sample).toHaveCSS('background-color', 'rgb(221, 238, 221)');
  await editor.getByText('ظاهر کارت محصولات جشنواره', { exact: true }).click();
  await editor.getByLabel('حاشیهٔ کارت', { exact: true }).fill('#ffffff');
  await expect(editor.getByText('هشدار کنتراست')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'ذخیرهٔ تم', exact: true })).toBeEnabled();
  await editor.getByRole('checkbox', { name: 'نمایش توضیح کوتاه محصول' }).uncheck();
  await expect(desktops.getByText('نقرهٔ ۹۲۵ با پرداخت براق')).toHaveCount(0);
  await editor.getByRole('button', { name: 'بازنشانی ظاهر کارت' }).click();
  await expect(desktops.getByText('نقرهٔ ۹۲۵ با پرداخت براق')).toHaveCount(2);
  const full = editor.getByRole('button', { name: 'پیش‌نمایش تمام‌صفحه' });
  await full.focus();
  await full.press('Enter');
  const fullscreen = page.getByRole('dialog', { name: 'پیش‌نمایش تمام‌صفحهٔ تم' });
  await expect(fullscreen.locator('[data-theme-sample]')).toHaveCount(2);
  await fullscreen.getByRole('button', { name: 'اسلاید بعدی نمونه' }).press('Enter');
  await expect(fullscreen.getByText('زیورآلات نقره', { exact: true })).toHaveCount(2);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('festival-theme-fullscreen.png'),
    animations: 'disabled',
  });
  await page.keyboard.press('Escape');
  await expect(fullscreen).toBeHidden();
  await expect(full).toBeFocused();
  expect(
    await page.locator('main').evaluate((node) => getComputedStyle(node).backgroundColor),
  ).toBe(originalShell);
  await editor.getByRole('button', { name: 'بازنشانی تم' }).click();
  await expect(canvas).toHaveValue(initialBackground);
  const name = `تم نسخه‌بندی ${testInfo.project.name}`;
  await dialog.getByRole('textbox', { name: 'نام تم' }).fill(name);
  await dialog.getByRole('button', { name: 'ذخیرهٔ تم', exact: true }).click();
  await expect(dialog.getByText('نسخهٔ ۱ ذخیره شد.')).toBeVisible();
  await dialog.getByRole('button', { name: 'ساخت نسخهٔ جدید' }).click();
  await dialog.getByRole('textbox', { name: 'توضیحات' }).fill('نسخهٔ دوم آزمون');
  await dialog.getByRole('button', { name: 'ذخیرهٔ نسخهٔ جدید' }).click();
  await expect(dialog.getByText('نسخهٔ ۲ ذخیره شد.')).toBeVisible();
  await dialog.getByRole('button', { name: 'بستن', exact: true }).click();

  await page.getByRole('button', { name: `نسخه‌های ${name}` }).click();
  await page.getByRole('button', { name: 'مشاهده نسخهٔ ۱', exact: true }).click();
  await expect(dialog.getByText('نسخهٔ ۱', { exact: true })).toBeVisible();
  await expect(dialog.getByText('نسخهٔ دوم آزمون')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'بایگانی تم', exact: true }).click();
  await dialog.getByRole('button', { name: 'تأیید بایگانی' }).click();
  await expect(dialog.getByText('تم بایگانی شد.')).toBeVisible();
  await dialog.getByRole('button', { name: 'بستن', exact: true }).click();
  await page.getByRole('combobox', { name: 'وضعیت تم' }).click();
  await page.getByRole('option', { name: 'بایگانی‌شده', exact: true }).click();
  const archived = page.getByRole('button', { name: `مشاهده ${name}`, exact: true });
  await archived.click();
  await dialog.getByRole('button', { name: 'حذف تم', exact: true }).click();
  await expect(dialog.getByText(/برای همیشه حذف می‌شوند/)).toBeVisible();
  await dialog.getByRole('button', { name: 'انصراف', exact: true }).click();
  await expect(dialog.getByRole('heading', { name })).toBeVisible();
  await dialog.getByRole('button', { name: 'حذف تم', exact: true }).click();
  await dialog.getByRole('button', { name: 'حذف قطعی' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText('تم حذف شد.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'ساخت تم' })).toBeFocused();
  await expect(archived).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke saves, resumes and reviews the eight-step festival wizard', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/festivals?create=1');
  await waitForClientHydration(page);
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  const steps = page.getByRole('navigation', { name: 'مراحل جشنواره' });
  const labels = [
    'اطلاعات و زمان‌بندی',
    'محصولات و مجموعه',
    'شرایط فروش',
    'تم جشنواره',
    'طراحی لندینگ',
    'جایگاه‌های نمایش',
    'بازاریابی اختیاری',
    'بازبینی و انتشار',
  ];
  await expect(steps.getByRole('listitem')).toHaveText(labels.map((label) => new RegExp(label)));
  const name = `جشنوارهٔ مرحله‌ای ${testInfo.project.name}`;
  const slug = `festival-wizard-${testInfo.project.name.toLowerCase().replaceAll(' ', '-')}`;
  await page.getByRole('textbox', { name: /نام داخلی جشنواره/ }).fill(name);
  for (const [label, day] of [
    ['زمان آغاز', 4],
    ['زمان پایان', 5],
  ] as const) {
    await page.getByRole('button', { name: label }).click();
    const calendar = page.getByRole('dialog');
    await calendar.locator('button[data-day]').nth(day).click();
    await calendar.getByRole('button', { name: 'تأیید انتخاب' }).click();
  }
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page.getByRole('textbox', { name: /عنوان عمومی/ })).toBeFocused();
  const publicTitle = 'عنوان مستقل در فروشگاه';
  await page.getByRole('textbox', { name: /عنوان عمومی/ }).fill(publicTitle);
  await page.getByRole('textbox', { name: /توضیح عمومی/ }).fill('متن معرفی عمومی برای فروشگاه');
  await page.getByRole('textbox', { name: 'بخش پایانی نشانی' }).fill(slug);
  await page.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }).click();
  await expect(page).toHaveURL(/id=.*&step=basics/);
  const draftUrl = new URL(page.url());
  const id = draftUrl.searchParams.get('id');
  await expect(page.getByRole('textbox', { name: 'بخش پایانی نشانی' })).toHaveValue(slug);
  await page.screenshot({
    path: testInfo.outputPath('festival-basics.png'),
    animations: 'disabled',
    caret: 'initial',
  });
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page).toHaveURL(/step=products/);
  await expect(
    page.getByRole('textbox', { name: /عنوان عمومی|عنوان صفحه|اسلاگ صفحه/ }),
  ).toHaveCount(0);
  const minimum = page.getByRole('textbox', { name: 'حداقل موجودی قابل فروش' });
  await minimum.fill('۳');
  const leaveDialog = page.waitForEvent('dialog');
  const backClick = page.getByRole('link', { name: 'مرحلهٔ قبل' }).click();
  const leave = await leaveDialog;
  expect(leave.message()).toContain('تغییرات ذخیره‌نشده');
  await leave.dismiss();
  await backClick;
  await expect(page).toHaveURL(/step=products/);
  await expect(minimum).toHaveValue('۳');

  const browserBackDialog = page.waitForEvent('dialog');
  await page.evaluate(() => window.history.back());
  await (await browserBackDialog).dismiss();
  await expect(page).toHaveURL(/step=products/);
  await expect(minimum).toHaveValue('۳');
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page).toHaveURL(/step=promotion/);
  await page.getByRole('link', { name: 'مرحلهٔ قبل' }).click();
  await expect(minimum).toHaveValue('۳');
  await steps.getByRole('link', { name: /تم جشنواره/ }).click();
  await expect(page.getByText('الگوی پایهٔ خنثی')).toBeVisible();
  await expect(page.getByLabel('پس‌زمینه', { exact: true })).toHaveValue('#f8f6f3');
  await page.getByRole('button', { name: 'انتخاب تم از کتابخانه' }).click();
  const themePicker = page.getByRole('dialog', { name: 'انتخاب تم جشنواره' });
  await themePicker.getByRole('button', { name: 'انتخاب نوروز', exact: true }).click();
  await expect(page.getByText('الگوی پایهٔ نوروز · نسخهٔ ۱')).toBeVisible();
  const themeEditor = page.getByRole('region', { name: 'ویرایشگر تم' });
  await expect(themeEditor.locator('[data-theme-sample]')).toHaveCount(2);
  await themeEditor.getByText('پس‌زمینه و حرکت', { exact: true }).click();
  await page.getByRole('combobox', { name: 'نقش پس‌زمینه' }).click();
  await page.getByRole('option', { name: 'نقطه‌ای' }).click();
  await page.getByRole('checkbox', { name: 'ذخیرهٔ یک تم جدید در کتابخانه' }).check();
  const newTheme = `تم ویزارد ${testInfo.project.name}`;
  await page.getByRole('textbox', { name: 'نام تم جدید' }).fill(newTheme);
  const savedTheme = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === `/api/campaigns/${id}/design`,
  );
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  expect((await savedTheme).postDataJSON()).toMatchObject({
    saveThemeAs: newTheme,
    themeSource: { name: 'نوروز', version: 1 },
  });
  await expect(page).toHaveURL(/step=landing/);
  await expect(page.getByRole('heading', { name: 'طراحی صفحهٔ جشنواره' })).toBeVisible();
  await expect(
    page.getByRole('textbox', { name: /عنوان صفحه|اسلاگ صفحه|داستان یا توضیح/ }),
  ).toHaveCount(0);
  const designer = page.getByRole('region', { name: 'طراح سکشن‌های جشنواره' });
  const list = designer.getByRole('list', { name: 'ترتیب بخش‌های جشنواره' });
  const settings = designer.getByRole('region', { name: 'تنظیمات بخش', exact: true });
  const canvas = designer.getByRole('region', { name: 'پیش‌نمایش چیدمان' });
  const settingsToggle = designer.getByRole('button', { name: 'تنظیمات بخش', exact: true });
  await expect(designer.getByRole('button', { name: 'کتابخانهٔ بخش‌ها' })).toBeVisible();
  if (testInfo.project.name === 'Desktop Chrome') {
    const [right, center, left] = await Promise.all([
      designer.getByRole('region', { name: 'فهرست بخش‌ها' }).boundingBox(),
      canvas.boundingBox(),
      settings.boundingBox(),
    ]);
    expect(right!.x).toBeGreaterThan(center!.x);
    expect(center!.x).toBeGreaterThan(left!.x);
  }
  await settingsToggle.click();
  await expect(settingsToggle).toHaveAttribute('aria-expanded', 'false');
  await canvas.getByRole('button', { name: 'انتخاب معرفی جشنواره در پیش‌نمایش' }).click();
  await expect(settings.getByRole('heading', { name: 'تنظیمات معرفی جشنواره' })).toBeFocused();
  await designer.getByRole('button', { name: 'کتابخانهٔ بخش‌ها' }).press('Enter');
  const library = page.getByRole('dialog', { name: 'کتابخانهٔ بخش‌های جشنواره' });
  await expect(library.getByRole('button', { name: 'افزودن همهٔ محصولات' })).toBeDisabled();
  await library.getByRole('button', { name: 'افزودن مزیت‌های جشنواره' }).click();
  await expect(library).toBeHidden();
  await settings.getByRole('textbox', { name: 'توضیح بخش' }).fill('مزیت قابل نمایش');
  const first = list
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'انتخاب مزیت‌های جشنواره', exact: true }) });
  const firstId = await first.getAttribute('data-section-id');
  await settings.getByRole('button', { name: 'تکثیر بخش' }).click();
  await settings.getByRole('textbox', { name: 'عنوان بخش' }).fill('مزیت دوم');
  const duplicate = list
    .getByRole('listitem')
    .filter({ has: page.getByRole('button', { name: 'انتخاب مزیت دوم', exact: true }) });
  const duplicateId = await duplicate.getAttribute('data-section-id');
  expect(duplicateId).not.toBe(firstId);
  await expect(settings.getByRole('textbox', { name: 'توضیح بخش' })).toHaveValue('مزیت قابل نمایش');
  await settings.getByRole('checkbox', { name: 'نمایش بخش در فروشگاه' }).uncheck();
  await expect(canvas.getByRole('button', { name: 'انتخاب مزیت دوم در پیش‌نمایش' })).toHaveCount(0);
  await duplicate.getByRole('button', { name: 'بردن مزیت دوم به بالا' }).press('Enter');
  await expect(list.getByRole('listitem').nth(4)).toHaveAttribute('data-section-id', duplicateId!);
  const target = list.getByRole('listitem').nth(2);
  if (testInfo.project.name === 'Desktop Chrome') {
    await first.locator('[data-section-drag]').dragTo(target);
  } else {
    const drag = await page.evaluateHandle(() => new DataTransfer());
    await first.locator('[data-section-drag]').dispatchEvent('dragstart', { dataTransfer: drag });
    await target.dispatchEvent('dragover', { dataTransfer: drag });
    await target.dispatchEvent('drop', { dataTransfer: drag });
    await first.locator('[data-section-drag]').dispatchEvent('dragend', { dataTransfer: drag });
    await drag.dispose();
  }
  await expect(list.getByRole('listitem').nth(2)).toHaveAttribute('data-section-id', firstId!);
  const fullDesigner = designer.getByRole('button', { name: 'پیش‌نمایش تمام‌صفحهٔ طرح' });
  await fullDesigner.press('Enter');
  const fullLayout = page.getByRole('dialog', { name: 'پیش‌نمایش تمام‌صفحهٔ طرح' });
  await expect(fullLayout.getByText('مزیت‌های جشنواره')).toBeVisible();
  await expect(fullLayout.getByText('مزیت دوم')).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.keyboard.press('Escape');
  await expect(fullDesigner).toBeFocused();
  const collapseList = designer.getByRole('button', { name: 'فهرست بخش‌ها', exact: true });
  await collapseList.click();
  await expect(list).toBeHidden();
  await collapseList.click();
  await expect(list).toBeVisible();
  await list.getByRole('button', { name: 'انتخاب زمان باقی‌مانده', exact: true }).click();
  await settings.getByText('زمان‌بندی پیشرفته', { exact: false }).click();
  await expect(settings.getByText('زمان آغاز سکشن', { exact: true })).toBeVisible();
  await settings.getByRole('combobox', { name: 'منبع زمان پایان تایمر' }).click();
  await page.getByRole('option', { name: 'تاریخ و ساعت اختصاصی' }).click();
  await expect(settings.getByText('زمان پایان اختصاصی تایمر', { exact: true })).toBeVisible();
  await settings.getByRole('combobox', { name: 'منبع زمان پایان تایمر' }).click();
  await page.getByRole('option', { name: 'پایان جشنواره' }).click();

  await list.getByRole('button', { name: 'انتخاب اسلایدهای آغاز صفحه', exact: true }).click();
  await settings.getByRole('button', { name: 'افزودن اسلاید' }).click();
  await settings.getByRole('textbox', { name: 'عنوان اسلاید' }).fill('هدیهٔ آزمون');
  await settings.getByRole('textbox', { name: 'متن دکمه' }).fill('مزیت‌ها');
  await settings.getByRole('combobox', { name: 'مقصد دکمه' }).click();
  await expect(page.getByRole('option', { name: 'مسیر دستی (پیشرفته)' })).toBeVisible();
  await page.getByRole('option', { name: 'بخش «مزیت‌های جشنواره»' }).click();
  const desktopArt = {
    id: '22222222-3333-4444-8555-666666666666',
    mimeType: 'image/png',
    altText: 'تصویر دسکتاپ',
    url: 'http://127.0.0.1:4311/media/silver-ring.png',
  };
  await page.route('**/api/campaigns/media', (route) => route.fulfill({ json: desktopArt }));
  await settings
    .locator('input[type="file"]')
    .first()
    .setInputFiles({
      name: 'festival.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0yQAAAAASUVORK5CYII=',
        'base64',
      ),
    });
  await expect(settings.getByRole('button', { name: 'حذف تصویر' })).toBeVisible();
  await settings
    .getByRole('textbox', { name: 'متن جایگزین برای تصویر دسکتاپ' })
    .fill('هدیهٔ روی قاب');
  await settings.getByRole('combobox', { name: 'شیوهٔ نمایش تصویر' }).click();
  await page.getByRole('option', { name: 'نمایش کامل تصویر' }).click();
  await expect(settings.getByRole('img', { name: 'هدیهٔ روی قاب' }).first()).toHaveClass(
    /object-contain/,
  );
  await settings.getByRole('checkbox', { name: 'نمایش عنوان و متن روی تصویر' }).uncheck();
  await settings.getByRole('checkbox', { name: 'نمایش دکمهٔ اسلاید' }).uncheck();
  await settings.getByRole('combobox', { name: 'پوشش روی تصویر اسلاید' }).click();
  await page.getByRole('option', { name: 'پوشش پررنگ' }).click();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('festival-media-settings.png'),
    fullPage: true,
  });

  await list.getByRole('button', { name: 'انتخاب همهٔ محصولات', exact: true }).click();
  const publishProducts = settings.getByRole('checkbox', { name: 'نمایش بخش در فروشگاه' });
  await expect(publishProducts).toBeDisabled();
  await settings.getByRole('combobox', { name: 'جایگزین فهرست محصولات' }).click();
  await page.getByRole('option', { name: 'فهرست عمومی محصولات فروشگاه' }).click();
  await publishProducts.uncheck();
  await page.route(`**/api/campaigns/${id}/design/preview`, (route) =>
    route.fulfill({ json: { design: { sections: [{ id: 'countdown', empty: true }] } } }),
  );
  await canvas.getByRole('button', { name: 'بررسی محتوای بخش‌ها' }).click();
  await expect(list.getByText('بدون محتوای قابل نمایش')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('festival-layout-designer.png'),
    animations: 'disabled',
  });
  const previewRoute = `**/api/campaigns/${id}/design/preview`;
  await page.unroute(previewRoute);
  let previewRequests = 0;
  let returnError = false;
  await page.route(previewRoute, async (route) => {
    previewRequests += 1;
    if (returnError)
      return route.fulfill({
        status: 400,
        json: {
          success: false,
          error: { message: 'Keep section dates inside the campaign window.' },
        },
      });
    const draft = route.request().postDataJSON();
    return route.fulfill({
      json: {
        campaignId: id,
        slug: 'fixture-festival-preview',
        title: publicTitle,
        story: 'معرفی نمونه',
        endsAt: '2099-12-17T17:00:00.000Z',
        previewTime: '2099-12-17T16:00:00.000Z',
        timing: draft.timing,
        design: {
          theme: draft.theme,
          sections: draft.sections.filter(
            ({ enabled, kind }: { enabled: boolean; kind: string }) =>
              enabled &&
              kind === 'HIGHLIGHTS' &&
              draft.timing !== 'BEFORE' &&
              draft.timing !== 'AFTER',
          ),
        },
        products: { items: [], total: 0, page: 1, totalPages: 0 },
      },
    });
  });

  await list.getByRole('button', { name: 'انتخاب مزیت‌های جشنواره', exact: true }).click();
  const openPreview = page.waitForEvent('popup');
  await canvas.getByRole('button', { name: 'باز کردن پیش‌نمایش زنده' }).click();
  const popup = await openPreview;
  const frame = popup.frameLocator('iframe');
  await expect(frame.getByRole('heading', { name: 'مزیت‌های جشنواره' })).toBeVisible();
  const sectionName = settings.getByRole('textbox', { name: 'عنوان بخش' });
  const callsBeforeTyping = previewRequests;
  for (const value of ['مزیت اولیه', 'مزیت ویرایش‌شده', 'مزیت ذخیره‌نشده'])
    await sectionName.fill(value);
  await expect(frame.getByRole('heading', { name: 'مزیت ذخیره‌نشده' })).toBeVisible();
  expect(previewRequests).toBe(callsBeforeTyping + 1);

  await list.getByRole('button', { name: 'انتخاب معرفی جشنواره' }).click();
  await settingsToggle.click();
  await frame.getByRole('heading', { name: 'مزیت ذخیره‌نشده' }).click();
  await expect(settings.getByRole('heading', { name: 'تنظیمات مزیت ذخیره‌نشده' })).toBeVisible();
  const selectedInPreview = frame.getByRole('button', {
    name: 'انتخاب بخش «مزیت ذخیره‌نشده» در پنل',
  });
  await expect(selectedInPreview).toHaveAttribute('aria-pressed', 'true');
  await list.getByRole('button', { name: 'انتخاب معرفی جشنواره' }).click();
  await expect(selectedInPreview).toHaveAttribute('aria-pressed', 'false');
  await selectedInPreview.press('Enter');
  await expect(settings.getByRole('heading', { name: 'تنظیمات مزیت ذخیره‌نشده' })).toBeVisible();

  const timing = canvas.getByRole('combobox', { name: 'زمان پیش‌نمایش جشنواره' });
  const timingExamples = [
    ['قبل از شروع', 'پیش‌نمایش قبل از شروع جشنواره'],
    ['هنگام آغاز', 'پیش‌نمایش هنگام آغاز جشنواره'],
    ['بعد از پایان', 'پیش‌نمایش بعد از پایان جشنواره'],
  ];
  for (const [option, label] of timingExamples) {
    await timing.click();
    await page.getByRole('option', { name: option, exact: true }).click();
    await expect(frame.getByText(label)).toBeVisible();
  }
  await timing.click();
  await page.getByRole('option', { name: 'همهٔ بخش‌های طرح', exact: true }).click();
  await expect(frame.getByRole('heading', { name: 'مزیت ذخیره‌نشده' })).toBeVisible();
  returnError = true;
  await sectionName.fill('تلاش ناموفق');
  await expect(
    popup.getByRole('status').filter({ hasText: 'زمان هر بخش باید داخل بازهٔ کمپین باشد.' }),
  ).toBeVisible();
  await expect(frame.getByRole('heading', { name: 'مزیت ذخیره‌نشده' })).toBeVisible();
  returnError = false;
  await canvas.getByRole('button', { name: 'تلاش دوباره' }).click();
  await expect(frame.getByRole('heading', { name: 'تلاش ناموفق' })).toBeVisible();
  await sectionName.fill('مزیت‌های جشنواره');
  await expect(frame.getByRole('heading', { name: 'مزیت‌های جشنواره' })).toBeVisible();
  await popup.getByRole('button', { name: 'موبایل', exact: true }).click();
  await expect(popup.locator('iframe')).toHaveCSS('width', '390px');
  await popup.screenshot({ path: testInfo.outputPath('festival-live-preview.png') });
  await popup.close();
  const savedLayout = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === `/api/campaigns/${id}/design`,
  );
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page).toHaveURL(/step=placements/);
  const { sections: storedSections, productFallbackPath } = (await savedLayout).postDataJSON();
  expect(productFallbackPath).toBe('/products');
  expect(storedSections[0].slides).toMatchObject([
    {
      fit: 'CONTAIN',
      showText: false,
      showAction: false,
      overlay: 'STRONG',
      mediaId: desktopArt.id,
      desktopAlt: 'هدیهٔ روی قاب',
      actionPath: `#festival-section-${firstId}`,
    },
  ]);
  expect(storedSections.find(({ kind }: { kind: string }) => kind === 'PRODUCTS').enabled).toBe(
    false,
  );
  expect(storedSections[2]).toMatchObject({ id: firstId, kind: 'HIGHLIGHTS', enabled: true });
  expect(storedSections[5]).toMatchObject({ id: duplicateId, kind: 'HIGHLIGHTS', enabled: false });

  const homepageSlide = page.getByRole('checkbox', { name: 'اسلایدر اصلی صفحهٔ نخست' });
  await homepageSlide.check();
  await page.getByLabel('شمارهٔ اسلاید در صفحهٔ نخست').fill('2');
  await expect(page.getByLabel('شمارهٔ اسلاید در صفحهٔ نخست')).toHaveValue('2');
  await expectNoHorizontalOverflow(page);
  await page.screenshot({ path: testInfo.outputPath('festival-placement-admin.png') });
  await homepageSlide.uncheck();

  const catalogPlacement = page.getByRole('checkbox', { name: 'کاتالوگ محصولات', exact: true });
  await catalogPlacement.check();
  const catalogSettings = catalogPlacement.locator('xpath=../..');
  await catalogSettings.getByLabel('درصد پوشش پشت نوشته').fill('0');
  await catalogSettings.getByRole('checkbox', { name: 'نمایش دکمه', exact: true }).uncheck();
  await page.getByRole('checkbox', { name: 'منوی بالای فروشگاه' }).check();
  const savedPlacements = page.waitForRequest(
    (request) =>
      request.method() === 'PUT' &&
      new URL(request.url()).pathname === `/api/campaigns/${id}/landing`,
  );
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  expect((await savedPlacements).postDataJSON().placements).toEqual(
    expect.arrayContaining([
      expect.objectContaining({
        slot: 'CATALOG',
        appearance: expect.objectContaining({
          display: expect.objectContaining({ textBackgroundOpacity: 0, showCta: false }),
        }),
      }),
    ]),
  );
  await expect(page).toHaveURL(/step=marketing/);
  await expect(page.getByRole('heading', { name: 'بازاریابی اختیاری' })).toBeVisible();
  await page.getByRole('link', { name: 'عبور و بازبینی' }).click();
  await expect(page).toHaveURL(/step=review/);
  await expect(page.getByText(publicTitle, { exact: false }).first()).toBeVisible();
  await expect(page.getByRole('button', { name: 'باز کردن پیش‌نمایش زنده' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('link', { name: 'بازگشت به جشنواره‌های فروش' }).click();
  await page.getByRole('link', { name, exact: true }).click();
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/festivals?id=${id}&step=review`);
  const approve = page.getByRole('button', { name: 'تأیید پیش‌نویس', exact: true });
  const blockerLink = page.getByRole('link', { name: 'مشاهدهٔ محصولات و مجموعه' });
  await expect(blockerLink).toBeVisible();
  await expect(approve).toBeDisabled();
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('festival-review-blocked.png'),
    animations: 'disabled',
  });
  await blockerLink.click();
  await expect(page).toHaveURL(/step=products/);
  await minimum.fill('۱');
  await page.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }).click();
  await expect(page.getByText('تنظیمات ذخیره شد.')).toBeVisible();
  await steps.getByRole('link', { name: /بازبینی و انتشار/ }).click();
  await expect(approve).toBeEnabled();
  await expect(page.getByRole('link', { name: 'مشاهدهٔ بازاریابی اختیاری' })).toBeVisible();
  await approve.click();
  const managementPath = `/campaigns/festivals/${id}`;
  await expect(page).toHaveURL(`${adminOrigin}${managementPath}?step=review`);
  const tabs = page.getByRole('navigation', { name: 'مدیریت جشنواره' });
  await expect(steps).toHaveCount(0);
  await expect(tabs.locator('[aria-current]')).toHaveText('انتشار و تاریخچه');
  await page.getByRole('radio', { name: 'انتشار فوری' }).check();
  await expect(page.getByRole('button', { name: 'انتشار فوری' })).toBeDisabled();
  await expect(page.getByRole('link', { name: 'مشاهدهٔ اطلاعات و زمان‌بندی' })).toBeVisible();
  await tabs.getByRole('link', { name: 'طراحی و نمایش' }).click();
  await expect(page).toHaveURL(`${adminOrigin}${managementPath}?step=landing`);
  await expect(page.getByRole('heading', { name: 'طراحی صفحهٔ جشنواره' })).toBeVisible();
  await expect(list.getByRole('listitem').nth(2)).toHaveAttribute('data-section-id', firstId!);
  await expect(list.getByRole('listitem').nth(5)).toHaveAttribute('data-section-id', duplicateId!);
  await expect(settings.getByRole('textbox', { name: 'عنوان بخش' })).toBeDisabled();
  await expect(designer.getByRole('button', { name: 'کتابخانهٔ بخش‌ها' })).toHaveCount(0);
  await expect(
    page.getByRole('textbox', { name: /عنوان صفحه|اسلاگ صفحه|داستان یا توضیح/ }),
  ).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ذخیره و ادامه' })).toHaveCount(0);
  await tabs.getByRole('link', { name: 'انتشار و تاریخچه' }).click();
  const schedule = page.getByRole('button', { name: 'زمان‌بندی انتشار', exact: true });
  await expect(schedule).toBeEnabled();
  await schedule.click();
  await expect(page.getByRole('radio', { name: 'انتشار فوری' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'مشاهدهٔ اطلاعات و زمان‌بندی' })).toBeVisible();
  await page.getByRole('button', { name: 'تکثیر به پیش‌نویس', exact: true }).click();
  const copy = page.getByRole('dialog', { name: 'تکثیر به پیش‌نویس' });
  await expect(copy.getByRole('button', { name: 'زمان آغاز نسخهٔ تازه' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expectNoHorizontalOverflow(page);
  // The scenario deliberately returns one validation error to exercise retry.
  const previewError = `${adminOrigin}/api/campaigns/${id}/design/preview: Failed to load resource: the server responded with a status of 400 (Bad Request)`;
  expect(errors.filter((error) => error === previewError)).toHaveLength(1);
  await recordView(
    page,
    testInfo,
    errors.filter((error) => error !== previewError),
  );
});

test('admin smoke gives festival readers read-only navigation and public identity', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(
    page,
    '/campaigns/festivals/70000000-0000-4000-8000-000000000017?step=basics',
    '09120000003',
  );
  await expect(page.getByRole('textbox', { name: /عنوان عمومی/ })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'ذخیره و ادامه' })).toHaveCount(0);
  const management = page.getByRole('navigation', { name: 'مدیریت جشنواره' });
  await expect(management.getByRole('link', { name: 'سفارش‌ها', exact: true })).toHaveCount(0);
  await expect(management.getByRole('link', { name: 'لینک ردیابی' })).toHaveCount(0);
  await management.getByRole('link', { name: 'بازاریابی', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'بازاریابی اختیاری' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'ساخت لینک ردیابی' })).toHaveCount(0);
  await page.goto(`${adminOrigin}/campaigns/festivals/themes`);
  await page.getByRole('button', { name: 'مشاهده یلدا', exact: true }).click();
  await expect(page.getByRole('dialog').getByRole('heading', { name: 'یلدا' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تکثیر تم' })).toHaveCount(0);
  const removal = await page.request.delete(`${adminOrigin}/api/festival-themes`, {
    data: { name: 'یلدا', expectedVersion: 1, expectedUpdatedAt: '2026-12-16T00:00:00.000Z' },
  });
  expect(removal.status()).toBe(403);
  await page.getByRole('button', { name: 'بستن', exact: true }).click();
  await recordView(page, testInfo, errors);
});

test('admin smoke configures festival membership and works on related activities inside the wizard', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/festivals');
  await waitForClientHydration(page);
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  const suffix = testInfo.project.name.toLowerCase().replaceAll(' ', '-');
  const headers = { Origin: adminOrigin };
  const slug = `festival-membership-${suffix}`;
  const draft = {
    name: `جشنوارهٔ گروه ${suffix}`,
    goal: 'آزمون',
    message: 'آزمون',
    allProducts: true,
    productSlugs: [],
    categorySlugs: [],
    budgetToman: 0,
    startsTehran: '1405/09/24 13:00',
    endsTehran: '1405/09/26 13:00',
    bannerEnabled: false,
    bannerPriority: 0,
  };
  const create = await page.request.post(`${adminOrigin}/api/campaigns`, {
    headers,
    data: {
      ...draft,
      slug,
      kind: 'FESTIVAL',
      activityVersion: 2,
      festivalPage: {
        slug,
        title: 'جشنوارهٔ آزمون عضویت',
        seoMode: 'TEMPORARY',
        story: 'معرفی جشنواره',
      },
    },
  });
  expect(create.ok()).toBe(true);
  const { id } = await create.json();
  const festival = `${adminOrigin}/campaigns/festivals?id=${id}`;
  const existingName = `پیشنهاد مستقل ${suffix}`;
  const existing = await page.request.post(`${adminOrigin}/api/campaigns`, {
    headers,
    data: {
      ...draft,
      name: existingName,
      slug: `festival-existing-sale-${suffix}`,
      managementPurpose: 'SALES',
      activityVersion: 2,
      salesScopeMode: null,
      allProducts: false,
    },
  });
  expect(existing.ok()).toBe(true);
  await page.goto(`${festival}&step=products`);
  const mode = page.getByRole('combobox', { name: 'روش عضویت محصولات' });
  await expect(mode).toHaveText('همهٔ محصولات');
  await mode.click();
  await page.getByRole('option', { name: 'انتخاب دستی' }).click();
  await expect(page.getByRole('combobox', { name: 'نوع گروه' })).toBeDisabled();
  await mode.click();
  await page.getByRole('option', { name: 'مجموعهٔ موجود', exact: true }).click();
  await page.getByText('انتخاب مجموعهٔ موجود', { exact: true }).click();
  await expect(page.getByText('مجموعهٔ نمونه')).toBeVisible();
  await page.getByRole('button', { name: 'انتخاب', exact: true }).click();
  await page.getByRole('checkbox', { name: 'نمایش محصولات ناموجود در فروشگاه' }).check();
  const [saved] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === 'PUT' && request.url().endsWith(`/api/campaigns/${id}/landing`),
    ),
    page.getByRole('button', { name: 'ذخیره و ادامه' }).click(),
  ]);
  expect(saved.postDataJSON().festivalMembership).toMatchObject({
    mode: 'EXISTING',
    sourceId: '70000000-0000-4000-8000-000000000017',
    showOutOfStock: true,
  });
  await expect(page).toHaveURL(`${festival}&step=promotion`);
  await expect(page.getByText(/جشنواره می‌تواند بدون تخفیف منتشر شود/)).toBeVisible();
  await expect(page.getByRole('textbox', { name: /سقف کل بودجه/ })).toHaveCount(0);
  await page.getByText('انتخاب پیشنهاد فروش موجود', { exact: true }).click();
  await page.getByRole('searchbox', { name: 'جست‌وجوی پیش‌نویس قابل اتصال' }).fill(existingName);
  await page.getByRole('button', { name: 'اتصال به جشنواره', exact: true }).click();
  await expect(page.getByRole('link', { name: existingName, exact: true })).toBeVisible();
  await page.getByRole('link', { name: 'ساخت پیشنهاد فروش' }).click();
  await expect(page).toHaveURL(/step=promotion&activity=new/);
  await page.getByRole('textbox', { name: 'نام پیشنهاد' }).fill('پیشنهاد درون جشنواره');
  await page.getByRole('textbox', { name: 'هدف' }).fill('آزمون گردش درجا');
  const [offer] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/api/campaigns'),
    ),
    page.getByRole('button', { name: 'ذخیره و ادامه' }).click(),
  ]);
  expect(offer.postDataJSON()).toMatchObject({ salesFestivalId: id, activityVersion: 2 });
  await expect(page).toHaveURL(/offerStep=products/);
  await page.getByRole('combobox', { name: 'محدودهٔ محصولات' }).click();
  await page.getByRole('option', { name: 'همهٔ محصولات', exact: true }).click();
  await page.getByRole('combobox', { name: 'نوع دامنه' }).click();
  await page.getByRole('option', { name: /پویا/ }).click();
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page).toHaveURL(/step=promotion&activity=.*&offerStep=budget/);
  await page.getByRole('textbox', { name: /سقف بودجهٔ تخفیف/ }).fill('100000');
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page).toHaveURL(/step=promotion&activity=.*&offerStep=promotion/);
  await page
    .getByRole('navigation', { name: 'مراحل پیشنهاد فروش' })
    .getByRole('link', { name: 'سهمیه و پیش‌نمایش قیمت' })
    .click();
  await expect(page).toHaveURL(/step=promotion&activity=.*&offerStep=quota/);
  await page.getByRole('link', { name: 'بازگشت به پیشنهادهای جشنواره' }).click();
  await expect(page.getByRole('link', { name: 'پیشنهاد درون جشنواره' })).toBeVisible();
  await page
    .getByRole('navigation', { name: 'مراحل جشنواره' })
    .getByRole('link', { name: /بازاریابی اختیاری/ })
    .click();
  await page.getByRole('link', { name: 'ساخت کمپین بازاریابی' }).click();
  await page.getByRole('textbox', { name: /نام کمپین/ }).fill('بازاریابی درون جشنواره');
  const [marketing] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url().endsWith('/api/campaigns'),
    ),
    page.getByRole('button', { name: 'ذخیرهٔ پیش‌نویس' }).click(),
  ]);
  expect(marketing.postDataJSON()).toMatchObject({ marketing: { relatedFestivalId: id } });
  await expect(page.getByRole('link', { name: 'بازاریابی درون جشنواره' })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('admin smoke saves and resumes the six-step sales offer wizard', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/sales?create=sales');
  await waitForClientHydration(page);
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  const steps = page.getByRole('navigation', { name: 'مراحل پیشنهاد فروش' });
  await expect(steps.getByRole('listitem')).toHaveCount(6);
  await expect(steps.getByText('اطلاعات و زمان‌بندی')).toHaveAttribute('aria-current', 'step');
  await expect(steps.getByText('انتخاب محصولات')).toHaveAttribute('aria-disabled', 'true');
  const name = `پیشنهاد آزمون ویزارد ${testInfo.project.name}`;
  await page.getByRole('textbox', { name: 'نام پیشنهاد' }).fill(name);
  await page.getByRole('textbox', { name: 'هدف' }).fill('انتخاب و ذخیرهٔ محصولات بین صفحات');
  for (const [label, day] of [
    ['زمان آغاز', 4],
    ['زمان پایان', 5],
  ] as const) {
    await page.getByRole('button', { name: label }).click();
    const calendar = page.getByRole('dialog');
    await calendar.locator('button[data-day]').nth(day).click();
    await calendar.getByRole('button', { name: 'تأیید انتخاب' }).click();
  }
  const [creation] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'POST' && request.url() === `${adminOrigin}/api/campaigns`,
    ),
    page.getByRole('button', { name: 'ذخیره و ادامه' }).click(),
  ]);
  expect(creation.postDataJSON()).toMatchObject({
    activityVersion: 2,
    salesScopeMode: null,
    allProducts: false,
    productSlugs: [],
    categorySlugs: [],
  });
  await expect(page).toHaveURL(/step=products/);
  await expect(steps.getByRole('link', { name: 'انتخاب محصولات' })).toHaveAttribute(
    'aria-current',
    'step',
  );
  const target = page.getByRole('combobox', { name: 'محدودهٔ محصولات' });
  await expect(target).toHaveText('محدوده را انتخاب کنید');
  await page.getByRole('button', { name: 'ذخیره و ادامه' }).click();
  await expect(page.getByText('محدودهٔ محصولات را انتخاب کنید.')).toBeVisible();
  await expect(target).toBeFocused();
  await target.click();
  await page.getByRole('option', { name: 'انتخاب دسته‌بندی‌ها' }).click();
  await page.locator('summary').filter({ hasText: 'انتخاب دسته‌بندی‌ها' }).click();
  await expect(page.getByRole('checkbox', { name: /انگشتر/ })).toBeVisible();
  await target.click();
  await page.getByRole('option', { name: 'انتخاب دستی محصولات' }).click();
  await page.getByRole('combobox', { name: 'نوع دامنه' }).click();
  await page.getByRole('option', { name: 'ثابت بر اساس محصولات فعلی' }).click();
  const results = page.getByRole('list', { name: 'نتایج جست‌وجوی محصول' });
  await expect(results.getByRole('img', { name: 'انگشتر نمونه' })).toHaveCount(12);
  await results.getByText('۱ واریانت فعال').first().click();
  await expect(results.getByText('WIZARD-RING-1', { exact: true })).toBeVisible();
  await expect(results.getByText('۵۰۰٬۰۰۰ تومان').first()).toBeVisible();
  for (let index = 0; index < 5; index++) {
    if (index > 0) await page.getByRole('button', { name: 'صفحهٔ بعد' }).click();
    await expect(
      results.getByText(`انگشتر آزمون ${index * 12 + 1}`, { exact: true }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'انتخاب محصولات این صفحه' }).click();
  }
  await page.getByRole('combobox', { name: 'موجودی' }).click();
  await page.getByRole('option', { name: 'موجود', exact: true }).click();
  await expect(results.getByText('انگشتر آزمون 1', { exact: true })).toBeVisible();
  await expect(
    results.getByRole('button', { name: 'انتخاب انگشتر آزمون 1', exact: true }),
  ).toBeDisabled();
  await expect(results.getByText('انگشتر آزمون 2', { exact: true })).toHaveCount(0);
  await page.getByRole('searchbox', { name: 'جست‌وجوی محصول' }).fill('انگشتر آزمون 71');
  await expect(results.getByText('انگشتر آزمون 71', { exact: true })).toBeVisible();
  await expect(results.getByText('انگشتر آزمون 1', { exact: true })).toHaveCount(0);
  const [update] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === 'PATCH' && /\/api\/campaigns\/[0-9a-f-]+$/.test(request.url()),
    ),
    page.getByRole('button', { name: 'ذخیره و ادامه' }).click(),
  ]);
  expect(update.postDataJSON()).toMatchObject({
    salesScopeMode: 'FIXED',
    allProducts: false,
    expectedRevision: 1,
    productSlugs: Array.from({ length: 60 }, (_, index) => `wizard-ring-${index + 1}`),
  });
  await expect(page).toHaveURL(/step=budget/);
  await expect(page.getByRole('heading', { name: 'بودجه و مخاطبان' })).toBeVisible();
  await page.getByRole('link', { name: 'مرحلهٔ قبل' }).click();
  const selected = page.getByRole('list', { name: 'محصولات انتخاب‌شده' });
  await expect(selected.getByRole('listitem')).toHaveCount(60);
  await expect(selected.getByText('انگشتر آزمون 60', { exact: true })).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'نوع دامنه' })).toHaveText(
    'ثابت بر اساس محصولات فعلی',
  );
  await page.getByRole('link', { name: 'بازگشت به کمپین‌ها و پیشنهادهای فروش' }).click();
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/sales`);
  await page.getByRole('link', { name }).click();
  await expect(page).toHaveURL(/step=products/);
  await expect(selected.getByText('انگشتر آزمون 60', { exact: true })).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await steps.getByRole('link', { name: 'قانون تخفیف و قیمت' }).click();
  await expect(
    page.getByText(/نوع دامنهٔ ثبت‌شده در مرحلهٔ انتخاب محصولات ثابت است/),
  ).toBeVisible();
  await page.getByRole('link', { name: 'مرحلهٔ بعد' }).click();
  await expect(page.getByRole('heading', { name: 'سهمیه و فروش دستی' })).toBeVisible();
  await expect(
    page.getByRole('heading', { name: 'پیش‌نمایش قیمت محصول و واریانت‌ها' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'مرحلهٔ بعد' }).click();
  await expect(page.getByRole('heading', { name: 'بودجه و پیش‌نمایش تخفیف' })).toBeVisible();
  await steps.getByRole('link', { name: 'انتخاب محصولات' }).click();
  await expect(selected.getByText('انگشتر آزمون 60', { exact: true })).toBeVisible();
  await recordView(page, testInfo, errors);
});

test('admin smoke keeps the sales offer wizard read-only for a campaign reader', async ({
  page,
}) => {
  await signInAdmin(page, '/campaigns/sales?create=sales', '09120000003');
  await expect(page.getByRole('navigation', { name: 'مراحل پیشنهاد فروش' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'پیشنهاد فروش جدید' })).toHaveCount(0);
  const response = await page.request.post(`${adminOrigin}/api/campaigns`, {
    headers: { Origin: adminOrigin },
    data: { activityVersion: 2 },
  });
  expect(response.status()).toBe(403);
});

test('admin smoke previews group prices and saves shared and variant quotas', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/sales');
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  const draft = {
    name: `آزمون قیمت و سهمیه ${testInfo.project.name}`,
    goal: 'آزمون گروهی',
    message: 'آزمون گروهی',
    allProducts: false,
    productSlugs: [],
    categorySlugs: [],
    budgetToman: 1_000_000,
    startsTehran: '1405/09/24 13:00',
    endsTehran: '1405/09/25 13:00',
    bannerPriority: 0,
    bannerEnabled: false,
    audience: 'ALL_CUSTOMERS',
  };
  const create = await page.request.post(`${adminOrigin}/api/campaigns`, {
    headers: { Origin: adminOrigin },
    data: {
      ...draft,
      slug: `offer-price-${testInfo.project.name.toLowerCase().replaceAll(' ', '-')}`,
      managementPurpose: 'SALES',
      activityVersion: 2,
      salesScopeMode: null,
    },
  });
  expect(create.ok()).toBe(true);
  const { id } = await create.json();
  const update = await page.request.patch(`${adminOrigin}/api/campaigns/${id}`, {
    headers: { Origin: adminOrigin },
    data: {
      ...draft,
      productSlugs: ['wizard-ring-1', 'wizard-ring-2'],
      salesScopeMode: 'DYNAMIC',
      expectedRevision: 1,
    },
  });
  expect(update.ok()).toBe(true);
  await page.goto(`${adminOrigin}/campaigns/sales?id=${id}&step=promotion`);
  await waitForClientHydration(page);
  await page.getByRole('combobox', { name: 'نوع تخفیف' }).click();
  await page.getByRole('option', { name: 'قیمت ویژه', exact: true }).click();
  await page.getByRole('textbox', { name: 'سقف مبلغ هر سفارش (تومان)' }).fill('1000000');
  await page.getByRole('combobox', { name: 'روش اعمال پیشنهاد' }).click();
  await page.getByRole('option', { name: 'با کد تخفیف' }).click();
  await page.getByRole('textbox', { name: 'کد تخفیف' }).fill('GROUP25');
  const prices = page.getByRole('region', { name: 'قیمت ویژهٔ محصول و واریانت‌ها' });
  await prices.getByRole('button', { name: 'جست‌وجوی محصولات' }).click();
  await prices.getByRole('button', { name: 'انتخاب انگشتر آزمون 1', exact: true }).click();
  await prices.getByRole('button', { name: 'انتخاب انگشتر آزمون 2', exact: true }).click();
  await prices.getByRole('textbox', { name: 'درصد گروهی' }).fill('25');
  await prices.getByRole('button', { name: 'محاسبهٔ قیمت گروهی' }).click();
  const groupResult = page.getByRole('region', { name: 'نتیجهٔ پیش‌نمایش قیمت' });
  await expect(groupResult.getByRole('table')).toHaveCount(2);
  await expect(groupResult.getByText('مشروط', { exact: true })).toHaveCount(2);
  await expect(groupResult.getByText('کد تخفیف', { exact: true })).toHaveCount(2);
  await expect(groupResult.getByRole('columnheader', { name: 'درصد از قیمت پایه' })).toHaveCount(2);
  await prices.getByRole('button', { name: 'اعمال قیمت‌ها در فرم' }).click();
  const manualPrice = prices.getByRole('textbox', { name: 'انگشتر آزمون 1 · قیمت پیش‌فرض' });
  await manualPrice.focus();
  await manualPrice.fill('430000');
  await prices.getByRole('button', { name: 'پیش‌نمایش قانون فعلی فرم' }).click();
  const previewMoney = new Intl.NumberFormat('fa-IR').format(430000);
  await expect(
    groupResult.getByRole('table', { name: 'انگشتر آزمون 1' }).getByText(`${previewMoney} تومان`),
  ).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await groupResult.scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath('group-price-preview.png'),
    animations: 'disabled',
    caret: 'initial',
  });
  const [save] = await Promise.all([
    page.waitForRequest(
      (request) => request.method() === 'PUT' && request.url().endsWith(`/api/promotions/${id}`),
    ),
    page.getByRole('button', { name: 'ذخیرهٔ قانون تخفیف' }).click(),
  ]);
  expect(save.postDataJSON()).toMatchObject({
    kind: 'FIXED_PRICE',
    couponCode: 'GROUP25',
    v2Policy: {
      scopeMode: 'DYNAMIC',
      specialPrices: expect.arrayContaining([
        expect.objectContaining({ priceToman: 430000 }),
        expect.objectContaining({ priceToman: 450000 }),
      ]),
    },
  });
  await expect(page.getByRole('button', { name: 'ذخیرهٔ قانون تخفیف' })).toBeEnabled();
  await page.getByRole('link', { name: 'سهمیه و پیش‌نمایش قیمت' }).click();
  const quota = page
    .locator('section')
    .filter({ has: page.getByRole('heading', { name: 'ثبت گروهی سهمیه' }) });
  await quota.getByRole('button', { name: 'جست‌وجوی محصولات' }).click();
  for (const [label, target] of [
    ['1', 'سهمیهٔ مشترک محصول'],
    ['2', 'سایز ۵۲'],
  ] as const) {
    await quota.getByRole('button', { name: `انتخاب انگشتر آزمون ${label}`, exact: true }).click();
    await quota.getByRole('combobox', { name: `هدف سهمیهٔ انگشتر آزمون ${label}` }).click();
    await page.getByRole('option', { name: target, exact: true }).click();
    await quota.getByRole('button', { name: 'افزودن هدف سهمیه' }).click();
    await expect(
      quota.getByRole('textbox', { name: `سقف انگشتر آزمون ${label} · ${target}` }),
    ).toBeVisible();
  }
  await quota.getByRole('textbox', { name: 'سقف مشترک برای ردیف‌های انتخاب‌شده' }).fill('3');
  await quota.getByRole('button', { name: 'اعمال سقف در فرم' }).click();
  await quota.getByRole('textbox', { name: 'سقف انگشتر آزمون 2 · سایز ۵۲' }).fill('4');
  await quota.getByRole('textbox', { name: 'دلیل تغییر گروهی سهمیه' }).fill('ثبت سقف سهمیهٔ آزمون');
  const [batch] = await Promise.all([
    page.waitForRequest(
      (request) =>
        request.method() === 'PUT' && request.url().endsWith(`/api/campaigns/${id}/quotas`),
    ),
    quota.getByRole('button', { name: 'ذخیرهٔ گروهی سهمیه' }).click(),
  ]);
  const payload = batch.postDataJSON();
  expect(payload.items).toMatchObject([
    {
      slug: 'wizard-ring-1',
      expectedRevision: 0,
      manualSold: 0,
      limit: 3,
      requestId: expect.any(String),
    },
    {
      slug: 'wizard-ring-2',
      variantId: '90000000-0000-4000-8000-000000000052',
      expectedRevision: 0,
      manualSold: 0,
      limit: 4,
      requestId: expect.any(String),
    },
  ]);
  expect(payload.items[0].variantId).toBeUndefined();
  await expect(quota.getByRole('status')).toHaveText('۲ ردیف سهمیه ثبت شد.');
  await expectNoHorizontalOverflow(page);
  await quota.getByRole('heading', { name: 'ثبت گروهی سهمیه' }).scrollIntoViewIfNeeded();
  await recordView(page, testInfo, errors);
});

test('admin smoke reviews and publishes a sales offer with a conditional catalog page', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  await signInAdmin(page, '/campaigns/sales');
  if (testInfo.project.name === 'Mobile Chrome')
    await page.setViewportSize({ width: 320, height: 780 });
  const headers = { Origin: adminOrigin };
  const draft = {
    name: `پیشنهاد انتشار ${testInfo.project.name}`,
    goal: 'بررسی انتشار',
    message: 'آزمون انتشار',
    allProducts: false,
    productSlugs: [],
    categorySlugs: [],
    budgetToman: 1_000_000,
    startsTehran: '1405/09/24 13:00',
    endsTehran: '1405/09/26 13:00',
    bannerPriority: 0,
    bannerEnabled: false,
    audience: 'ALL_CUSTOMERS',
  };
  const suffix = testInfo.project.name.toLowerCase().replaceAll(' ', '-');
  const create = await page.request.post(`${adminOrigin}/api/campaigns`, {
    headers,
    data: {
      ...draft,
      slug: `offer-publish-${suffix}`,
      managementPurpose: 'SALES',
      activityVersion: 2,
      salesScopeMode: null,
    },
  });
  expect(create.ok()).toBe(true);
  const { id } = await create.json();
  const update = await page.request.patch(`${adminOrigin}/api/campaigns/${id}`, {
    headers,
    data: {
      ...draft,
      productSlugs: ['wizard-ring-1'],
      salesScopeMode: 'DYNAMIC',
      expectedRevision: 1,
    },
  });
  expect(update.ok()).toBe(true);
  await page.goto(`${adminOrigin}/campaigns/sales?id=${id}&step=review`);
  await waitForClientHydration(page);
  const checklist = page.getByRole('region', { name: 'چک‌لیست انتشار' });
  await expect(page.getByRole('button', { name: 'انتشار فوری', exact: true })).toBeDisabled();
  await expect(checklist.getByRole('link', { name: 'بازکردن بخش مربوط' })).toHaveAttribute(
    'href',
    `/campaigns/sales?id=${id}&step=promotion`,
  );
  await page.getByRole('radio', { name: 'زمان‌بندی انتشار' }).check();
  await expect(page.getByRole('button', { name: 'زمان‌بندی انتشار', exact: true })).toBeDisabled();
  const rule = await page.request.put(`${adminOrigin}/api/promotions/${id}`, {
    headers,
    data: {
      kind: 'PERCENT',
      value: 1000,
      minSubtotalToman: 1_000_000,
      maxDiscountToman: 500_000,
      maxDiscountBps: 5000,
      priority: 1,
      bundleProductSlugs: [],
      expectedVersion: 0,
      couponCode: 'T24-ONLY',
      v2Policy: { scopeMode: 'DYNAMIC' },
    },
  });
  expect(rule.ok()).toBe(true);
  await page.reload();
  await waitForClientHydration(page);
  await expect(checklist.getByText('شرایط این اقدام برقرار است.')).toBeVisible();
  await expect(checklist.getByText(/پیشنهاد فروش دیگری در این بازه/)).toBeVisible();
  await page.getByRole('checkbox', { name: 'صفحهٔ عمومی کاتالوگ داشته باشد' }).check();
  const title = 'پیشنهاد محدود انگشتر نقره';
  const slug = `catalog-offer-${suffix}`;
  await page.getByRole('textbox', { name: 'عنوان عمومی' }).fill(title);
  await page.getByRole('textbox', { name: 'بخش پایانی نشانی' }).fill(slug);
  await page
    .getByRole('textbox', { name: 'توضیح صفحه' })
    .fill('شرایط پیشنهاد در سبد خرید بررسی می‌شود.');
  await page.getByRole('checkbox', { name: 'نمایش شمارش معکوس تا پایان پیشنهاد' }).check();
  await expect(page.getByRole('heading', { name: 'پیش‌نمایش سربرگ صفحه' })).toBeVisible();
  const [savedPage] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.request().method() === 'PUT' &&
        response.url().endsWith(`/api/campaigns/${id}/sales-page`),
    ),
    page.getByRole('button', { name: 'ذخیرهٔ تنظیمات صفحهٔ عمومی' }).click(),
  ]);
  expect(savedPage.ok()).toBe(true);
  expect((await page.request.get(`/campaigns/${slug}`)).status()).toBe(404);
  await expect(page.getByRole('button', { name: 'انتشار فوری', exact: true })).toBeEnabled();
  await expectNoHorizontalOverflow(page);
  await page
    .getByRole('heading', { name: 'بازبینی و انتشار پیشنهاد فروش' })
    .scrollIntoViewIfNeeded();
  await page.screenshot({
    path: testInfo.outputPath('sales-review.png'),
    animations: 'disabled',
    caret: 'initial',
  });
  await page.getByRole('button', { name: 'انتشار فوری', exact: true }).click();
  await expect(page).toHaveURL(`${adminOrigin}/campaigns/sales/${id}`);
  const management = page.getByRole('navigation', { name: 'مدیریت پیشنهاد فروش' });
  await expect(management.getByRole('link', { name: 'وضعیت و سابقه' })).toBeVisible();
  await expect(page.getByRole('navigation', { name: 'مراحل پیشنهاد فروش' })).toHaveCount(0);
  await management.getByRole('link', { name: 'صفحهٔ عمومی', exact: true }).click();
  await expect(page.getByRole('link', { name: 'بازکردن صفحه در فروشگاه' })).toHaveAttribute(
    'href',
    `http://localhost:4310/campaigns/${slug}`,
  );
  await page.goto(`/campaigns/${slug}`);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'شرایط پیشنهاد فروش' }).getByText('نیاز به کد تخفیف'),
  ).toBeVisible();
  await expect(page.getByText('زمان باقی‌مانده تا پایان پیشنهاد')).toBeVisible();
  await expect(page.getByText('T24-ONLY', { exact: true })).toHaveCount(0);
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /noindex/);
  await expect(page.locator('link[rel=canonical]')).toHaveAttribute(
    'href',
    `http://localhost:4310/campaigns/${slug}`,
  );
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('phase F storefront guide is the final responsive homepage section', async ({ page }) => {
  await page.request.post(mockApiOrigin + '/__e2e/homepage-gift', { data: { withGuide: true } });
  try {
    await page.goto('/');
    const guide = page.getByRole('region', { name: 'دانستنی‌ها' });
    await expect(guide.getByRole('heading', { name: 'راهنمای نگهداری نقره' })).toBeVisible();
    await expect(guide.getByRole('link', { name: 'مشاهدهٔ همهٔ دانستنی‌ها' })).toHaveAttribute(
      'href',
      '/guide',
    );
    await expect(page.locator('main > section').last()).toHaveAttribute(
      'aria-labelledby',
      'homepage-guide-title',
    );
    await expectNoHorizontalOverflow(page);
  } finally {
    await page.request.post(mockApiOrigin + '/__e2e/homepage-gift', { data: {} });
  }
});

test('HG-BUG-027 admin order cards present identity and preserve planning controls', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  await signInAdmin(page, '/fulfillment/planning?q=HS-HG027', '09120000004');
  await waitForClientHydration(page);
  const first = page.getByRole('link', { name: 'HS-HG027-001' }).locator('xpath=ancestor::li[1]');
  const second = page.getByRole('link', { name: 'HS-HG027-002' }).locator('xpath=ancestor::li[1]');
  await expect(first.getByText('مریم حسینی‌نیا')).toBeVisible();
  await expect(first.getByText('گردنبند سفارشی')).toBeVisible();
  await expect(first.getByText(/۲ عدد.*۵۲.*براق/)).toBeVisible();
  await expect(first.getByText('سامان احمدوند')).toHaveCount(0);
  await expect(second.getByText('نگار رستمی')).toBeVisible();
  await expect(second.getByText('ثبت‌شده', { exact: true })).toBeVisible();
  const photo = first.locator('img');
  await expect(photo).toHaveCount(1);
  await photo.scrollIntoViewIfNeeded();
  await expect
    .poll(() => photo.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  await expectNoHorizontalOverflow(page);
  if (testInfo.project.name === 'Desktop Chrome') {
    const [imageBox, itemBox, planBox] = await Promise.all([
      photo.boundingBox(),
      first.getByText('گردنبند سفارشی').boundingBox(),
      first.getByText('پیشنهاد · در انتظار تأیید').boundingBox(),
    ]);
    expect(imageBox!.x).toBeGreaterThan(itemBox!.x);
    expect(itemBox!.x).toBeGreaterThan(planBox!.x);
  }
  const planningPreview =
    testInfo.project.name === 'Mobile Chrome'
      ? first
      : page.getByRole('region', { name: 'صف برنامه‌ریزی' });
  await planningPreview.screenshot({
    path: testInfo.outputPath('planning-cards.png'),
    animations: 'disabled',
  });
  const checkbox = first.getByRole('checkbox', { name: 'انتخاب سفارش HS-HG027-001' });
  await checkbox.focus();
  await page.keyboard.press('Space');
  await expect(checkbox).toBeChecked();
  await page.getByRole('button', { name: 'تأیید پیشنهادها' }).click();
  await expect(page.getByRole('dialog')).toContainText('HS-HG027-001');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('checkbox', { name: /انتخاب این صفحه/ }).check();
  await expect(second.getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: 'تعیین یا تغییر موعد' }).click();
  await expect(page.getByRole('dialog')).toContainText('۲ سفارش انتخاب شده');
  await expect(page.getByLabel('دلیل تغییر برنامه')).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto(adminOrigin + '/orders');
  await page.getByRole('searchbox', { name: 'جستجوی سفارش' }).fill('HS-HG027');
  await page.getByRole('button', { name: 'اعمال فیلتر' }).click();
  await expect(page).toHaveURL(/[?&]q=HS-HG027(?:&|$)/);
  const list = page.getByRole('region', { name: 'فهرست سفارش‌ها' });
  const card = list.getByRole('article').filter({ hasText: 'مریم حسینی‌نیا' });
  await expect(card.getByRole('heading', { name: 'مریم حسینی‌نیا' })).toBeVisible();
  await expect(card.getByText('۰۹۱۲۳۴۵۶۷۸۹')).toHaveCount(1);
  await expect(card.locator('time')).toBeVisible();
  await expect(card.getByText('HS-HG027-001')).toHaveCount(0);
  await expect(list.getByRole('heading', { name: 'نگار رستمی' })).toBeVisible();
  const listPreview = testInfo.project.name === 'Mobile Chrome' ? card : list;
  await listPreview.screenshot({
    path: testInfo.outputPath('order-cards.png'),
    animations: 'disabled',
  });
  const expand = card.getByRole('button', { name: 'باز کردن نمای سریع' });
  await expand.focus();
  await page.keyboard.press('Enter');
  await expect(card.getByText('شماره سفارش')).toBeVisible();
  await expect(card.getByText('HS-HG027-001')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('HG-BUG-033 fulfillment cards keep item snapshots and the existing queue controls', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  await signInAdmin(page, '/fulfillment?q=HS-HG033', '09120000004');
  await waitForClientHydration(page);

  const queue = page.getByRole('region', { name: 'صف سفارش‌ها' });
  const firstHeading = queue.getByRole('heading', { name: 'مریم حسینی‌نیا' });
  const first = firstHeading.locator('xpath=ancestor::li[1]');
  const second = queue
    .getByRole('heading', { name: 'نگار رستمی' })
    .locator('xpath=ancestor::li[1]');
  await expect(first.getByText('HS-HG033-001', { exact: true })).toBeVisible();
  await expect(first.getByText('سامان احمدوند')).toHaveCount(0);
  await expect(first.getByText(/۲ عدد.*۵۲.*براق/)).toBeVisible();
  await expect(first.getByText('گردنبند سفارشی')).toBeVisible();
  await expect(second.getByText('دستبند سفارشی')).toBeVisible();
  await expect(second.getByText('اینستاگرام', { exact: false })).toBeVisible();
  const thumbnail = first.locator('img');
  await expect(thumbnail).toHaveCount(1);
  await thumbnail.scrollIntoViewIfNeeded();
  await expect
    .poll(() => thumbnail.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  const number = first.getByText('HS-HG033-001', { exact: true });
  const fontSize = (target: typeof number) =>
    target.evaluate((element) => parseFloat(window.getComputedStyle(element).fontSize));
  expect(await fontSize(firstHeading)).toBeGreaterThan(await fontSize(number));
  if (testInfo.project.name === 'Desktop Chrome') {
    const imageBox = await thumbnail.boundingBox();
    const itemBox = await first.getByText('گردنبند سفارشی').boundingBox();
    const customerBox = await firstHeading.boundingBox();
    expect(imageBox!.x).toBeGreaterThan(itemBox!.x);
    expect(itemBox!.x).toBeGreaterThan(customerBox!.x);
  }
  await expectNoHorizontalOverflow(page);
  await first.screenshot({
    path: testInfo.outputPath('fulfillment-card.png'),
    animations: 'disabled',
  });

  const more = first.locator('summary').filter({ hasText: '۱ قلم دیگر' });
  const hiddenItem = first.getByText('گوشواره قلم سوم');
  await expect(hiddenItem).toBeHidden();
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(hiddenItem).toBeVisible();
  await more.press('Enter');
  await expect(hiddenItem).toBeHidden();

  await first.getByRole('button', { name: 'ثبت اختلال' }).click();
  await expect(page.getByRole('dialog')).toHaveAccessibleName('اختلال تأمین');
  await page.keyboard.press('Escape');
  await expect(first.getByRole('button', { name: 'ثبت اختلال' })).toBeFocused();
  await first.getByRole('button', { name: 'تأمین شد' }).click();
  await expect(page.getByRole('dialog')).toContainText('HS-HG033-001');
  await page.keyboard.press('Escape');
  await page.getByRole('checkbox', { name: /انتخاب سفارش‌های مجاز/ }).check();
  await expect(first.getByRole('checkbox')).toBeChecked();
  await expect(second.getByRole('checkbox')).toBeChecked();
  await page.getByRole('button', { name: 'تأیید تأمین گروهی' }).click();
  await expect(page.getByRole('dialog')).toContainText('HS-HG033-002');
  await page.keyboard.press('Escape');

  const tabs = page.getByRole('navigation', { name: 'نماهای تکمیل سفارش' });
  await tabs.getByRole('link', { name: 'نمای ارسال' }).click();
  await expect(first.getByRole('link', { name: 'مدیریت مرسوله' })).toBeVisible();
  await expect(first.getByText('گردنبند سفارشی')).toBeVisible();
  await tabs.getByRole('link', { name: 'همه سفارش‌ها' }).click();
  await expect(second.getByText('دستبند سفارشی')).toBeVisible();
  await tabs.getByRole('link', { name: 'تاریخچه' }).click();
  await expect(first.getByText('ارسال‌شده', { exact: true })).toBeVisible();
  await expect(first.getByRole('link', { name: 'سابقه عملیات' })).toBeVisible();
  await expect(first.getByRole('button', { name: 'تأمین شد' })).toHaveCount(0);
  await expect(first.getByText('گردنبند سفارشی')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('HG-BUG-033 workflow stays open as the order leaves the supply queue', async ({
  page,
}, testInfo) => {
  const errors = await observePage(page);
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  expect((await page.request.post(mockApiOrigin + '/__e2e/order-workflow')).ok()).toBe(true);
  await signInAdmin(page, '/fulfillment?q=HS-HG033-WORKFLOW', '09120000007');
  await waitForClientHydration(page);
  const queue = page.locator('section[aria-label="صف سفارش‌ها"]');
  const open = queue.getByRole('button', { name: 'مدیریت سفارش' });
  await open.click();
  const dialog = page.getByRole('dialog', { name: 'مریم حسینی‌نیا' });
  const stage = dialog.locator('[aria-current="step"]');
  await expect(stage).toContainText('تأمین');
  await expect(dialog.getByText('گردنبند سفارشی · ۱ عدد')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await dialog.screenshot({
    path: testInfo.outputPath('workflow-supply.png'),
    animations: 'disabled',
    style: 'nextjs-portal { visibility: hidden; }',
  });
  await page.keyboard.press('Escape');
  await expect(open).toBeFocused();
  await open.click();
  await dialog.getByRole('button', { name: 'اختلال تأمین', exact: true }).click();
  await dialog.getByLabel('دلیل اختلال').fill('تأخیر در تأمین چند قلم');
  await dialog.getByRole('button', { name: 'ثبت اختلال' }).click();
  await expect(dialog.getByText('تاریخ پیگیری را از امروز به بعد انتخاب کنید.')).toBeVisible();
  const followUp = dialog.getByRole('button', { name: 'موعد پیگیری' });
  await followUp.click();
  await expect(page.getByRole('dialog', { name: 'موعد پیگیری' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(followUp).toBeFocused();
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'تأیید تأمین کامل', exact: true }).click();
  await expect(dialog.getByRole('checkbox', { name: /ارسال پیامک/ })).toHaveCount(0);
  await dialog.getByLabel('یادداشت عملیات (اختیاری)').fill('تطبیق با فهرست خرید');
  const [supply] = await Promise.all([
    page.waitForRequest((request) => request.url().endsWith('/api/order-completion/supply')),
    dialog.getByRole('button', { name: 'ثبت تأمین' }).click(),
  ]);
  expect(supply.postDataJSON()).toMatchObject({ note: 'تطبیق با فهرست خرید' });
  await expect(stage).toContainText('مرسوله');
  await expect(queue.getByText('سفارشی برای فیلترهای انتخاب‌شده وجود ندارد.')).toBeVisible();
  await expect(dialog.getByLabel(/زمان تقریبی تحویل/)).toBeEmpty();
  await dialog.getByRole('button', { name: 'ساخت مرسوله' }).click();
  await expect(stage).toContainText('ارسال');
  const sms = dialog.getByRole('checkbox', { name: 'ارسال پیامک این مرحله به مشتری' });
  await expect(sms).toBeChecked();
  await sms.uncheck();
  await dialog.screenshot({
    path: testInfo.outputPath('workflow-dispatch.png'),
    animations: 'disabled',
    style: 'nextjs-portal { visibility: hidden; }',
  });
  const [dispatch] = await Promise.all([
    page.waitForRequest(
      (request) => request.url().endsWith('/dispatch') && request.method() === 'POST',
    ),
    dialog.getByRole('button', { name: 'تأیید ثبت ارسال' }).click(),
  ]);
  expect(dispatch.postDataJSON()).toMatchObject({ sendCustomerSms: false });
  await expect(stage).toContainText('تحویل');
  await expect(sms).toHaveCount(0);
  await dialog.getByRole('button', { name: 'ثبت تحویل به مشتری', exact: true }).click();
  await expect(sms).toBeChecked();
  await dialog.locator('form').getByRole('button', { name: 'ثبت تحویل به مشتری' }).click();
  await expect(dialog.getByText('سفارش تحویل شده است.')).toBeVisible();
  await expect(dialog.locator('[aria-current="step"]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(queue).toBeFocused();

  await page.getByRole('link', { name: 'تاریخچه', exact: true }).click();
  await queue.getByRole('button', { name: 'مدیریت سفارش' }).click();
  await expect(dialog.getByText('سفارش تحویل شده است.')).toBeVisible();
  await expect(dialog.getByRole('button', { name: 'ثبت تحویل به مشتری' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await page.goto(
    adminOrigin + '/fulfillment/shipping-tools?orderId=30000000-0000-4000-8000-000000000033',
  );
  await waitForClientHydration(page);
  const entry = page.getByRole('main').getByRole('button', { name: 'مدیریت سفارش', exact: true });
  await expect(entry).toBeVisible();
  await entry.click();
  await expect(dialog.getByText('سفارش تحویل شده است.')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(entry).toBeFocused();
  await expectNoHorizontalOverflow(page);
  await recordView(page, testInfo, errors);
});

test('phase F admin market rates stay compact and expose accessible controls', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  let showAvailableFirst = true;
  let showDashboardRates = false;
  const availableRate = {
    symbol: 'SILVER_925',
    unit: 'GRAM',
    status: 'FRESH',
    snapshot: {
      amountToman: '123456789012345',
      source: 'GTA_SILVER',
      observedAt: '2026-12-26T08:00:00Z',
    },
  };
  const unavailableRate = {
    symbol: 'SILVER_990',
    unit: 'GRAM',
    status: 'UNAVAILABLE',
    snapshot: null,
  };
  const dashboardRates = [
    {
      ...availableRate,
      snapshot: { ...availableRate.snapshot, amountToman: '366990' },
      status: 'STALE',
    },
    unavailableRate,
    ...[
      ['USD', 'DOLLAR', '292395'],
      ['GOLD_18', 'GRAM', '25840388'],
      ['GOLD_24', 'GRAM', '33669800'],
      ['SILVER_999', 'GRAM', '421280'],
      ['COIN_EMAMI', 'COIN', '255940500'],
      ['COIN_BAHAR', 'COIN', '250030000'],
      ['COIN_HALF', 'COIN', '133930000'],
      ['COIN_QUARTER', 'COIN', '73330000'],
    ].map(([symbol, unit, amountToman]) => ({
      symbol,
      unit,
      status: 'FRESH',
      snapshot: { ...availableRate.snapshot, source: 'NERKHARA', amountToman },
    })),
  ];
  await page.route('**/api/finance/market-rates', (route) =>
    route.fulfill({
      json: showDashboardRates
        ? dashboardRates
        : showAvailableFirst
          ? [availableRate, unavailableRate]
          : [unavailableRate, availableRate],
    }),
  );
  await page.route('**/api/finance/market-rates/history?*', (route) => {
    const { searchParams } = new URL(route.request().url());
    const rows =
      searchParams.get('symbol') === 'SILVER_925'
        ? Array.from({ length: 6 }, (_, index) => ({
            id: `rate-${index}`,
            amountToman: String([366990, 366871, 366475, 366965, 366180, 364925][index]),
            source: 'GTA_SILVER',
            observedAt: new Date(Date.UTC(2026, 11, 26, 8, 0) - index * 10 * 60_000).toISOString(),
            reason: null,
          }))
        : [];
    return route.fulfill({ json: rows });
  });
  await signInAdmin(page, '/inventory', '09120000002');
  const menu = page.getByRole('button', { name: 'بازکردن منوی مدیریت' });
  if (await menu.isVisible()) await menu.click();
  const widget = page.getByRole('region', { name: 'نرخ بازار' });
  await expect(widget).toBeVisible();
  await widget.getByRole('button', { name: 'توقف چرخش' }).click();
  await expect(widget).toHaveCSS('direction', 'rtl');
  const price = widget.getByText('۱۲۳٬۴۵۶٬۷۸۹٬۰۱۲٬۳۴۵', { exact: true });
  await expect(price).toBeVisible();
  await expect(price).toHaveCSS('font-size', '14px');
  await expect(price).toHaveCSS('font-weight', '700');
  const priceBox = (await price.boundingBox())!;
  const widgetBox = (await widget.boundingBox())!;
  const history = widget.getByRole('link', { name: 'نرخ‌ها و سابقه' });
  const historyBox = (await history.boundingBox())!;
  const titleBox = (await widget.getByText('نقرهٔ ۹۲۵', { exact: true }).boundingBox())!;
  const unitBox = (await widget.getByText('تومان', { exact: true }).boundingBox())!;
  expect(titleBox.x).toBeGreaterThanOrEqual(historyBox.x + historyBox.width);
  expect(priceBox.y).toBeGreaterThanOrEqual(historyBox.y + historyBox.height);
  expect(priceBox.y).toBeCloseTo(unitBox.y, -1);
  expect(historyBox.width).toBeCloseTo(28);
  expect(historyBox.height).toBeCloseTo(28);
  expect(priceBox.x).toBeGreaterThanOrEqual(widgetBox.x);
  expect(priceBox.x + priceBox.width).toBeLessThanOrEqual(widgetBox.x + widgetBox.width);
  expect(unitBox.x).toBeGreaterThanOrEqual(widgetBox.x);
  await expect(widget.locator('svg[data-market-asset="silver"]')).toBeVisible();
  await widget.screenshot({ path: testInfo.outputPath('market-rate-available.png') });

  showAvailableFirst = false;
  await page.reload();
  await waitForClientHydration(page);
  if (await menu.isVisible()) await menu.click();
  const unavailable = widget.getByText('نرخ نامشخص', { exact: true });
  await expect(unavailable).toBeVisible();
  await expect(unavailable).toHaveCSS('font-size', '12px');
  await expect(widget.locator('svg[data-market-asset="silver"]')).toBeVisible();
  const unavailableBox = (await widget.boundingBox())!;
  expect(unavailableBox.height).toBeCloseTo(widgetBox.height);
  expect(unavailableBox.width).toBeCloseTo(widgetBox.width);
  await widget.getByRole('button', { name: 'توقف چرخش' }).click();
  await widget.screenshot({ path: testInfo.outputPath('market-rate-unavailable.png') });

  await history.focus();
  await expect(widget.getByRole('tooltip', { name: 'نرخ‌ها و سابقه' })).toBeVisible();
  if (test.info().project.name === 'Desktop Chrome') {
    await history.blur();
    await history.hover();
    await expect(widget.getByRole('tooltip', { name: 'نرخ‌ها و سابقه' })).toBeVisible();
  }
  await expect(widget.getByRole('button', { name: 'ادامهٔ چرخش' })).toBeVisible();
  await widget.getByRole('button', { name: 'ادامهٔ چرخش' }).click();
  await history.click();
  await expect(page).toHaveURL(adminOrigin + '/finance/market-rates');
  await expect(page.getByRole('heading', { name: 'نرخ بازار', exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /نمودار نرخ نقرهٔ ۹۲۵/ })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(6);
  await page.getByRole('button', { name: 'مشاهده بیشتر' }).click();
  await expect(page.getByRole('row')).toHaveCount(7);
  await page.getByRole('button', { name: /نقرهٔ ۹۹۰/ }).click();
  await expect(page.getByText('هنوز نرخی برای این دارایی ثبت نشده است.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'دارایی نمودار' })).toHaveText('نقرهٔ ۹۹۰');
  await page
    .getByRole('list', { name: 'نرخ‌های اصلی بازار به تومان' })
    .getByRole('button', { name: 'نقرهٔ ۹۲۵', exact: true })
    .click();
  await expect(page.getByRole('img', { name: /نمودار نرخ نقرهٔ ۹۲۵/ })).toBeVisible();
  await expect(page.getByRole('row')).toHaveCount(6);
  showDashboardRates = true;
  await page.getByRole('button', { name: 'به‌روزرسانی' }).click();
  await expect(page.getByText('۲۵٬۸۴۰٬۳۸۸', { exact: true })).toBeVisible();
  await expect(page.getByText('نیازمند به‌روزرسانی', { exact: true })).toBeVisible();
  await expect(page.getByRole('img', { name: /نمودار نرخ نقرهٔ ۹۲۵/ })).toBeVisible();
  const historyChange = page.getByRole('table').getByText(/۱٬۲۵۵/);
  await expect(historyChange).toBeVisible();
  expect(
    await historyChange.evaluate((change) => {
      const fragments = [...change.getClientRects()];
      const cell = change.closest('td')!.getBoundingClientRect();
      return fragments.every(
        ({ top, left, right }) =>
          Math.abs(top - fragments[0].top) < 1 && left >= cell.left && right <= cell.right,
      );
    }),
  ).toBe(true);
  await expect(page.getByRole('button', { name: 'ثبت نرخ دستی' })).toHaveCount(0);
  await expectNoHorizontalOverflow(page);
  await page.screenshot({
    path: testInfo.outputPath('market-rates-dashboard.png'),
    fullPage: true,
  });
});

test('phase F admin market rates saves a manual rate through the dialog', async ({
  page,
}, testInfo) => {
  if (testInfo.project.name === 'Mobile Chrome') {
    await page.setViewportSize({ width: 320, height: 780 });
  }
  await page.route('**/api/finance/market-rates', (route) => route.fulfill({ json: [] }));
  await page.route('**/api/finance/market-rates/history?*', (route) => route.fulfill({ json: [] }));
  const requests: Array<{ id: string; symbol: string; amountToman: string; reason: string }> = [];
  await page.route('**/api/finance/market-rates/manual', (route) => {
    requests.push(route.request().postDataJSON());
    return requests.length === 1
      ? route.fulfill({ status: 500, json: {} })
      : route.fulfill({ json: {} });
  });
  await signInAdmin(page, '/finance/market-rates', '09120000008');
  const trigger = page.getByRole('button', { name: 'ثبت نرخ دستی' });
  await trigger.click();
  const dialog = page.getByRole('dialog', { name: 'ثبت نرخ دستی' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('نرخ هر واحد (تومان)').fill('366990');
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();

  await trigger.click();
  await expect(dialog.getByLabel('نرخ هر واحد (تومان)')).toHaveValue('');
  await dialog.getByRole('combobox', { name: /دارایی/ }).click();
  await page.getByRole('option', { name: 'طلای ۱۸ عیار' }).click();
  await dialog.getByLabel('نرخ هر واحد (تومان)').fill('25840388');
  await dialog.getByLabel('دلیل و مرجع نرخ').fill('نرخ آزمایشی');
  await page.screenshot({ path: testInfo.outputPath('market-rate-dialog.png') });
  const submit = dialog.getByRole('button', { name: 'ثبت نرخ دستی' });
  await submit.click();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await submit.click();
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
  await expect(page.getByText(/نرخ دستی در سابقه ثبت شد/)).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'دارایی نمودار' })).toHaveText('طلای ۱۸ عیار');
  expect(requests).toHaveLength(2);
  expect(requests[1]).toEqual(requests[0]);
  expect(requests[1]).toMatchObject({
    symbol: 'GOLD_18',
    amountToman: '25840388',
    reason: 'نرخ آزمایشی',
  });
  await expectNoHorizontalOverflow(page);
});

test('phase F admin shows independent previews and only sends the receipt with the order', async ({
  page,
}) => {
  let imageAttempts = 0;
  let receivedOrder: FormData | undefined;
  await page.route('**/api/orders/social/options', (route) =>
    route.fulfill({
      json: {
        suppliers: [{ id: 'supplier', name: 'تأمین‌کنندهٔ آزمایشی', preparationDays: 2 }],
        carriers: [{ id: 'carrier', name: 'پست آزمایشی' }],
      },
    }),
  );
  await page.route('**/api/finance/accounts/options', (route) =>
    route.fulfill({
      json: [{ id: 'account', kind: 'BANK', label: 'حساب آزمایشی', defaults: ['SOCIAL_RECEIPT'] }],
    }),
  );
  await page.route('**/api/orders/social/images', (route) => {
    imageAttempts++;
    return imageAttempts === 1
      ? route.fulfill({ status: 422, json: { message: 'خطای آزمایشی بارگذاری' } })
      : route.fulfill({ status: 201, json: { id: 'uploaded-image' } });
  });
  await page.route('**/api/orders/social/intake', async (route) => {
    const postBody = route.request().postDataBuffer();
    receivedOrder = await new Response(postBody ? new Uint8Array(postBody) : null, {
      headers: route.request().headers(),
    }).formData();
    await route.fulfill({
      status: 201,
      json: {
        id: 'smoke-order',
        orderNumber: 'HS-SMOKE',
        status: 'PROCESSING',
        grandTotalToman: 25000,
        receivedToman: 25000,
        balanceToman: 0,
        receiptStatus: 'VERIFIED',
      },
    });
  });
  await signInAdmin(page, '/orders/social/new', '09120000010');
  await page.getByRole('combobox', { name: 'نوع قلم' }).click();
  await page.getByRole('option', { name: 'ثبت دستی' }).click();
  const product = page.getByRole('group', { name: 'آپلود تصویر محصول' });
  const receipt = page.getByRole('group', { name: 'آپلود تصویر رسید بانکی' });
  const pixel = Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0ioAAAAASUVORK5CYII=',
    'base64',
  );
  await product
    .locator('input')
    .setInputFiles({ name: 'product.png', mimeType: 'image/png', buffer: pixel });
  await expect(product.getByText('خطای آزمایشی بارگذاری')).toBeVisible();
  await receipt
    .locator('input')
    .setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: pixel });
  expect(imageAttempts).toBe(1);
  expect(receivedOrder).toBeUndefined();
  await product.getByRole('button', { name: 'تلاش مجدد برای بارگذاری' }).click();
  const thumb = product.getByRole('button', { name: 'مشاهدهٔ تصویر محصول' });
  await expect(thumb).toBeVisible();
  expect((await thumb.boundingBox())?.width).toBe(60);
  await thumb.click();
  const dialog = page.getByRole('dialog', { name: 'تصویر محصول', exact: true });
  const large = dialog.getByRole('img', { name: 'تصویر محصول' });
  await expect.poll(() => large.evaluate((image: HTMLImageElement) => image.naturalWidth)).toBe(1);
  await dialog.getByRole('button', { name: 'بستن' }).click();
  await receipt.getByRole('button', { name: 'حذف تصویر رسید بانکی' }).click();
  await expect(thumb).toBeVisible();
  await receipt
    .locator('input')
    .setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: pixel });
  const receiptThumbnail = receipt.getByRole('button', { name: 'مشاهدهٔ تصویر رسید بانکی' });
  await expect(receiptThumbnail).toBeVisible();
  const receiptViewer = page.getByRole('dialog', { name: 'تصویر رسید بانکی', exact: true });
  const earlyEscape = await receiptThumbnail.evaluate((button: HTMLButtonElement) => {
    button.focus();
    button.click();
    const beforeFocus = document.activeElement === button;
    const escape = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    return { beforeFocus, handled: !button.dispatchEvent(escape) };
  });
  expect(earlyEscape).toEqual({ beforeFocus: true, handled: true });
  await expect(receiptViewer).toHaveCount(0);
  await expect(receiptThumbnail).toBeFocused();
  await receiptThumbnail.click();
  await expect(receiptViewer.getByRole('img', { name: 'تصویر رسید بانکی' })).toBeVisible();
  await receiptViewer.getByRole('button', { name: 'بزرگ‌نمایی' }).click();
  await expect(receiptViewer.getByRole('status')).toHaveText('۱۵۰٪');
  await page.keyboard.press('Escape');
  await expect(receiptViewer).toHaveCount(0);
  await expect(receiptThumbnail).toBeFocused();
  expect(imageAttempts).toBe(2);
  expect(receivedOrder).toBeUndefined();

  for (const [label, value] of [
    ['نام محصول', 'کالای آزمایشی'],
    ['وزن واحد (گرم)', '2'],
    ['مبلغ نهایی واحد (تومان)', '50000'],
    ['شمارهٔ همراه مشتری', '09120000009'],
    ['نام', 'نام آزمایشی'],
    ['نام خانوادگی', 'مشتری'],
    ['نشانی', 'نشانی ساختگی آزمون'],
    ['کد پستی (اختیاری)', '1234567890'],
    ['مبلغ دریافتی (تومان)', '25000'],
  ])
    await page.getByRole('textbox', { name: label, exact: true }).fill(value);
  for (const [label, option] of [
    ['استان', 'تهران'],
    ['شهر', 'تهران'],
    ['تأمین‌کننده', 'تأمین‌کنندهٔ آزمایشی'],
    ['روش ارسال پس‌کرایه', 'پست آزمایشی'],
  ]) {
    await page.getByRole('combobox', { name: label, exact: true }).click();
    await page.getByRole('option', { name: option }).click();
  }
  await expect(page.getByText('مانده پس از ثبت ۲۵٬۰۰۰ تومان')).toBeVisible();
  await page.getByRole('textbox', { name: 'تخفیف کل فاکتور (تومان)', exact: true }).fill('25000');
  await expect(page.getByText('مانده پس از ثبت ۰ تومان')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.getByRole('button', { name: 'ثبت سفارش', exact: true }).click();
  await expect.poll(() => receivedOrder?.get('receipt')).toMatchObject({ name: 'receipt.png' });
  expect(JSON.parse(String(receivedOrder?.get('input')))).toMatchObject({
    order: { discountToman: 25000, items: [{ imageMediaId: 'uploaded-image' }] },
    receipt: { accountId: 'account', amountToman: 25000 },
  });
});

test('admin regression switches the order date filter calendar and clears it', async ({ page }) => {
  await signInAdmin(page, '/orders?to=2024-03-20', '09120000002');
  const endDate = page.getByRole('button', { name: 'تا تاریخ ثبت', exact: true });
  await endDate.click();
  const picker = page.getByRole('dialog', { name: 'تا تاریخ ثبت' });
  await expect(picker.getByRole('combobox', { name: 'ساعت' })).toHaveCount(0);
  await picker.getByRole('button', { name: '۲ فروردین', exact: true }).click();
  await picker.getByRole('combobox', { name: 'تقویم' }).click();
  const options = page.getByRole('listbox');
  await expect(options).toBeVisible();
  const { x, width } = (await options.boundingBox())!;
  expect(x).toBeGreaterThanOrEqual(0);
  expect(x + width).toBeLessThanOrEqual(page.viewportSize()!.width);
  await page.getByRole('option', { name: 'میلادی', exact: true }).click();
  await expect(picker.getByRole('button', { name: '۲۱ مارس', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await picker.getByRole('button', { name: 'تأیید انتخاب' }).click();
  await expect(endDate).toBeFocused();
  await expect(page.locator('input[name="to"]')).toHaveValue('2024-03-21');
  await page.getByRole('button', { name: 'پاک کردن تا تاریخ ثبت' }).click();
  await expect(page.locator('input[name="to"]')).toHaveValue('');
});
