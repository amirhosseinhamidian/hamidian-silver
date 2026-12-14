import { expect, test } from '@playwright/test';
import {
  expectNoHorizontalOverflow,
  expectNoWcagViolations,
  waitForClientHydration,
} from './support/accessibility';

test('finds available gifts within budget and preserves preferences when editing', async ({
  page,
}) => {
  await page.goto('/gift-finder?collection=nowruz');
  await waitForClientHydration(page);
  await expect(page.getByRole('heading', { name: 'راهنمای انتخاب هدیه' })).toBeVisible();
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', /\/gift-finder$/);
  await expect(page.locator('meta[name="robots"]').first()).toHaveAttribute(
    'content',
    /noindex.*follow/,
  );
  await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ نوروز' })).toHaveAttribute(
    'href',
    '/campaigns/nowruz',
  );
  const occasion = page.getByRole('button', { name: 'تولد', exact: true });
  const recipient = page.getByRole('button', { name: 'بانوان', exact: true });
  const style = page.getByRole('button', { name: 'مینیمال', exact: true });
  const category = page.getByRole('button', { name: 'انگشتر', exact: true });
  await expect(page.getByRole('button', { name: 'فارغ‌التحصیلی', exact: true })).toBeVisible();
  await occasion.click();
  await recipient.click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'بودجهٔ هدیه' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'تا یک میلیون تومان' })).toBeVisible();
  const maximum = page.getByLabel('حداکثر بودجه (تومان)', { exact: true });
  await expect(maximum).toBeHidden();
  await page.getByRole('button', { name: 'تعیین بازهٔ دلخواه' }).click();
  await maximum.fill('۰');
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('alert').filter({ hasText: 'بودجه را به تومان' })).toBeVisible();
  await maximum.fill('۶۰۰٬۰۰۰');
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await category.click();
  await style.click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await expect(page.getByRole('status').filter({ hasText: 'کمترین قیمتِ موجود' })).toContainText(
    /۸۰۰.۰۰۰ تومان/,
  );
  await expect(page.getByRole('button', { name: 'تغییر نوع هدیه' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'تغییر سبک' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'محصولات پیشنهادی' })).toHaveCount(0);
  await page.getByRole('button', { name: 'افزایش بودجه' }).click();
  await expect(maximum).toHaveValue('۸۰۰٬۰۰۰');
  await page.getByRole('button', { name: 'ادامه' }).click();
  await expect(style).toHaveAttribute('aria-pressed', 'true');
  await expect(category).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  const products = page.getByRole('list', { name: 'محصولات پیشنهادی' });
  await expect(products.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByRole('heading', { name: 'انتخاب‌های اقتصادی‌تر' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'مشاهدهٔ همهٔ پیشنهادها' })).toHaveCount(0);
  await expect(products.getByText(/قیمت تنوع منطبق با بودجه ۸۰۰.۰۰۰ تومان/)).toBeVisible();
  await expect(products.getByRole('link').last()).toHaveAttribute(
    'href',
    /^\/products\/silver-ring\?giftVariant=[a-f0-9-]+$/,
  );
  await expectNoHorizontalOverflow(page);
  await page
    .getByRole('region', { name: 'انتخاب‌های شما' })
    .getByRole('button', { name: 'ویرایش انتخاب‌ها' })
    .click();
  await expect(occasion).toHaveAttribute('aria-pressed', 'true');
  await expect(recipient).toHaveAttribute('aria-pressed', 'true');
  await expect(products).toHaveCount(0);
});

test('allows submitting without a budget and follows the exact gift variant link', async ({
  page,
}) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  const purchase = page.getByRole('list', { name: 'محصولات پیشنهادی' }).getByRole('link').last();
  await purchase.focus();
  await purchase.press('Enter');
  await expect(page).toHaveURL(/\/products\/silver-ring\?giftVariant=/);
  await expect(page.locator('link[rel="canonical"]')).toHaveAttribute(
    'href',
    /\/products\/silver-ring$/,
  );
  await expect(page.getByRole('heading', { name: 'انتخاب و خرید' })).toBeVisible();
  await expect(page.getByText('تنوع پیشنهادی در حال حاضر قابل خرید نیست.')).toHaveCount(0);
});

