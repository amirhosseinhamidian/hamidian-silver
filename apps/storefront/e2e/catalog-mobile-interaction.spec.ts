import { expect, test, type Page } from '@playwright/test';

import { expectNoHorizontalOverflow, waitForClientHydration } from './support/accessibility';

const mockApi = 'http://127.0.0.1:4311';
const productPath = '/products/silver-ring';

async function openMobileGallery(page: Page) {
  await page
    .getByTestId('mobile-product-gallery')
    .getByRole('button', { name: /بزرگ‌نمایی تصویر/ })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  return dialog;
}

test.beforeEach(async ({ request }) => {
  const response = await request.post(`${mockApi}/__e2e/catalog-interaction`, {
    data: { enabled: true },
  });
  expect(response.ok()).toBe(true);
});

test.afterEach(async ({ request }) => {
  await request.post(`${mockApi}/__e2e/catalog-interaction`, { data: { enabled: false } });
});

test('mobile lightbox keeps mixed-aspect images, controls and hint within the viewport', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Uses the mobile inline gallery.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(productPath);
  await waitForClientHydration(page);
  const dialog = await openMobileGallery(page);
  const close = dialog.getByRole('button', { name: 'بستن نمایش تمام‌صفحه تصویر' });
  const previous = dialog.getByRole('button', { name: 'تصویر قبلی' });
  const next = dialog.getByRole('button', { name: 'تصویر بعدی' });
  const zoomHelp = dialog.getByText('برای بزرگ‌نمایی از دو انگشت استفاده کنید', {
    exact: true,
  });

  for (const width of [320, 360, 390, 430]) {
    await page.setViewportSize({ width, height: 720 });
    for (const ratio of [1, 2, 0.5]) {
      const currentImage = dialog.getByRole('img');
      // srcset can report density-corrected natural dimensions, so compare aspect ratios.
      await expect
        .poll(() =>
          currentImage.evaluate((node: HTMLImageElement) =>
            node.naturalHeight > 0 ? node.naturalWidth / node.naturalHeight : 0,
          ),
        )
        .toBeCloseTo(ratio, 0);
      for (const control of [close, previous, next, zoomHelp]) {
        const bounds = await control.boundingBox();
        expect(bounds?.x).toBeGreaterThanOrEqual(0);
        expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(width + 1);
        expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(721);
      }
      const surface = await currentImage.boundingBox();
      const help = await zoomHelp.boundingBox();
      expect(surface!.y + surface!.height).toBeLessThanOrEqual(help!.y);
      await expectNoHorizontalOverflow(page);
      await next.click();
    }
  }
});

test('Back and internal close consume only the modal history entry', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name === 'Tablet Chrome', 'Covered by mobile and desktop cases.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/products');
  await page.goto(productPath);
  await waitForClientHydration(page);
  const opener =
    testInfo.project.name === 'Mobile Chrome'
      ? page.getByTestId('mobile-product-gallery').getByRole('button', { name: /بزرگ‌نمایی تصویر/ })
      : page.getByRole('button', { name: /نمایش تمام‌صفحه تصویر ۱/ });
  await opener.scrollIntoViewIfNeeded();
  const scrollY = await page.evaluate(() => window.scrollY);
  await opener.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await page.goBack();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(productPath + '$'));
  await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(scrollY);
  await expect(opener).toBeFocused();

  await opener.click();
  await dialog.getByRole('button', { name: 'بستن نمایش تمام‌صفحه تصویر' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(new RegExp(productPath + '$'));
  await page.goBack();
  await expect(page).toHaveURL(/\/products$/);
});

