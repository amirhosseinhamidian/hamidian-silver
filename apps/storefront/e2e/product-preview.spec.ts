import type { ProductStorefrontPreview } from '@hamidian/contracts';
import { expect, test } from '@playwright/test';

const adminOrigin = 'http://127.0.0.1:4311';
const storeOrigin = 'http://localhost:4310';
const nonce = '11111111-2222-4333-8444-555555555555';
const host = `${adminOrigin}/__e2e/product-preview-host`;
const png =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRVoAAAAASUVORK5CYII=';
const preview: Omit<ProductStorefrontPreview, 'images'> = {
  source: 'form',
  revision: '2',
  updatedAt: '2026-12-13T08:30:00Z',
  product: {
    id: nonce,
    name: 'انگشتر خصوصی آزمایشی',
    slug: 'private-preview-only-ring',
    shortDescription: 'نگین زیرکونیا',
    description: 'توضیحات کامل پیش‌نویس',
    sizeMode: 'NONE',
    purchaseMode: 'SIMPLE',
    categories: [],
    brand: null,
    country: null,
    salePriceToman: 700_000,
    compareAtPriceToman: 800_000,
    availableQuantity: 2,
    isAvailable: true,
    primaryMedia: null,
    media: [
      { url: null, altText: 'تصویر اصلی آزمایشی', mimeType: 'image/png', width: 1, height: 1 },
      { url: null, altText: 'نمای دوم آزمایشی', mimeType: 'image/png', width: 1, height: 1 },
    ],
    variants: [
      {
        id: nonce,
        sku: '',
        name: null,
        size: null,
        salePriceToman: 700_000,
        compareAtPriceToman: 800_000,
        weightGrams: 0.8,
        availableQuantity: 2,
        isAvailable: true,
        inventoryMode: 'OWN',
        platingOptions: [],
      },
    ],
    attributes: [{ key: 'جنس سنگ', value: 'زیرکونیا', sortOrder: 1 }],
  },
};

test('previews private product data at real viewport widths without public commerce', async ({
  page,
  request,
  context,
}) => {
  const anonymous = await request.get('/product-preview');
  expect(anonymous.ok()).toBe(true);
  expect(anonymous.headers()['cache-control']).toMatch(/\bno-store\b|^no-cache, must-revalidate$/);
  expect(anonymous.headers()['x-robots-tag']).toBe('noindex, nofollow');
  expect(anonymous.headers()['referrer-policy']).toBe('no-referrer');
  expect(await anonymous.text()).not.toContain(preview.product.name);
  const sitemap = await (await request.get('/sitemap.xml')).text();
  expect(sitemap).not.toContain('/product-preview');
  expect(sitemap).not.toContain(preview.product.slug);
  expect((await request.get('/products/' + preview.product.slug)).status()).toBe(404);

  const url = `${storeOrigin}/product-preview#${new URLSearchParams({ nonce, admin: adminOrigin })}`;
  await page.route(host, (route) =>
    route.fulfill({
      contentType: 'text/html',
      body: `<button id="open">Preview</button><input id="draft" value="Private input">
      <script>
      document.getElementById('open').onclick = () => { window.viewer = window.open(${JSON.stringify(url)}) };
      window.addEventListener('message', (event) => {
        if (event.origin === ${JSON.stringify(storeOrigin)} && event.source === window.viewer &&
            event.data?.kind === 'product-preview-ready') document.body.dataset.ready = 'yes';
      });
      </script>`,
    }),
  );
  const commerce = new Set<string>();
  context.on('request', (outgoing) => {
    const { origin, pathname } = new URL(outgoing.url());
    if (
      origin === storeOrigin &&
      /\/(checkout|cart|wishlist|purchase-reward-estimate|funnel|analytics)\b/.test(pathname)
    )
      commerce.add(pathname);
  });
  await page.goto(host);
  const opened = page.waitForEvent('popup');
  await page.getByRole('button', { name: 'Preview' }).click();
  const popup = await opened;
  await expect(page.locator('body')).toHaveAttribute('data-ready', 'yes');

  const source = popup.frameLocator('iframe');
  async function send(status: 'ready' | 'stale', token = nonce, name = preview.product.name) {
    await page.evaluate(
      ({ status, data, token, origin, png }) => {
        const file = new Blob([Uint8Array.from(atob(png), (value) => value.charCodeAt(0))], {
          type: 'image/png',
        });
        const browser = window as Window & { viewer?: Window };
        browser.viewer?.postMessage(
          {
            kind: 'product-preview',
            nonce: token,
            payload:
              status === 'ready'
                ? {
                    status,
                    data: {
                      ...data,
                      images: [
                        { index: 0, file },
                        { index: 1, file },
                      ],
                    },
                  }
                : { status },
          },
          origin,
        );
      },
      {
        status,
        data: { ...preview, product: { ...preview.product, name } },
        token,
        origin: storeOrigin,
        png,
      },
    );
  }

  await send('ready', 'wrong-window-nonce');
  await expect(source.getByText('پیش‌نمایش را از پنل محصول باز کنید.')).toBeVisible();
  await send('ready');
  await expect(source.getByRole('heading', { name: preview.product.name, level: 1 })).toBeVisible();
  const card = source.getByRole('region', { name: 'پیش‌نمایش کارت محصول' });
  await expect(card.getByRole('heading', { name: preview.product.name })).toBeVisible();
  await expect(card.getByRole('img', { name: 'تصویر اصلی آزمایشی' })).toHaveAttribute(
    'src',
    /^blob:/,
  );
  await expect(source.getByText('زیرکونیا', { exact: true })).toBeVisible();
  await expect(source.getByText('توضیحات کامل پیش‌نویس')).toBeVisible();
  await expect(card.getByText('۷۰۰,۰۰۰ تومان')).toBeVisible();
  await expect(popup.locator('iframe')).toHaveCSS('width', '1280px');
  await expect(
    source.getByRole('button', { name: 'افزودن به سبد خرید' }).filter({ visible: true }),
  ).toBeDisabled();

  await popup.getByRole('button', { name: 'موبایل', exact: true }).click();
  await expect(popup.locator('iframe')).toHaveCSS('width', '390px');
  expect(await source.locator('html').evaluate(() => window.innerWidth)).toBe(390);
  await expect(
    source.getByRole('button', { name: 'افزودن به سبد خرید' }).filter({ visible: true }),
  ).toBeDisabled();
  await send('stale');
  await expect(popup.getByRole('status')).toContainText('فرم تغییر کرده است');
  const updatedName = 'انگشتر خصوصی ویرایش‌شده';
  await send('ready', nonce, updatedName);
  await expect(source.getByRole('heading', { name: updatedName, level: 1 })).toBeVisible();
  await expect(popup.getByRole('status')).toContainText('نسخهٔ');
  await popup.getByRole('button', { name: 'بازگشت به فرم' }).click();
  await expect.poll(() => popup.isClosed()).toBe(true);
  await expect(page.locator('#draft')).toHaveValue('Private input');
  expect([...commerce]).toEqual([]);
});