test('keeps the gift finder available for an archived collection', async ({ page }) => {
  await page.goto('/gift-finder?collection=archived-nowruz');
  await expect(page.getByRole('heading', { name: 'راهنمای انتخاب هدیه' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'دیدن مجموعهٔ آزمایشی' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'ادامه' })).toBeEnabled();
});

test('increases only the upper bound after the customer accepts the suggested budget', async ({
  page,
}) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: '۶۰۰ تا ۷۰۰ هزار تومان' }).click();
  await page.getByRole('button', { name: 'ادامه' }).click();
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  await page.getByRole('button', { name: 'افزایش بودجه' }).click();
  await expect(page.getByLabel('حداقل بودجه (تومان)', { exact: true })).toHaveValue('۶۰۰٬۰۰۰');
  await page.getByRole('button', { name: 'ادامه' }).click();
  const search = page.waitForRequest(
    (request) => request.url().endsWith('/api/catalog/gift-finder') && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  expect((await search).postDataJSON()).toMatchObject({ minBudget: 600_000, budget: 800_000 });
  await expect(page.getByRole('list', { name: 'محصولات پیشنهادی' })).toBeVisible();
});

test('supports accessible controls and preserves multiple category and style choices', async ({
  page,
}, testInfo) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  const mother = page.getByRole('button', { name: 'مادر', exact: true });
  const yalda = page.getByRole('button', { name: 'یلدا', exact: true });
  const occasionGroup = page.getByRole('group', { name: 'به چه مناسبتی؟' });
  await expect(yalda).toBeHidden();
  await expect(occasionGroup.getByRole('button', { name: 'بدون مناسبت' })).toBeVisible();
  await expect(occasionGroup.getByRole('button', { name: 'سایر مناسبت‌ها' })).toBeVisible();
  await mother.focus();
  await page.keyboard.press('Space');
  await expect(mother).toHaveAttribute('aria-pressed', 'true');
  await expect(occasionGroup.getByRole('button').first()).toHaveText('یلدا');
  const more = page.getByRole('button', { name: 'مشاهدهٔ مناسبت‌های بیشتر' });
  await more.click();
  await expect(page.getByRole('button', { name: 'نمایش کمتر' })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await occasionGroup.getByRole('button', { name: 'بدون مناسبت', exact: true }).click();
  await expectNoWcagViolations(page, testInfo);

  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'بودجهٔ هدیه' })).toBeFocused();
  await page.getByRole('button', { name: 'تعیین بازهٔ دلخواه' }).click();
  const minimum = page.getByLabel('حداقل بودجه (تومان)', { exact: true });
  const maximum = page.getByLabel('حداکثر بودجه (تومان)', { exact: true });
  await minimum.fill('١٠٠٬٠٠٠');
  await maximum.fill('500000');
  await page.getByRole('slider', { name: 'لغزندهٔ حداقل بودجه' }).press('ArrowLeft');
  await expect(minimum).toHaveValue('۱۰۵٬۰۰۰');
  await expect(maximum).toHaveValue('۵۰۰٬۰۰۰');
  await expectNoWcagViolations(page, testInfo);

  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'نوع هدیه و سلیقه' })).toBeFocused();
  await expect(page.getByText('مرحلهٔ ۳ از ۳', { exact: true })).toBeVisible();
  const ring = page.getByRole('button', { name: 'انگشتر', exact: true });
  await expect(ring.locator('img')).toHaveAttribute('src', /silver-ring\.png/);
  await expect
    .poll(async () => ring.locator('img').evaluate((img: HTMLImageElement) => img.naturalWidth))
    .toBeGreaterThan(0);
  if (testInfo.project.use.hasTouch) await ring.tap();
  else await ring.click();
  const watch = page.getByRole('button', { name: 'ساعت', exact: true });
  const sport = page.getByRole('button', { name: 'ساعت اسپرت', exact: true });
  const classic = page.getByRole('button', { name: 'کلاسیک', exact: true });
  await expect(
    page.getByRole('button', { name: 'مینیمال', exact: true }).locator('img'),
  ).toHaveCount(1);
  await expect(sport).toBeHidden();
  await classic.click();
  await watch.click();
  await sport.click();
  await ring.click();
  await expect(classic).toBeHidden();
  await expect(sport).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'مطمئن نیستم، همهٔ سبک‌ها را پیشنهاد بده' }).click();
  await expect(sport).toHaveAttribute('aria-pressed', 'false');
  await ring.click();
  await sport.click();
  await classic.click();
  await expectNoHorizontalOverflow(page);
  await expectNoWcagViolations(page, testInfo);

  const search = page.waitForRequest(
    (request) => request.url().endsWith('/api/catalog/gift-finder') && request.method() === 'POST',
  );
  await page.getByRole('button', { name: 'دیدن پیشنهادها' }).click();
  expect((await search).postDataJSON()).toMatchObject({
    recipient: 'recipient:mother',
    occasion: 'no-occasion',
    categories: ['watches', 'rings'],
    styles: ['sport-watch', 'classic'],
    minBudget: 105_000,
    budget: 500_000,
  });
});