test('a zoomed image pans and returning to 1× restores swipe without a jump', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Uses Chromium touch input.');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 720 });
  await page.goto(productPath);
  await waitForClientHydration(page);
  const dialog = await openMobileGallery(page);
  const surface = dialog.getByTestId('fullscreen-zoom-surface');
  await expect
    .poll(() => dialog.getByRole('img').evaluate((node: HTMLImageElement) => node.naturalWidth))
    .toBeGreaterThan(0);
  const cdp = await page.context().newCDPSession(page);
  const touch = (
    type: 'touchStart' | 'touchMove' | 'touchEnd',
    touchPoints: { x: number; y: number; id: number }[],
  ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });

  const box = (await surface.boundingBox())!;
  const x = box.x + box.width / 2;
  const y = box.y + box.height / 2;
  await touch('touchStart', [
    { x: x - 40, y, id: 1 },
    { x: x + 40, y, id: 2 },
  ]);
  await touch('touchMove', [
    { x: x - 80, y, id: 1 },
    { x: x + 80, y, id: 2 },
  ]);
  await touch('touchEnd', []);
  await expect(surface).toHaveAttribute('data-zoom', '2.00');
  const before = await surface.getAttribute('style');
  await touch('touchStart', [{ x, y, id: 1 }]);
  await touch('touchMove', [{ x: x + 85, y: y + 42, id: 1 }]);
  await touch('touchEnd', []);
  await expect(surface).not.toHaveAttribute('style', before!);
  await expect(surface).toHaveAttribute('data-zoom', '2.00');
  await expect(dialog.getByRole('img')).toHaveAttribute('alt', 'انگشتر نقره حمیدیان');

  await touch('touchStart', [
    { x: x - 80, y, id: 1 },
    { x: x + 80, y, id: 2 },
  ]);
  await touch('touchMove', [
    { x: x - 40, y, id: 1 },
    { x: x + 40, y, id: 2 },
  ]);
  await touch('touchEnd', []);
  await expect(surface).toHaveAttribute('data-zoom', '1.00');
  await touch('touchStart', [{ x: x + 60, y, id: 1 }]);
  await touch('touchMove', [{ x: x - 60, y, id: 1 }]);
  await touch('touchEnd', []);
  await expect(dialog.getByRole('img')).toHaveAttribute('alt', 'تصویر افقی آزمایشی');
  await expect(surface).toHaveAttribute('data-zoom', '1.00');
});

test('mobile filter scrolls independently and keeps the apply control in reach', async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name !== 'Mobile Chrome', 'Checks the mobile filter sheet.');
  await page.setViewportSize({ width: 320, height: 560 });
  await page.goto('/products');
  await waitForClientHydration(page);
  const opener = page.getByRole('button', { name: /^فیلتر(?:\s|$)/ });
  await opener.click();
  const filter = page.getByRole('dialog', { name: 'فیلتر محصولات' });
  await filter
    .getByRole('button', { name: /نمایش .+ مورد بیشتر/ })
    .first()
    .click();
  const scroller = filter.getByRole('searchbox').locator('../..');
  const initialScroll = await page.evaluate(() => window.scrollY);
  const apply = filter.getByRole('button', { name: 'اعمال فیلترها' });
  const applyBox = (await apply.boundingBox())!;
  expect(applyBox.y + applyBox.height).toBeLessThanOrEqual(561);
  await expect
    .poll(() => scroller.evaluate((node) => node.scrollHeight - node.clientHeight))
    .toBeGreaterThan(300);
  const box = (await scroller.boundingBox())!;
  const cdp = await page.context().newCDPSession(page);
  const x = Math.round(box.x + box.width / 2);
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [{ x, y: Math.round(box.y + box.height - 30) }],
  });
  await cdp.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [{ x, y: Math.round(box.y + 35) }],
  });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await expect.poll(() => scroller.evaluate((node) => node.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(initialScroll);
  const search = filter.getByRole('searchbox');
  await expect(search).toHaveCSS('font-size', '16px');
  await search.focus();
  await page.setViewportSize({ width: 320, height: 420 });
  const shorterApply = (await apply.boundingBox())!;
  expect(shorterApply.y + shorterApply.height).toBeLessThanOrEqual(421);
  await filter.getByRole('checkbox', { name: /برند آزمایشی 28/ }).check();
  await apply.click();
  await expect(filter).toBeHidden();
  await expect(page).toHaveURL(/brand=interaction-brand-28/);
});