test('edits the summary directly and starts over without losing focus', async ({ page }) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'مادر', exact: true }).click();
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'بودجه مشخصی ندارم', exact: true }).click();
  const customToggle = page.getByRole('button', { name: 'تعیین بازهٔ دلخواه' });
  await customToggle.click();
  await customToggle.click();
  await expect(
    page.getByRole('button', { name: 'بودجه مشخصی ندارم', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  const viewport = page.viewportSize()!;
  const editRecipient = page.getByRole('button', {
    name: 'ویرایش گیرندهٔ هدیه، مادر',
    exact: true,
  });
  await page.setViewportSize({
    width: viewport.width >= 1024 ? 390 : 1440,
    height: viewport.height,
  });
  await expect(editRecipient).toBeVisible();
  await page.setViewportSize(viewport);
  await editRecipient.click();
  await expect(page.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await expect(
    page.getByRole('button', { name: 'بودجه مشخصی ندارم', exact: true }),
  ).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'شروع دوباره', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'برای چه کسی هدیه می‌خرید؟' })).toBeFocused();
  await expect(page.getByRole('button', { name: 'مادر', exact: true })).toHaveAttribute(
    'aria-pressed',
    'false',
  );
});

test('maintains a stable slider scale and separates overlapping thumbs', async ({ page }) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'تعیین بازهٔ دلخواه' }).click();
  const minimum = page.getByLabel('حداقل بودجه (تومان)', { exact: true });
  const maximum = page.getByLabel('حداکثر بودجه (تومان)', { exact: true });
  const lower = page.getByRole('slider', { name: 'لغزندهٔ حداقل بودجه' });
  const upper = page.getByRole('slider', { name: 'لغزندهٔ حداکثر بودجه' });
  await maximum.fill('50000000');
  await upper.press('ArrowRight');
  await expect(maximum).toHaveValue('۴۹٬۷۵۰٬۰۰۰');
  await expect(upper).toHaveAttribute('max', '50000000');
  await minimum.fill('49750000');
  await expect
    .poll(async () => ((await upper.boundingBox())?.y ?? 0) - ((await lower.boundingBox())?.y ?? 0))
    .toBeGreaterThanOrEqual(44);
  await lower.press('ArrowRight');
  await expect(minimum).toHaveValue('۴۹٬۵۰۰٬۰۰۰');
});

test('fills the hero and keeps action and selection styling consistent', async ({
  page,
}, testInfo) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  const hero = page.getByRole('main').locator('header');
  const picture = hero.locator('img');
  await expect(picture).toHaveCSS('mask-image', /linear-gradient/);
  const frame = (await hero.boundingBox())!;
  const photo = (await picture.boundingBox())!;
  expect(Math.abs(photo.x - frame.x)).toBeLessThan(1);
  expect(Math.abs(photo.height - frame.height)).toBeLessThan(1);
  await expect(picture).toHaveJSProperty('complete', true);
  expect(await picture.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBeGreaterThan(0);

  const skip = page.getByRole('button', { name: 'عبور از این مرحله' });
  const proceed = page.getByRole('button', { name: 'ادامه', exact: true });
  await expect(skip).toHaveText('عبور');
  const width = page.viewportSize()!.width;
  if (width >= 1024) {
    expect((await proceed.boundingBox())!.x).toBeLessThan((await skip.boundingBox())!.x);
    const sidebar = proceed.locator('../..');
    await expect(sidebar).toHaveCSS('position', 'sticky');
    const summary = await sidebar
      .getByRole('complementary', { name: 'انتخاب‌های شما' })
      .boundingBox();
    expect((await proceed.boundingBox())!.y).toBeGreaterThanOrEqual(summary!.y + summary!.height);
  } else if (width < 640) {
    const stageLabel = page
      .getByRole('list', { name: 'مراحل انتخاب هدیه' })
      .getByText('گیرنده و مناسبت');
    await expect(stageLabel).toHaveCSS('font-weight', '400');
    expect(
      await stageLabel.evaluate((label) => Number.parseFloat(getComputedStyle(label).fontSize)),
    ).toBeLessThan(10.72);
  }

  const mother = page.getByRole('button', { name: 'مادر', exact: true });
  const birthday = page.getByRole('button', { name: 'تولد', exact: true });
  await mother.click();
  await birthday.click();
  await expect(mother).toHaveCSS('background-color', 'rgb(241, 239, 236)');
  await expect(birthday).toHaveCSS('background-color', 'rgb(241, 239, 236)');
  if (width >= 1024) {
    await proceed
      .locator('../..')
      .evaluate((sidebar) =>
        window.scrollBy(0, Math.max(0, sidebar.getBoundingClientRect().top - 96) + 10),
      );
    await expect
      .poll(async () => (await proceed.locator('../..').boundingBox())!.y)
      .toBeCloseTo(96, 0);
  }
  await page.evaluate(() => window.scrollTo(0, 0));
  const screenshot = testInfo.outputPath('hero-and-action-layout.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('hero-and-action-layout', {
    path: screenshot,
    contentType: 'image/png',
  });
});

test('moves the maximum from the left thumb and the minimum from the right thumb', async ({
  page,
}, testInfo) => {
  await page.goto('/gift-finder');
  await waitForClientHydration(page);
  await page.getByRole('button', { name: 'ادامه', exact: true }).click();
  await page.getByRole('button', { name: 'تعیین بازهٔ دلخواه' }).click();
  const minimum = page.getByLabel('حداقل بودجه (تومان)', { exact: true });
  const maximum = page.getByLabel('حداکثر بودجه (تومان)', { exact: true });
  const group = page.getByRole('group', { name: 'تنظیم بازه با لغزنده' });
  await minimum.fill('200000');
  await maximum.fill('800000');
  await group.evaluate((control) => control.scrollIntoView({ block: 'center' }));
  const { x, y, width, height } = (await group.boundingBox())!;
  async function drag(fraction: number, delta: number) {
    const start = x + 22 + fraction * (width - 44);
    const center = y + height / 2;
    await page.mouse.move(start, center);
    await page.mouse.down();
    await page.mouse.move(start + delta, center, { steps: 4 });
    await page.mouse.up();
  }
  await drag(0.2, 14);
  await expect(minimum).toHaveValue('۲۰۰٬۰۰۰');
  await expect(maximum).not.toHaveValue('۸۰۰٬۰۰۰');
  const updatedMaximum = await maximum.inputValue();
  await drag(0.8, -14);
  await expect(minimum).not.toHaveValue('۲۰۰٬۰۰۰');
  await expect(maximum).toHaveValue(updatedMaximum);
  const screenshot = testInfo.outputPath('rtl-budget-slider.png');
  await page.screenshot({ path: screenshot });
  await testInfo.attach('rtl-budget-slider', {
    path: screenshot,
    contentType: 'image/png',
  });
});
